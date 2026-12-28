// QA tests of T20: the API of api/src/server.ts, started in a process of its own, with slow queries.
// Answers are checked against api-contract.yaml itself. The API works as its own database role.
// Set QA_SERVER to start another file, for example one without the limit, to see these tests fail.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import addFormats from 'ajv-formats';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { parse } from 'yaml';
import { createPool } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { createApiRolePool, searchFrom } from '../src/http/testing.ts';

type Json = Record<string, unknown>;
interface Got {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  seconds: number;
}
interface Call {
  method: 'GET' | 'POST';
  /** As the contract writes it. */
  template: string;
  path?: string;
  body?: object;
}

const contract = parse(
  readFileSync(resolve(import.meta.dirname, '../../docs/architecture/api-contract.yaml'), 'utf8'),
) as { paths: Record<string, Record<string, { responses: Record<string, Json> }>> };
const ajv = addFormats.default(new Ajv2020({ strict: false, allErrors: true }));
ajv.addSchema(contract, 'yaml');

const serverFile = process.env.QA_SERVER ?? resolve(import.meta.dirname, '../src/server.ts');
const owner = createPool(testDatabaseUrl());
let api: Awaited<ReturnType<typeof createApiRolePool>>;
let server: ChildProcess | undefined;
let port = 0;
let output = '';
let visitors = 0;
let placeId = '';

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port: free } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return free;
}

/** Each call is another visitor, so that the rate limits stay out of the way. */
function send({ method, template, path = template, body }: Call): Promise<Got> {
  visitors += 1;
  const visitor = `198.51.${(visitors >> 8) & 255}.${visitors & 255}`;
  const payload = body && JSON.stringify(body);
  const started = performance.now();
  return new Promise((done, failed) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: `/api/v1${path}`,
        agent: false,
        headers: {
          'x-forwarded-for': visitor,
          ...(payload && {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload),
          }),
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (part: string) => (text += part));
        response.on('end', () =>
          done({
            status: response.statusCode ?? 0,
            headers: response.headers,
            text,
            seconds: (performance.now() - started) / 1_000,
          }),
        );
      },
    );
    request.on('error', failed);
    request.end(payload);
  });
}

/** The 503 that the contract describes for this operation. */
function expect503({ method, template }: Call, got: Got): void {
  const label = `${method} ${template}`;
  expect(got.status, `${label} ${got.text}`).toBe(503);
  const described = contract.paths[template]![method.toLowerCase()]!.responses['503']!;
  const own = `#/paths/${template.replaceAll('/', '~1')}/${method.toLowerCase()}/responses/503`;
  const pointer = (described.$ref as string | undefined) ?? own;
  const validate = ajv.compile({
    $ref: `yaml${encodeURI(pointer)}/content/application~1json/schema`,
  });
  const { error } = JSON.parse(got.text) as { error: Json };
  expect(validate({ error }), ajv.errorsText(validate.errors)).toBe(true);
  const isPlaces = template === '/places/search';
  expect(error, label).toEqual({
    code: isPlaces ? 'place_search_unavailable' : 'service_unavailable',
    message: isPlaces ? 'Place search is unavailable.' : 'The service is unavailable.',
    fields: [],
    requestId: got.headers['x-request-id'],
  });
  expect(got.headers['content-type']).toMatch(/^application\/json/);
  expect(got.headers['cache-control']).toBe('no-store');
}

const site: Call = { method: 'GET', template: '/site' };
const state: Call = { method: 'GET', template: '/states/{state}', path: '/states/test-state' };
const filters: Call = { method: 'GET', template: '/filters' };
const networks: Call = { method: 'GET', template: '/networks' };
const about: Call = { method: 'GET', template: '/about-data' };
const station: Call = { method: 'GET', template: '/stations/{stationId}', path: '/stations/T1' };
const health: Call = { method: 'GET', template: '/health' };
const event: Call = { method: 'POST', template: '/events', body: { type: 'station_opened' } };
const places: Call = { method: 'POST', template: '/places/search', body: { text: 'tes' } };
const search = (origin: Parameters<typeof searchFrom>[0], radius: 5 | null = 5): Call => ({
  method: 'POST',
  template: '/searches',
  body: searchFrom(origin, radius),
});
const near = search({ kind: 'device', lat: 0, lon: 0 });
const inArea = search({ kind: 'area', state: 'test-state', area: 'test-city' }, null);
const fromPlace = (): Call => search({ kind: 'place', placeId });
const all = (): Call[] => [
  site,
  state,
  filters,
  networks,
  about,
  station,
  near,
  inArea,
  fromPlace(),
  places,
  event,
];

