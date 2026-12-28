// QA tests of T26: the started API ends within 5 s of the stop signal, whatever is open or running.
// Set QA_SERVER to start another file, for example an older one, to see these tests fail.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { base, expectContract, searchFrom, type Answer } from '../src/http/testing.ts';

const limitMs = 5_000;
const serverFile = process.env.QA_SERVER ?? resolve(import.meta.dirname, '../src/server.ts');
const owner = createPool(testDatabaseUrl());
const soon = { timeout: 4_000, interval: 20 };
let server: ChildProcess;
let proxy: Server;
/** What the proxy between API and database does: pass on, or say nothing more. */
let silent = false;
let port = 0;
let output = '';
let agent: http.Agent;
let others: PoolClient[] = [];
let sockets: Socket[] = [];

// Windows cannot send SIGTERM, so the process gives it to itself when it gets a message.
const onMessage = "process.once('message',()=>{process.disconnect();process.emit('SIGTERM')})";

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port: free } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return free;
}

beforeEach(async () => {
  await resetReference(owner);
  silent = false;
  output = '';
  agent = new http.Agent({ keepAlive: true });
  const real = new URL(testDatabaseUrl());
  proxy = createServer((near) => {
    const far = connect(Number(real.port), real.hostname);
    near.on('data', (part) => void (silent || far.write(part)));
    far.on('data', (part) => void (silent || near.write(part)));
    near.on('error', () => undefined).on('close', () => far.destroy());
    far.on('error', () => undefined).on('close', () => near.destroy());
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const url = new URL(real);
  url.hostname = '127.0.0.1';
  url.port = String((proxy.address() as AddressInfo).port);
  port = await freePort();
  server = spawn(
    process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(onMessage)}`, serverFile],
    {
      env: { ...process.env, DATABASE_URL: url.href, API_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  for (const stream of [server.stdout!, server.stderr!]) {
    stream.on('data', (part: Buffer) => (output += part.toString()));
  }
  await expect.poll(() => output, { timeout: 60_000 }).toContain('Server listening');
}, 90_000);

afterEach(async () => {
  agent.destroy();
  for (const socket of sockets) socket.destroy();
  for (const other of others) {
    await other.query('ROLLBACK');
    other.release();
  }
  sockets = [];
  others = [];
  if (server.exitCode === null && server.signalCode === null) {
    const ended = once(server, 'exit');
    server.kill('SIGKILL');
    await ended;
  }
  proxy.close();
  // PostgreSQL can go on with a query of the ended API, which must not reach the next test.
  await expect.poll(() => count("state <> 'idle'"), { timeout: 20_000 }).toBe(0);
}, 30_000);
afterAll(() => owner.end());

/** Each call is another visitor unless it is given, so that the rate limits stay out of the way. */
let visitors = 0;
function send(method: string, path: string, body?: object, via = agent): Promise<Answer> {
  visitors += 1;
  return new Promise((done, failed) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: base + path,
        agent: via,
        headers: {
          'x-forwarded-for': `198.51.${(visitors >> 8) & 255}.${visitors & 255}`,
          ...(body && { 'content-type': 'application/json' }),
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (part: string) => (text += part));
        response.on('error', failed);
        response.on('end', () =>
          done({ statusCode: response.statusCode ?? 0, headers: response.headers, body: text }),
        );
      },
    );
    request.on('error', failed);
    request.end(body && JSON.stringify(body));
  });
}
const lat = 12.345678;
const searchBody = () => searchFrom({ kind: 'device', lat, lon: 0 }, 5, {}, 'new');
const search = () => send('POST', '/searches', searchBody());

/** How many connections to the test database, apart from this one, are as described. */
async function count(described: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND backend_type = 'client backend'
        AND pid <> pg_backend_pid() AND ${described}`,
  );
  return rows[0]!.n;
}
const waiting = () => count("wait_event_type = 'Lock'");

/** Makes the queries on a table wait until the lock is given back. */
async function lock(table: string): Promise<() => Promise<void>> {
  const other = await owner.connect();
  others.push(other);
  await other.query(`BEGIN; LOCK TABLE ${table}`);
  return async () => void (await other.query('ROLLBACK'));
}

/** Whether the API answers another visitor quickly, three times in a row. */
async function responds(): Promise<boolean> {
  for (let index = 0; index < 3; index += 1) {
    const started = performance.now();
    await send('GET', '/stations/%zz');
    if (performance.now() - started > 100) return false;
    await wait(100);
  }
  return true;
}

/** Gives the signal and checks that the API ends in time and without a fault. */
async function stop(): Promise<number> {
  const started = performance.now();
  const ended = once(server, 'exit');
  server.send('stop');
  const [code] = (await ended) as [number | null];
  const took = Math.round(performance.now() - started);
  console.log(`ended after ${took} ms: ${expect.getState().currentTestName}`);
  expect(took).toBeLessThan(limitMs);
  expect(code, output).toBe(0);
  return took;
}

async function saved(metric: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    'SELECT coalesce(sum(count), 0)::int AS n FROM daily_total WHERE metric = $1',
    [metric],
  );
  return rows[0]!.n;
}
// The type is not checked. On a busy computer the query can reach its own limit before the stop ends.
const lost = () =>
  output
    .split('\n')
    .filter((line) => line.includes('totals_not_saved'))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
function expectNothingPrivate(): void {
  expect(output).not.toContain(String(lat));
  expect(output).not.toContain('198.51.');
  expect(output).not.toContain('SELECT');
  expect(output).not.toContain('Unhandled');
}

/** Opens a plain connection and collects what the API sends on it. */
async function raw(text: string): Promise<{ socket: Socket; got: () => string }> {
  const socket = connect(port, '127.0.0.1');
  sockets.push(socket);
  let got = '';
  socket.setEncoding('utf8').on('data', (part: string) => (got += part));
  socket.on('error', () => undefined);
  await once(socket, 'connect');
  if (text) socket.write(text);
  return { socket, got: () => got };
}
const get = (path: string) => `GET ${base}${path} HTTP/1.1\r\nHost: a\r\n\r\n`;
const statuses = (text: string) =>
  [...text.matchAll(/HTTP\/1\.1 (\d+)/g)].map(([, status]) => Number(status));

test('8 idle connections, as nginx keeps them, do not hold the API', async () => {
  await Promise.all(Array.from({ length: 8 }, () => send('GET', '/filters')));
  expect(await stop()).toBeLessThan(2_000);
}, 100_000);

test('a slow query on one of 8 kept-open connections: its driver gets the 503', async () => {
  await Promise.all(Array.from({ length: 8 }, () => send('GET', '/filters')));
  await lock('station_record');
  const slow = send('GET', '/filters');
  await expect.poll(waiting, soon).toBe(1);
  const [answer] = await Promise.all([slow, stop()]);
  expect(answer.statusCode).toBe(503);
  expect(answer.headers.connection).toBe('close');
  expectContract('GET', '/filters', answer);
  expectNothingPrivate();
}, 100_000);

test('each endpoint gives the 503 of the contract when its query is given up', async () => {
  await search();
  // Its total is saved after the answer, and would wait for the lock too.
  await expect.poll(() => saved('search'), soon).toBe(1);
  await lock('station_record, place, source, daily_total, app_setting');
  const calls: [method: string, template: string, path: string, body?: object][] = [
    ['GET', '/site', '/site'],
    ['GET', '/states/{state}', '/states/test-state'],
    ['GET', '/filters', '/filters'],
    ['GET', '/networks', '/networks'],
    ['GET', '/about-data', '/about-data'],
    ['GET', '/stations/{stationId}', '/stations/T1'],
    ['POST', '/searches', '/searches', searchBody()],
    ['POST', '/places/search', '/places/search', { text: 'tes' }],
    ['POST', '/events', '/events', { type: 'station_opened' }],
  ];
  const running = Promise.all(calls.map(([method, , path, body]) => send(method, path, body)));
  await expect.poll(waiting, soon).toBe(calls.length);
  const [answers] = await Promise.all([running, stop()]);
  for (const [index, answer] of answers.entries()) {
    const [method, template] = calls[index]!;
    expect(answer.statusCode, template).toBe(503);
    expectContract(method, template, answer);
  }
  expectNothingPrivate();
}, 100_000);

test('14 slow requests on 10 connections all get their 503', async () => {
  await search();
  await lock('station_record');
  const running = Promise.all(Array.from({ length: 14 }, search));
  await expect.poll(waiting, soon).toBe(10);
  const [answers] = await Promise.all([running, stop()]);
  expect(answers.map(({ statusCode }) => statusCode)).toEqual(Array(14).fill(503));
  expect(await saved('search')).toBe(1);
  expect(output).not.toContain('totals_not_saved');
  expectNothingPrivate();
}, 100_000);

test('requests that can finish are answered, and all their totals are saved', async () => {
  const release = await lock('station_record');
  const running = Promise.all([
    ...Array.from({ length: 6 }, search),
    send('POST', '/events', { type: 'station_opened' }),
  ]);
  await expect.poll(waiting, soon).toBe(6);
  const stopped = stop();
  await wait(1_500);
  await release();
  const answers = await running;
  expect(answers.map(({ statusCode }) => statusCode)).toEqual([...Array(6).fill(200), 204]);
  await stopped;
  expect(await saved('search')).toBe(6);
  expect(await saved('station_opened')).toBe(1);
  expect(output).not.toContain('totals_not_saved');
}, 100_000);

test('requests already sent on the same connection are answered in order', async () => {
  await search();
  const release = await lock('station_record');
  const { got, socket } = await raw(get('/filters') + get('/health') + get('/about-data'));
  const closed = once(socket, 'close');
  await expect.poll(waiting, soon).toBe(1);
  // The other two must be ready. An answer made after the signal may say that it is the last, and
  // then nothing that arrives later is answered.
  await wait(1_000);
  for (let index = 0; index < 3; index += 1) await send('GET', '/about-data');
  const stopped = stop();
  await wait(500);
  // This one arrives after the signal.
  socket.write(get('/stations/T1'));
  await wait(200);
  await release();
  await closed;
  await stopped;
  expect(statuses(got())).toEqual([200, 200, 200, 200]);
  expect(got().match(/connection: close/gi)).toHaveLength(1);
}, 100_000);

test('totals that cannot be saved are logged once, with the right number', async () => {
  await search();
  await expect.poll(() => saved('search'), soon).toBe(1);
  await lock('daily_total');
  await Promise.all(Array.from({ length: 5 }, search));
  await expect.poll(waiting, soon).toBe(1);
  await stop();
  expect(lost()).toHaveLength(1);
  // Each search adds the same totals, so the number is that of one search, five times.
  expect((lost()[0]!.lost as number) % 5).toBe(0);
  expect(lost()[0]!.lost).toBeGreaterThanOrEqual(5);
  expectNothingPrivate();
}, 100_000);

test('a save that begins just before the end does not hold the API', async () => {
  const release = await lock('daily_total IN EXCLUSIVE MODE');
  await search();
  await expect.poll(waiting, soon).toBe(1);
  await search();
  const next = lock('daily_total IN EXCLUSIVE MODE');
  await expect.poll(waiting, soon).toBe(2);
  const stopped = stop();
  await wait(3_800);
  await release();
  await next;
  await stopped;
  expect(lost()).toHaveLength(1);
}, 100_000);

test.each([
  ['nothing', ''],
  ['half a header', `GET ${base}/filters HTTP/1.1\r\nHos`],
  [
    'half a body',
    `POST ${base}/events HTTP/1.1\r\nHost: a\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{`,
  ],
  ['a request, then half of another', `${get('/filters')}GET ${base}/fil`],
])(
  'connections that sent %s do not hold the API',
  async (_name, text) => {
    await search();
    await Promise.all(Array.from({ length: 5 }, () => raw(text)));
    await wait(300);
    await stop();
    expect(output).not.toContain('totals_not_saved');
  },
  100_000,
);

test('drivers who left before the signal, or leave after it, do not hide lost totals', async () => {
  const release = await lock('station_record');
  const before = await raw(get('/filters'));
  await expect.poll(waiting, soon).toBe(1);
  before.socket.destroy();
  await wait(200);
  await release();
  await expect.poll(() => count("state <> 'idle'"), soon).toBe(0);
  await lock('daily_total');
  await search();
  await expect.poll(waiting, soon).toBe(1);
  await lock('station_record');
  const after = await raw(get('/filters'));
  await expect.poll(waiting, soon).toBe(2);
  const stopped = stop();
  await wait(300);
  after.socket.destroy();
  await stopped;
  expect(lost()).toHaveLength(1);
  expectNothingPrivate();
}, 100_000);

test('a database that goes silent does not hold the API', async () => {
  await Promise.all(Array.from({ length: 10 }, () => send('GET', '/filters')));
  await search();
  await expect.poll(() => count("state <> 'idle'"), soon).toBe(0);
  silent = true;
  const running = Promise.all(Array.from({ length: 14 }, () => send('GET', '/filters')));
  await wait(700);
  const [answers] = await Promise.all([running, stop()]);
  expect(answers.map(({ statusCode }) => statusCode)).toEqual(Array(14).fill(503));
  expectNothingPrivate();
}, 100_000);

test('a database that goes silent while totals are saved: they are logged as lost once', async () => {
  await search();
  await expect.poll(() => saved('search'), soon).toBe(1);
  const release = await lock('daily_total');
  await search();
  await expect.poll(waiting, soon).toBe(1);
  silent = true;
  await release();
  await stop();
  expect(lost()).toHaveLength(1);
  expectNothingPrivate();
}, 100_000);

test('drivers who keep coming until the end do not hold the API, nor hide lost totals', async () => {
  await lock('daily_total');
  await search();
  await expect.poll(waiting, soon).toBe(1);
  let going = true;
  let answered = 0;
  const codes = new Map<string, number>();
  const drivers = Array.from({ length: 40 }, async () => {
    const own = new http.Agent({ keepAlive: true });
    while (going) {
      const result = await send('GET', '/stations/none', undefined, own).then(
        ({ statusCode }) => String(statusCode),
        (error: NodeJS.ErrnoException) => error.code ?? error.message,
      );
      codes.set(result, (codes.get(result) ?? 0) + 1);
      if (/^\d+$/.test(result)) answered += 1;
      else await wait(5);
    }
    own.destroy();
  });
  await wait(500);
  try {
    await stop();
  } finally {
    going = false;
    await Promise.all(drivers);
    console.log(`under load: ${answered} answered`, Object.fromEntries(codes));
  }
  expect(lost()).toHaveLength(1);
}, 100_000);

test.each([
  ['100', 1],
  ['1,000', 10],
])(
  'drivers who do not read %s answers do not hold the API',
  async (_name, parts) => {
    await lock('daily_total');
    await search();
    await expect.poll(waiting, soon).toBe(1);
    for (let index = 0; index < 4; index += 1) {
      const { socket } = await raw('');
      socket.pause();
      // Refused addresses over the limit are cheap, and the answers fill what the system holds.
      for (let part = 0; part < parts; part += 1) socket.write(get('/stations/%zz').repeat(100));
    }
    // Until all are handled the API is too busy to see the signal. nginx never sends so many at once.
    await expect.poll(responds, { timeout: 30_000, interval: 300 }).toBe(true);
    const stopped = stop();
    await wait(500);
    // Two of them break off in the middle of an answer.
    sockets[0]!.resetAndDestroy();
    sockets[1]!.resetAndDestroy();
    await stopped;
    expect(lost()).toHaveLength(1);
    expect(output).not.toMatch(/Unhandled|ECONNRESET|EPIPE/);
  },
  100_000,
);
