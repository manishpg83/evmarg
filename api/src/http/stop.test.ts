import { once } from 'node:events';
import http from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { Pool } from 'pg';
import { expect, test, vi } from 'vitest';
import { buildApp } from './index.ts';
import { stopTimes } from './stop.ts';
import { base } from './testing.ts';

test('an answer that is still being sent when the API stops arrives whole', async () => {
  const app = buildApp({ pool: {} as Pool, log: false });
  let send = () => {};
  const maySend = new Promise<void>((done) => (send = done));
  // Holds the answer in the API, as a reader with a slow connection does on Linux.
  app.get('/slow', async (request) => {
    const { socket } = request.raw;
    const [write, writeAll] = [socket._write.bind(socket), socket._writev!.bind(socket)];
    socket._write = (part, encoding, done) => void maySend.then(() => write(part, encoding, done));
    socket._writev = (parts, done) => void maySend.then(() => writeAll(parts, done));
    return 'whole';
  });
  const answered = new Promise<void>((done) => {
    app.addHook('onSend', async () => void setImmediate(done));
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  const agent = new http.Agent({ keepAlive: true });
  const ask = async (path: string) => {
    const request = http.get({ host: '127.0.0.1', port, path, agent });
    const [response] = (await once(request, 'response')) as [http.IncomingMessage];
    const text = (await response.setEncoding('utf8').toArray()).join('');
    return { status: response.statusCode, connection: response.headers.connection, text };
  };
  try {
    const slow = ask('/slow');
    // It is awaited below. This only keeps a failure before that from being reported twice.
    slow.catch(() => undefined);
    await answered;
    const started = performance.now();
    const closed = app.close();
    await wait(300);
    // Meanwhile a request still gets its answer. Fastify refuses this one before any hook.
    expect(await ask(`${base}/stations/%zz`)).toMatchObject({ status: 400, connection: 'close' });
    send();
    expect(await slow).toMatchObject({ status: 200, text: 'whole' });
    await closed;
    // Not only because everything was cut off in the end.
    expect(performance.now() - started).toBeLessThan(stopTimes.connections);
  } finally {
    agent.destroy();
    await app.close();
  }
});

/** An API with /slow, which answers when told to, and one connection that sent these requests. */
async function withRequests(paths: string[]) {
  const app = buildApp({ pool: {} as Pool, log: false });
  let answer = () => {};
  const mayAnswer = new Promise<void>((done) => (answer = done));
  app.get('/slow', async () => {
    await mayAnswer;
    return 'slow';
  });
  app.get('/quick', async () => 'quick');
  const answers: WeakRef<http.ServerResponse>[] = [];
  const ready: Promise<unknown>[] = [];
  app.server.on('request', ({ url }, response: http.ServerResponse) => {
    answers.push(new WeakRef(response));
    if (url === '/quick') ready.push(vi.waitUntil(() => response.writableEnded));
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  const socket = connect(port, '127.0.0.1');
  let got = '';
  socket.setEncoding('utf8').on('data', (part: string) => (got += part));
  socket.on('error', () => undefined);
  const send = async (more: string[]) => {
    const all = answers.length + more.length;
    socket.write(more.map((path) => `GET ${path} HTTP/1.1\r\nHost: a\r\n\r\n`).join(''));
    await vi.waitUntil(() => answers.length === all, { timeout: 20_000 });
    await Promise.all(ready.splice(0));
  };
  await send(paths);
  return { app, socket, answer, answers, send, got: () => got };
}

test('answers that waited behind another when the driver left are not kept, nor waited for', async () => {
  const { app, socket, answer, answers } = await withRequests([
    '/slow',
    ...Array<string>(20).fill('/quick'),
  ]);
  socket.destroy();
  await vi.waitUntil(
    () => new Promise((done) => app.server.getConnections((_error, count) => done(count === 0))),
  );
  answer();
  setFlagsFromString('--expose_gc');
  const collect = runInNewContext('gc') as () => void;
  const kept = () => {
    collect();
    return answers.filter((held) => held.deref()).length;
  };
  // Node itself may hold on to the first, or to the last, for a while.
  await expect.poll(kept, { timeout: 10_000 }).toBeLessThan(3);
  const started = performance.now();
  await app.close();
  // Otherwise it never ends. Even cutting off all connections does not help then.
  expect(performance.now() - started).toBeLessThan(stopTimes.connections);
});

test('a driver who leaves during the stop does not hold it, with answers behind another', async () => {
  const { app, socket } = await withRequests(['/slow', '/quick', '/quick']);
  const started = performance.now();
  const closed = app.close();
  await wait(100);
  socket.destroy();
  await closed;
  expect(performance.now() - started).toBeLessThan(stopTimes.connections);
});

test('many answers on one connection: only the last closes it, without going through all for each', async () => {
  const removed = vi.spyOn(http.OutgoingMessage.prototype, 'removeHeader');
  try {
    const { app, answer, send, got, socket } = await withRequests(Array<string>(200).fill('/slow'));
    const closed = once(socket, 'close');
    removed.mockClear();
    const stopped = app.close();
    await wait(100);
    await send(Array<string>(100).fill('/slow'));
    const calls = removed.mock.calls.filter(([name]) => name === 'Connection').length;
    // Once for each answer that is no longer the last. A loop inside the loop makes it over 40,000.
    expect(calls).toBeLessThanOrEqual(300);
    answer();
    await Promise.all([closed, stopped]);
    expect(got().match(/HTTP\/1\.1 200/g)).toHaveLength(300);
    expect(got().match(/^connection: close/gim)).toHaveLength(1);
    expect(got().lastIndexOf('HTTP/1.1')).toBeLessThan(got().search(/^connection: close/im));
  } finally {
    removed.mockRestore();
  }
});
