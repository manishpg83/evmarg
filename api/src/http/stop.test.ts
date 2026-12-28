import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import type { Pool } from 'pg';
import { expect, test } from 'vitest';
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