const connections = async () =>
  (
    await owner.query<{ pid: number; state: string }>(
      `SELECT pid, state FROM pg_stat_activity WHERE application_name = 't20qa' ORDER BY pid`,
    )
  ).rows;
const busy = async () => (await connections()).filter((held) => held.state !== 'idle').length;

/**
 * PostgreSQL sends the error a moment before it ends the query, so the answer can arrive first.
 * Returns how long the last connection stayed busy after the answers.
 */
async function freed(): Promise<number> {
  const started = performance.now();
  await expect.poll(busy, { timeout: 1_000, interval: 20 }).toBe(0);
  return Math.round(performance.now() - started);
}

/** Every query on these tables waits while work runs. */
async function locked<T>(tables: string, work: () => Promise<T>): Promise<T> {
  const other = await owner.connect();
  try {
    await other.query(`BEGIN; LOCK TABLE ${tables}`);
    return await work();
  } finally {
    await other.query('ROLLBACK');
    other.release();
  }
}

/** Puts a view in place of a table, so that reading it takes time and then gives the right rows. */
async function slowed<T>(table: string, from: string, work: () => Promise<T>): Promise<T> {
  await owner.query(
    `BEGIN; ALTER TABLE ${table} RENAME TO ${table}_real;
     CREATE VIEW ${table} AS SELECT t.* FROM ${table}_real t CROSS JOIN ${from};
     GRANT SELECT ON ${table} TO evmarg_api; COMMIT`,
  );
  try {
    return await work();
  } finally {
    await owner.query(
      `BEGIN; DROP VIEW ${table}; ALTER TABLE ${table}_real RENAME TO ${table}; COMMIT`,
    );
  }
}

