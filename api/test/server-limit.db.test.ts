// The API as it is really started: api/src/server.ts in a process of its own.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { base, expectContract, searchFrom } from '../src/http/testing.ts';

const owner = createPool(testDatabaseUrl());
let server: ChildProcess | undefined;
let port = 0;
let output = '';

/** Between the API and PostgreSQL, so that a test can make the database stop responding. */
let proxy: Server | undefined;
let proxyUrl = '';
/** The open connections to the proxy. */
const links = new Set<Socket>();
/** While the database is silent: what each side has sent, which arrives late. */
let held: (() => void)[] | undefined;

function respondAgain(): void {
  const late = held ?? [];
  held = undefined;
  for (const deliver of late) deliver();
}

async function startProxy(): Promise<void> {
  const real = new URL(testDatabaseUrl());
  const pass = (from: Socket, to: Socket) => {
    from.on('data', (part) => {
      const deliver = () => void to.write(part);
      if (held) held.push(deliver);
      else deliver();
    });
    from.on('error', () => undefined).on('close', () => to.destroy());
  };
  const opened = createServer((near) => {
    links.add(near);
    near.on('close', () => links.delete(near));
    const far = connect(Number(real.port || 5432), real.hostname);
    pass(near, far);
    pass(far, near);
  }).listen(0, '127.0.0.1');
  proxy = opened;
  await once(opened, 'listening');
  const url = new URL(real);
  url.hostname = '127.0.0.1';
  url.port = String((opened.address() as AddressInfo).port);
  proxyUrl = url.href;
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port: free } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return free;
}

interface Call {
  method: 'GET' | 'POST';
  /** As the contract writes it. */
  path: string;
  /** The real address, when it differs from the path. */
  address?: string;
  body?: object;
}

