// QA tests of T42: drivers who sent several requests on one connection and left do not hold up the stop
// of the started API, and the answers of the others still arrive.
// Set QA_SERVER to start another file, for example an older one, to see these tests fail.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { base, stopOnMessage, stopServer } from '../src/http/testing.ts';

const serverFile = process.env.QA_SERVER ?? resolve(import.meta.dirname, '../src/server.ts');
const owner = createPool(testDatabaseUrl());
const soon = { timeout: 20_000, interval: 20 };
let server: ChildProcess;
let port = 0;
let output = '';
let others: PoolClient[] = [];
let sockets: Socket[] = [];

beforeEach(async () => {
  await resetReference(owner);
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  ({ port } = probe.address() as AddressInfo);
  probe.close();
  await once(probe, 'close');
  output = '';
  server = spawn(process.execPath, ['--import', stopOnMessage, serverFile], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl(), API_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  for (const stream of [server.stdout!, server.stderr!]) {
    stream.on('data', (part: Buffer) => (output += part.toString()));
  }
  await expect.poll(() => output, { timeout: 60_000 }).toContain('Server listening');
}, 90_000);

afterEach(async () => {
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
  // PostgreSQL can go on with a query of the ended API, which must not reach the next test.
  await expect.poll(() => count("state <> 'idle'"), soon).toBe(0);
}, 60_000);
afterAll(() => owner.end());

async function count(described: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND backend_type = 'client backend'
        AND pid <> pg_backend_pid() AND ${described}`,
  );
  return rows[0]!.n;
}
const waiting = () => count("wait_event_type = 'Lock'");

/** Makes the queries on the stations wait until the lock is given back. */
async function lock(): Promise<() => Promise<void>> {
  const other = await owner.connect();
  others.push(other);
  await other.query('BEGIN; LOCK TABLE station_record');
  return async () => void (await other.query('ROLLBACK'));
}

/** Each is another visitor, so that the rate limits stay out of the way. */
let visitors = 0;
const get = (path: string) => {
  visitors += 1;
  const from = `10.${(visitors >> 16) & 255}.${(visitors >> 8) & 255}.${visitors & 255}`;
  return `GET ${base}${path} HTTP/1.1\r\nHost: a\r\nX-Forwarded-For: ${from}\r\n\r\n`;
};
const quick = (times: number) => Array.from({ length: times }, () => get('/health')).join('');

/** A driver who sends all of this on one connection. */
async function driver(text: string) {
  const socket = connect(port, '127.0.0.1');
  sockets.push(socket);
  const parts: string[] = [];
  socket.setEncoding('utf8').on('data', (part: string) => parts.push(part));
  socket.on('error', () => undefined);
  const closed = once(socket, 'close');
  await once(socket, 'connect');
  socket.write(text);
  const statuses = () =>
    [...parts.join('').matchAll(/HTTP\/1\.1 (\d+)/g)].map(([, status]) => Number(status));
  return { socket, closed, statuses };
}

/** Until the API has handled all that was sent before. */
async function handled(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    const { socket, statuses } = await driver(get('/health'));
    await expect.poll(statuses, soon).toEqual([200]);
    socket.destroy();
    await wait(100);
  }
}

async function stop(): Promise<number> {
  const { code, took, seen } = await stopServer(server, () => output);
  console.log(
    `ended after ${took} ms (from outside ${seen}): ${expect.getState().currentTestName}`,
  );
  expect(code, output).toBe(0);
  expect(took).toBeLessThan(5_000);
  expect(seen).toBeLessThan(20_000);
  expect(output).not.toMatch(/Unhandled|ECONNRESET|EPIPE/);
  return took;
}

const ways: [string, (socket: Socket) => unknown][] = [
  ['closed the connection', (socket) => socket.destroy()],
  ['broke it off', (socket) => socket.resetAndDestroy()],
];

test.each(ways)(
  'drivers who %s before the signal leave nothing to wait for',
  async (_name, leave) => {
    const release = await lock();
    const drivers = [];
    for (const more of [1, 5, 200]) drivers.push(await driver(get('/filters') + quick(more)));
    await expect.poll(waiting, soon).toBe(3);
    await handled();
    for (const { socket } of drivers) leave(socket);
    await release();
    await expect.poll(() => count("state <> 'idle'"), soon).toBe(0);
    // Nothing is left to do. Far below 4.2 s, when the process is ended whatever still runs.
    expect(await stop()).toBeLessThan(3_000);
  },
  100_000,
);

test.each(ways)(
  'drivers who %s after the signal do not hold it, and the others get all answers',
  async (_name, leave) => {
    const release = await lock();
    const leaving = [
      await driver(get('/filters') + quick(1)),
      await driver(get('/filters') + quick(200)),
    ];
    const staying = await driver(get('/filters') + quick(200));
    await expect.poll(waiting, soon).toBe(3);
    await handled();
    const stopped = stop();
    await wait(300);
    for (const { socket } of leaving) leave(socket);
    await wait(200);
    await release();
    await staying.closed;
    expect(staying.statuses()).toEqual(Array(201).fill(200));
    expect(await stopped).toBeLessThan(3_000);
  },
  100_000,
);

test('drivers who left do not cut off a query that is given up: the others get the 503', async () => {
  await lock();
  const leaving = await driver(get('/filters') + quick(20));
  const staying = await driver(get('/filters') + quick(3));
  await expect.poll(waiting, soon).toBe(2);
  await handled();
  const stopped = stop();
  await wait(300);
  leaving.socket.destroy();
  await staying.closed;
  await stopped;
  expect(staying.statuses()).toEqual([503, 200, 200, 200]);
}, 100_000);