async function start(): Promise<void> {
  port = await freePort();
  output = '';
  const url = new URL(testDatabaseUrl());
  url.searchParams.set('options', '-c role=evmarg_api');
  url.searchParams.set('application_name', 't20qa');
  const started = spawn(process.execPath, [serverFile], {
    env: { ...process.env, DATABASE_URL: url.href, API_PORT: String(port) },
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
}

beforeAll(async () => {
  api = await createApiRolePool(owner, testDatabaseUrl());
}, 60_000);
beforeEach(async () => {
  await resetReference(owner);
  // A place with stations around it.
  const { rows } = await owner.query<{ id: string }>(
    'SELECT id FROM place ORDER BY abs(lat) + abs(lon) LIMIT 1',
  );
  placeId = rows[0]!.id;
  await start();
}, 60_000);
afterEach(async () => {
  if (server?.exitCode === null) {
    const stopped = once(server, 'exit');
    server.kill('SIGKILL');
    await stopped;
  }
});
afterAll(async () => {
  await api.remove();
  await owner.end();
});

/** Fills the cache of states and opens connections, so that only the slow query is measured. */
async function warm(): Promise<void> {
  for (const call of all()) expect((await send(call)).status, call.template).toBeLessThan(300);
  await Promise.all(Array.from({ length: 10 }, () => send(filters)));
}

test('each query of each endpoint, when slow, gives the 503 after about 5 s', async () => {
  // Nothing is cached yet, so these first read the states.
  const reading: [string, Call[]][] = [
    ['state', [site, state, networks, near, inArea, fromPlace(), places]],
  ];
  const later: [string, Call[]][] = [
    ['app_setting', [site]],
    ['station_record', [state, filters, networks, station, near, inArea, fromPlace()]],
    ['source', [about]],
    ['import_run', [about]],
    ['place', [places, fromPlace()]],
    ['daily_total', [event]],
  ];
  const seen: string[] = [];
  const check = async ([table, calls]: [string, Call[]]) => {
    await locked(table, async () => {
      const answers = await Promise.all(calls.map(send));
      for (const [index, got] of answers.entries()) {
        const call = calls[index]!;
        seen.push(`${table} ${call.template} ${got.status} ${got.seconds.toFixed(1)}`);
        expect503(call, got);
        expect(got.seconds, `${table} ${call.template}`).toBeGreaterThan(4.5);
        expect(got.seconds, `${table} ${call.template}`).toBeLessThan(9);
      }
      await freed();
      expect((await send(health)).status).toBe(200);
    });
  };
  try {
    for (const one of reading) await check(one);
    await warm();
    for (const one of later) await check(one);
  } finally {
    console.log(seen.join('\n'));
  }
  for (const call of all()) expect((await send(call)).status, call.template).toBeLessThan(300);
}, 150_000);

test('a query that computes too long is stopped, and its connection is used again', async () => {
  await warm();
  const before = (await connections()).map(({ pid }) => pid);
  const endless = `(WITH RECURSIVE r AS (SELECT 1 AS n UNION ALL SELECT 1 FROM r)
                    SELECT count(*) FROM r) endless`;
  // Only the second query of /about-data reads this table.
  await slowed('import_run', endless, async () => {
    const got = await send(about);
    console.log(`endless query: ${got.status} after ${got.seconds.toFixed(1)} s`);
    expect503(about, got);
    expect(got.seconds).toBeGreaterThan(4.5);
    expect(got.seconds).toBeLessThan(9);
    console.log(`free again after ${await freed()} ms`);
    expect((await send(filters)).status).toBe(200);
  });
  const after = (await connections()).map(({ pid }) => pid);
  expect(after.filter((pid) => !before.includes(pid))).toEqual([]);
  expect((await send(about)).status).toBe(200);
}, 60_000);

test('80 slow requests at once: all get the 503 before 30 s, then all works again', async () => {
  await warm();
  await locked('station_record', async () => {
    const calls = Array.from({ length: 80 }, (_, index) => [near, filters, station][index % 3]!);
    const running = Promise.all(calls.map(send));
    await new Promise((done) => setTimeout(done, 1_000));
    const checked = await send(health);
    const answers = await running;
    const slowest = Math.max(...answers.map(({ seconds }) => seconds));
    console.log(
      `80 at once: slowest ${slowest.toFixed(1)} s; /health meanwhile ${checked.status} after ` +
        `${checked.seconds.toFixed(1)} s`,
    );
    for (const [index, got] of answers.entries()) expect503(calls[index]!, got);
    expect(slowest).toBeLessThan(20);
    await freed();
    expect((await send(health)).status).toBe(200);
  });
  const again = await Promise.all(Array.from({ length: 30 }, () => send(near)));
  expect(new Set(again.map(({ status }) => status))).toEqual(new Set([200]));
}, 90_000);

test('/health works while 9 connections are held by slow queries', async () => {
  await warm();
  await locked('station_record', async () => {
    const running = Promise.all(Array.from({ length: 9 }, () => send(filters)));
    await new Promise((done) => setTimeout(done, 1_000));
    const got = await send(health);
    expect(got.status).toBe(200);
    expect(got.seconds).toBeLessThan(2);
    await running;
  });
}, 60_000);

test('queries just below the limit add up, and stay below 30 s also when many wait', async () => {
  const sleep = 'pg_sleep(4)';
  // The states are read first, then the place, then the stations. That query reads network once.
  await slowed('state', sleep, () =>
    slowed('place', sleep, () =>
      slowed('network', sleep, async () => {
        const one = await send(fromPlace());
        console.log(`three queries of 4 s: ${one.status} after ${one.seconds.toFixed(1)} s`);
        expect(one.status).toBe(200);
        const many = await Promise.all(Array.from({ length: 40 }, () => send(fromPlace())));
        const slowest = Math.max(...many.map(({ seconds }) => seconds));
        console.log(
          `40 of them: slowest ${slowest.toFixed(1)} s, ` +
            `${many.filter(({ status }) => status === 200).length} answered 200`,
        );
        for (const got of many) if (got.status !== 200) expect503(fromPlace(), got);
        expect(one.seconds).toBeGreaterThan(12);
        expect(one.seconds).toBeLessThan(25);
        expect(slowest).toBeLessThan(25);
        await expect.poll(busy, { timeout: 7_000 }).toBe(0);
      }),
    ),
  );
}, 120_000);

test('a visitor who leaves does not keep the connection', async () => {
  await warm();
  await locked('station_record', async () => {
    const requests = Array.from({ length: 10 }, () => {
      const request = http.get({ host: '127.0.0.1', port, path: '/api/v1/filters', agent: false });
      request.on('error', () => undefined);
      return request;
    });
    await expect.poll(busy, { timeout: 3_000 }).toBe(10);
    for (const request of requests) request.destroy();
    await expect.poll(busy, { timeout: 8_000, interval: 200 }).toBe(0);
    expect((await send(health)).status).toBe(200);
  });
}, 60_000);

test('a search is answered when its total cannot be saved, and frees the connection', async () => {
  await warm();
  await locked('daily_total', async () => {
    const call = {
      ...near,
      body: searchFrom({ kind: 'device', lat: 0, lon: 0 }, 5, {}, 'new'),
    };
    const got = await send(call);
    expect(got.status).toBe(200);
    expect(got.seconds).toBeLessThan(3);
    // The answer comes first, and the query may not have begun yet. The line says that it has ended.
    await expect.poll(() => output, { timeout: 10_000 }).toContain('totals_not_saved');
    await freed();
  });
}, 60_000);
