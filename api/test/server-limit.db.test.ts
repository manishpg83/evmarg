// The API as it is really started: api/src/server.ts in a process of its own.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { base, expectContract, searchFrom } from '../src/http/testing.ts';

const owner = createPool(testDatabaseUrl());
let server: ChildProcess | undefined;
let port = 0;
let output = '';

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
// With /site, which makes two queries at once, these fill the 10 connections of the API.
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

beforeAll(async () => {
  await resetReference(owner);
  port = await freePort();
  const started = spawn(process.execPath, [resolve(import.meta.dirname, '../src/server.ts')], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl(), API_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = started;
  await new Promise<void>((done, fail) => {
    const read = (part: Buffer) => {
      output += part.toString();
      if (output.includes('Server listening')) done();
    };
    started.stdout.on('data', read);
    started.stderr.on('data', read);
    started.once('error', fail);
    started.once('exit', () => fail(new Error(`The API stopped: ${output}`)));
  });
}, 60_000);

afterAll(async () => {
  if (server?.exitCode === null) {
    const stopped = once(server, 'exit');
    server.kill('SIGKILL');
    await stopped;
  }
  await owner.end();
});

test('a query over the limit gives the 503 of the contract and frees its connection', async () => {
  await whileDataIsLocked(async () => {
    const answers = await Promise.all(calls.map(send));
    for (const [index, { statusCode, body, seconds }] of answers.entries()) {
      const { path } = calls[index]!;
      expect(statusCode, path).toBe(503);
      expect(codeOf(body), path).toBe(
        path === '/places/search' ? 'place_search_unavailable' : 'service_unavailable',
      );
      // It did wait for the query, and stopped well before the 30 s of nginx.
      expect(seconds, path).toBeGreaterThan(4);
      expect(seconds, path).toBeLessThan(20);
    }
    // PostgreSQL, not only a full pool, ended them.
    expect(output).toContain('"code":"57014"');

    // The data is still locked, but the queries have stopped and /health gets a connection.
    const { rows } = await owner.query<{ running: number }>(
      `SELECT count(*)::int AS running FROM pg_stat_activity
        WHERE datname = current_database() AND state = 'active' AND wait_event_type = 'Lock'`,
    );
    expect(rows[0]!.running).toBe(0);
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

test('imports and maintainer commands keep the longer limit', async () => {
  // They use createPool without a limit of their own, as this file does.
  const { rows } = await owner.query('SHOW statement_timeout');
  expect(rows).toEqual([{ statement_timeout: '30s' }]);
});