async function send({ method, path, address = path, body }: Call) {
  const started = performance.now();
  const response = await fetch(`http://127.0.0.1:${port}${base}${address}`, {
    method,
    // nginx waits no longer than this.
    signal: AbortSignal.timeout(30_000),
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  const answer = {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  };
  expectContract(method, path, answer);
  return { ...answer, seconds: (performance.now() - started) / 1_000 };
}

const codeOf = (body: string): string =>
  (JSON.parse(body) as { error: { code: string } }).error.code;

const newSearch: Call = {
  method: 'POST',
  path: '/searches',
  body: searchFrom({ kind: 'device', lat: 0, lon: 0 }, 5),
};
// These 9 share one read of the states, which the API then holds for a minute. Once it is loaded,
// each makes one query of its own at a time, so they use 9 of the API's 10 connections.
const calls: Call[] = [
  { method: 'GET', path: '/site' },
  { method: 'GET', path: '/states/{state}', address: '/states/test-state' },
  { method: 'GET', path: '/filters' },
  { method: 'GET', path: '/networks' },
  { method: 'GET', path: '/about-data' },
  { method: 'GET', path: '/stations/{stationId}', address: '/stations/T1' },
  newSearch,
  { method: 'POST', path: '/places/search', body: { text: 'tes' } },
  { method: 'POST', path: '/events', body: { type: 'station_opened' } },
];

/** Every query on data waits while work runs, as if it were slow. */
async function whileDataIsLocked(work: () => Promise<void>): Promise<void> {
  const other = await owner.connect();
  try {
    await other.query(
      `BEGIN; LOCK TABLE state, area, app_setting, source, network, connector_type, station,
         station_record, import_run, place, daily_total`,
    );
    await work();
  } finally {
    await other.query('ROLLBACK');
    other.release();
  }
}

/** How many queries wait for the lock. */
async function waiting(): Promise<number> {
  const { rows } = await owner.query<{ running: number }>(
    `SELECT count(*)::int AS running FROM pg_stat_activity
      WHERE datname = current_database() AND state = 'active' AND wait_event_type = 'Lock'`,
  );
  return rows[0]!.running;
}

/** Sends all calls while the data is locked. Each then waits in its own query, not in the states. */
async function sendAllSlow() {
  const answers = calls.map(send);
  // A failure is reported where the answers are awaited.
  for (const answer of answers) answer.catch(() => undefined);
  await expect.poll(waiting, { timeout: 4_500, interval: 20 }).toBe(calls.length);
  return answers;
}

function expectUnavailable(path: string, { statusCode, body }: Awaited<ReturnType<typeof send>>) {
  expect(statusCode, path).toBe(503);
  expect(codeOf(body), path).toBe(
    path === '/places/search' ? 'place_search_unavailable' : 'service_unavailable',
  );
}

// If the test program is ended from outside, its channel to the API closes and the API ends too.
const endWithTests = "process.on('disconnect',()=>process.exit())";

/** Ends the program, unless it never started or has already ended, also by a signal. */
async function end(program: ChildProcess | undefined): Promise<void> {
  if (!program || program.exitCode !== null || program.signalCode !== null) return;
  const stopped = once(program, 'exit');
  program.kill('SIGKILL');
  await stopped;
}

// Each test has its own API, so that no states are held yet and no rate limit is used up.
beforeEach(async () => {
  await resetReference(owner);
  await startProxy();
  port = await freePort();
  output = '';
  const started = spawn(
    process.execPath,
    [
      '--import',
      `data:text/javascript,${encodeURIComponent(endWithTests)}`,
      resolve(import.meta.dirname, '../src/server.ts'),
    ],
    {
      env: { ...process.env, DATABASE_URL: proxyUrl, API_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  server = started;
  await new Promise<void>((done, fail) => {
    const read = (part: Buffer) => {
      output += part.toString();
      if (output.includes('Server listening')) done();
    };
    started.stdout!.on('data', read);
    started.stderr!.on('data', read);
    started.once('error', fail);
    started.once('exit', () => fail(new Error(`The API stopped: ${output}`)));
  });
}, 60_000);

afterEach(async () => {
  try {
    await end(server);
  } finally {
    respondAgain();
    for (const link of links) link.destroy();
    proxy?.close();
  }
}, 30_000);
// A hook of its own, so that it also runs when the one above fails.
afterAll(() => owner.end());

test('a query over the limit gives the 503 of the contract and frees its connection', async () => {
  await send(calls[1]!);
  await whileDataIsLocked(async () => {
    const answers = await sendAllSlow();
    for (const [index, answer] of (await Promise.all(answers)).entries()) {
      const { path } = calls[index]!;
      expectUnavailable(path, answer);
      // It did wait for the query, and stopped well before the 30 s of nginx.
      expect(answer.seconds, path).toBeGreaterThan(4);
      expect(answer.seconds, path).toBeLessThan(20);
    }
    // PostgreSQL, not only a full pool, ended them.
    expect(output).toContain('"code":"57014"');

    // The data is still locked, but the queries stop and /health gets a connection. An answer does
    // not wait for every query, so the last one can end a moment later.
    await expect.poll(waiting, { timeout: 5_000 }).toBe(0);
    expect((await send({ method: 'GET', path: '/health' })).statusCode).toBe(200);
  });
  for (const call of calls) expect((await send(call)).statusCode, call.path).toBeLessThan(300);
}, 60_000);

test('more slow searches than connections all get a 503 before nginx gives up', async () => {
  await whileDataIsLocked(async () => {
    const answers = await Promise.all(Array.from({ length: 30 }, () => send(newSearch)));
    expect(answers.map(({ statusCode }) => statusCode)).toEqual(Array(30).fill(503));
    expect(Math.max(...answers.map(({ seconds }) => seconds))).toBeLessThan(25);
  });
  expect((await send(newSearch)).statusCode).toBe(200);
}, 60_000);

test('a database that stops responding gives the 503, and its connections are not used again', async () => {
  await send(calls[1]!);
  let before: Socket[] = [];
  await whileDataIsLocked(async () => {
    const answers = await sendAllSlow();
    held = [];
    before = [...links];
    expect(before.length).toBeGreaterThanOrEqual(calls.length);
    for (const [index, answer] of (await Promise.all(answers)).entries()) {
      const { path } = calls[index]!;
      expectUnavailable(path, answer);
      // PostgreSQL's own limit goes first when it can.
      expect(answer.seconds, path).toBeGreaterThan(5);
      expect(answer.seconds, path).toBeLessThan(15);
    }
    // No answer of PostgreSQL arrived: the API gave up by itself.
    expect(output).not.toContain('57014');
    // The API has closed the connections that it gave up, while the database is still silent. The
    // time is below the 10 s after which the pool closes a connection that it did keep for use.
    const stillOpen = () => before.filter((link) => links.has(link)).length;
    await expect.poll(stillOpen, { timeout: 5_000 }).toBe(0);
  });
  // A new connection gets no answer either.
  const health = await send({ method: 'GET', path: '/health' });
  expectUnavailable('/health', health);
  expect(health.seconds).toBeLessThan(15);

  // What was sent before now arrives late. Every endpoint works again, without a restart.
  respondAgain();
  for (const call of calls) expect((await send(call)).statusCode, call.path).toBeLessThan(300);
}, 90_000);

test('imports and maintainer commands keep the longer limit', async () => {
  // They use createPool without limits of their own, as this file does.
  const { rows } = await owner.query('SHOW statement_timeout');
  expect(rows).toEqual([{ statement_timeout: '30s' }]);
  expect(owner.options.query_timeout).toBeUndefined();

  // They also wait for an answer for longer than the API does.
  const command = createPool(proxyUrl);
  try {
    await command.query('SELECT 1');
    held = [];
    const slow = command.query('SELECT 2 AS answer');
    slow.catch(() => undefined);
    await wait(8_000);
    respondAgain();
    expect((await slow).rows).toEqual([{ answer: 2 }]);
  } finally {
    await command.end();
  }
}, 60_000);

test('cleaning up does not hang when the API was ended by a signal or never started', async () => {
  const first = server!;
  const exit = once(first, 'exit');
  first.kill('SIGKILL');
  await exit;
  expect(first.exitCode).toBeNull();
  await end(first);

  const missing = spawn('no-such-program-of-evmarg');
  await once(missing, 'error');
  await end(missing);
}, 20_000);

test('the API of these tests ends when the test program is gone', async () => {
  const exit = once(server!, 'exit');
  // What happens to the channel when the test program is ended from outside.
  server!.disconnect();
  await exit;
}, 20_000);
