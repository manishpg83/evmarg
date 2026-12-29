// How the started API stops: always within 5 s, and nothing that can end in time is lost.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { createPool } from '../db/pool.ts';
import { resetReference } from '../db/reference.ts';
import { testDatabaseUrl } from '../env.ts';
import { stopTimes } from './stop.ts';
import {
  base,
  expectContract,
  searchFrom,
  stopOnMessage,
  stopServer,
  type Answer,
} from './testing.ts';

const owner = createPool(testDatabaseUrl());
let server: ChildProcess;
let port = 0;
let output = '';
/** Below the 5 s after which the API gives up a query. */
const soon = { timeout: 4_500, interval: 20 };
/** Keeps its connections open, as nginx does. */
let agent: http.Agent;
let others: PoolClient[] = [];
let sockets: Socket[] = [];

beforeEach(async () => {
  await resetReference(owner);
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  port = (probe.address() as AddressInfo).port;
  probe.close();
  await once(probe, 'close');
  agent = new http.Agent({ keepAlive: true });
  output = '';
  server = spawn(
    process.execPath,
    ['--import', stopOnMessage, resolve(import.meta.dirname, '../server.ts')],
    {
      env: { ...process.env, DATABASE_URL: testDatabaseUrl(), API_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  for (const stream of [server.stdout!, server.stderr!]) {
    stream.on('data', (part: Buffer) => (output += part.toString()));
  }
  // Starting can take long on a busy computer. Only the stop has a limit.
  await expect.poll(() => output, { timeout: 60_000 }).toContain('Server listening');
}, 90_000);

afterEach(async () => {
  agent.destroy();
  for (const socket of sockets) socket.destroy();
  for (const other of others) {
    await other.query('ROLLBACK');
    other.release();
  }
  others = [];
  sockets = [];
  if (server.exitCode === null && server.signalCode === null) {
    const ended = once(server, 'exit');
    server.kill('SIGKILL');
    await ended;
  }
  // PostgreSQL goes on with a query after the API has ended. Its total must not reach the next test.
  await expect.poll(busy, { timeout: 20_000 }).toBe(0);
}, 30_000);
afterAll(() => owner.end());

function send(method: string, path: string, body?: object): Promise<Answer> {
  return new Promise((done, failed) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: base + path,
        agent,
        headers: body && { 'content-type': 'application/json' },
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
const search = () =>
  send('POST', '/searches', searchFrom({ kind: 'device', lat: 0, lon: 0 }, 5, {}, 'new'));

/** Makes the queries on a table wait until the lock is given back. */
async function lock(table: string): Promise<() => Promise<void>> {
  const other = await owner.connect();
  others.push(other);
  await other.query(`BEGIN; LOCK TABLE ${table}`);
  return async () => void (await other.query('ROLLBACK'));
}

/** How many queries wait for a lock. */
async function waiting(): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`,
  );
  return rows[0]!.n;
}

/** How many other connections still run a query. */
async function busy(): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND backend_type = 'client backend'
        AND pid <> pg_backend_pid() AND state <> 'idle'`,
  );
  return rows[0]!.n;
}

/** Gives the signal, and checks the end. The result is the time that the API took, in milliseconds. */
async function stop(): Promise<number> {
  const { code, took, seen } = await stopServer(server, () => output);
  const name = expect.getState().currentTestName;
  console.log(`ended after ${took} ms (from outside ${seen}): ${name}`);
  expect(code, output).toBe(0);
  expect(took).toBeLessThan(5_000);
  // Whatever the computer does: systemd kills the API then.
  expect(seen).toBeLessThan(20_000);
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

test('a request that ends in time gets its answer, and its open connection does not hold the API', async () => {
  await search();
  const release = await lock('station_record');
  const running = Promise.all([search(), search(), search()]);
  await expect.poll(waiting, soon).toBe(3);
  const stopped = stop();
  await wait(500);
  await release();
  for (const answer of await running) {
    expect(answer.statusCode).toBe(200);
    expectContract('POST', '/searches', answer);
    expect(answer.headers.connection).toBe('close');
  }
  // It ended by itself, before anything was cut off.
  expect(await stopped).toBeLessThan(stopTimes.connections);
  expect(await saved('search')).toBe(4);
  expect(output).not.toContain('totals_not_saved');
}, 100_000);

test('slow queries get the 503 of the contract, and leave a connection to save the totals', async () => {
  await search();
  // Refused without a query. The last one adds a total, which has to wait: no connection is free.
  await Promise.all(Array.from({ length: 300 }, () => send('GET', '/stations/%zz')));
  await lock('station_record');
  const running = Promise.all(Array.from({ length: 14 }, search));
  await expect.poll(waiting, soon).toBe(10);
  expect((await send('GET', '/stations/%zz')).statusCode).toBe(429);
  await stop();
  for (const answer of await running) {
    expect(answer.statusCode).toBe(503);
    expectContract('POST', '/searches', answer);
  }
  expect(await saved('request_refused')).toBe(1);
  expect(output).toContain('"code":"STOPPING"');
  expect(output).not.toContain('totals_not_saved');
}, 100_000);

test('totals that cannot be saved are logged once', async () => {
  await search();
  await expect.poll(() => saved('search'), soon).toBe(1);
  await lock('daily_total');
  await search();
  await expect.poll(waiting, soon).toBe(1);
  await stop();
  expect(lost()).toMatchObject([{ lost: 2 }]);
}, 100_000);

test('a save that begins after the signal does not get its own 5 s', async () => {
  const release = await lock('daily_total IN EXCLUSIVE MODE');
  await search();
  await expect.poll(waiting, soon).toBe(1);
  await search();
  // Others can still read the table. This lock comes after the first save and before the second.
  const next = lock('daily_total IN EXCLUSIVE MODE');
  await expect.poll(waiting, soon).toBe(2);
  const stopped = stop();
  // Its own 5 s would end after the API. The first save must still have time to end.
  await wait(1_000);
  await release();
  await next;
  await stopped;
  expect(await saved('search')).toBe(1);
  expect(lost()).toMatchObject([{ lost: 2 }]);
}, 100_000);

test.each([
  ['nothing', ''],
  ['half a request', `POST ${base}/searches HTTP/1.1\r\nHost: a\r\nContent-Length: 50\r\n\r\n{`],
])(
  'a connection that sent %s does not hold the API, nor hide that totals were lost',
  async (_name, text) => {
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    socket.on('error', () => undefined);
    await once(socket, 'connect');
    if (text) socket.write(text);
    await lock('daily_total');
    await search();
    await expect.poll(waiting, soon).toBe(1);
    await stop();
    // The API reports them only once all connections are closed, and with what is left of the time.
    expect(lost()).toMatchObject([{ lost: 2 }]);
  },
  100_000,
);

test('drivers who sent several requests and left do not hold the API, nor hide lost totals', async () => {
  await search();
  await expect.poll(() => saved('search'), soon).toBe(1);
  const release = await lock('station_record');
  const socket = connect(port, '127.0.0.1');
  sockets.push(socket);
  socket.on('error', () => undefined);
  await once(socket, 'connect');
  // The others are ready, but wait behind the first. Not every Node 24 says that they are given up.
  const get = (path: string) => `GET ${base}${path} HTTP/1.1\r\nHost: a\r\n\r\n`;
  socket.write(get('/filters') + get('/health').repeat(5));
  await expect.poll(waiting, soon).toBe(1);
  await send('GET', '/health');
  socket.destroy();
  await release();
  await expect.poll(busy, soon).toBe(0);
  await lock('daily_total');
  await search();
  await expect.poll(waiting, soon).toBe(1);
  await stop();
  expect(lost()).toMatchObject([{ lost: 2 }]);
}, 100_000);
