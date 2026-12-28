// QA tests of T32: the started API and the maintainer's programs with a database that goes silent.
// Its connections stay open and nothing arrives any more, which PostgreSQL's own limit cannot end.
// Set QA_SERVER to start another file, for example the built one or an older one. The other programs
// are then taken from its folder too.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { userInfo } from 'node:os';
import { dirname, extname, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { dateInIndia } from '../src/domain/dates.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { base, expectContract, searchFrom, type Answer } from '../src/http/testing.ts';
import { csvFile, row } from '../src/import/testing.ts';

const serverFile = process.env.QA_SERVER ?? resolve(import.meta.dirname, '../src/server.ts');
const owner = createPool(testDatabaseUrl());

/** A connection through the proxy. While it is silent, what arrives is kept and not passed on. */
interface Link {
  near: Socket;
  far: Socket;
  silent: boolean;
  late: (() => void)[];
}
let links = new Set<Link>();
/** Every connection, also new ones, is silent. */
let allSilent = false;
/** A connection goes silent when it is sent a query with this text. */
let silentFrom: string | undefined;
let proxy: Server;
let url = '';
let server: ChildProcess | undefined;
let port = 0;
let output = '';
let placeId = '';

function speakAgain(): void {
  allSilent = false;
  silentFrom = undefined;
  for (const link of links) {
    link.silent = false;
    for (const deliver of link.late.splice(0)) deliver();
  }
}

async function listen(created: Server): Promise<number> {
  created.listen(0, '127.0.0.1');
  await once(created, 'listening');
  return (created.address() as AddressInfo).port;
}

beforeEach(async () => {
  await resetReference(owner);
  const { rows } = await owner.query<{ id: string }>(
    'SELECT id FROM place ORDER BY abs(lat) + abs(lon) LIMIT 1',
  );
  placeId = rows[0]!.id;
  links = new Set();
  allSilent = false;
  silentFrom = undefined;
  output = '';
  const real = new URL(testDatabaseUrl());
  proxy = createServer((near) => {
    const far = connect(Number(real.port), real.hostname);
    const link: Link = { near, far, silent: allSilent, late: [] };
    links.add(link);
    const pass = (from: Socket, to: Socket) => {
      from.on('data', (part) => {
        if (from === near && silentFrom && part.includes(silentFrom)) link.silent = true;
        if (link.silent || allSilent) link.late.push(() => void to.write(part));
        else to.write(part);
      });
      from.on('error', () => undefined);
      from.on('close', () => {
        links.delete(link);
        to.destroy();
      });
    };
    pass(near, far);
    pass(far, near);
  });
  const through = new URL(real);
  through.hostname = '127.0.0.1';
  through.port = String(await listen(proxy));
  url = through.href;
  const probe = createServer();
  port = await listen(probe);
  probe.close();
  await once(probe, 'close');
  server = spawn(process.execPath, [serverFile], {
    env: { ...process.env, DATABASE_URL: url, API_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [server.stdout!, server.stderr!]) {
    stream.on('data', (part: Buffer) => (output += part.toString()));
  }
  await expect.poll(() => output, { timeout: 60_000 }).toContain('Server listening');
}, 90_000);

afterEach(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    const ended = once(server, 'exit');
    server.kill('SIGKILL');
    await ended;
  }
  for (const { near } of links) near.destroy();
  proxy.close();
}, 30_000);
afterAll(() => owner.end());

interface Call {
  method: 'GET' | 'POST';
  /** As the contract writes it. */
  path: string;
  address?: string;
  body?: object;
}
type Got = Answer & { seconds: number };

/** Each call is another visitor, so that the rate limits stay out of the way. */
let visitors = 0;
function send({ method, path, address = path, body }: Call): Promise<Got> {
  visitors += 1;
  const started = performance.now();
  return new Promise((done, failed) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: base + address,
        agent: false,
        // nginx waits no longer than this.
        timeout: 30_000,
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
          done({
            statusCode: response.statusCode ?? 0,
            headers: response.headers,
            body: text,
            seconds: (performance.now() - started) / 1_000,
          }),
        );
      },
    );
    request.on('timeout', () => request.destroy(new Error(`${path}: no answer in 30 s`)));
    request.on('error', failed);
    request.end(body && JSON.stringify(body));
  });
}

const site: Call = { method: 'GET', path: '/site' };
const state: Call = { method: 'GET', path: '/states/{state}', address: '/states/test-state' };
const filters: Call = { method: 'GET', path: '/filters' };
const networks: Call = { method: 'GET', path: '/networks' };
const about: Call = { method: 'GET', path: '/about-data' };
const station: Call = { method: 'GET', path: '/stations/{stationId}', address: '/stations/T1' };
const health: Call = { method: 'GET', path: '/health' };
const event: Call = { method: 'POST', path: '/events', body: { type: 'station_opened' } };
const places: Call = { method: 'POST', path: '/places/search', body: { text: 'tes' } };
const search = (intent: 'new' | 'refine' = 'refine'): Call => ({
  method: 'POST',
  path: '/searches',
  body: searchFrom({ kind: 'device', lat: 0, lon: 0 }, 5, {}, intent),
});
const fromPlace = (): Call => ({
  method: 'POST',
  path: '/searches',
  body: searchFrom({ kind: 'place', placeId }, 5),
});
const all = (): Call[] => [
  site,
  state,
  filters,
  networks,
  about,
  station,
  search(),
  fromPlace(),
  places,
  event,
  health,
];

function expect503({ method, path }: Call, got: Got): void {
  expect(got.statusCode, `${method} ${path} ${got.body}`).toBe(503);
  expectContract(method, path, got);
  const { error } = JSON.parse(got.body) as { error: { code: string } };
  const isPlaces = path === '/places/search';
  expect(error.code, path).toBe(isPlaces ? 'place_search_unavailable' : 'service_unavailable');
}

async function expectAllWork(): Promise<void> {
  for (const call of all()) {
    const got = await send(call);
    expect(got.statusCode, `${call.path} ${got.body}`).toBeLessThan(300);
    expectContract(call.method, call.path, got);
  }
}

/** Loads the states, and opens all 10 connections. */
async function warm(): Promise<void> {
  await expectAllWork();
  const other = await owner.connect();
  try {
    await other.query('BEGIN; LOCK TABLE station_record');
    const answers = Array.from({ length: 10 }, () => send(filters));
    await expect.poll(() => links.size, { timeout: 4_000, interval: 20 }).toBe(10);
    await other.query('ROLLBACK');
    await Promise.all(answers);
  } finally {
    other.release();
  }
}

test('each query of each endpoint, when the database goes silent in it, gives the 503', async () => {
  await warm();
  // A text that only this query has, so that those before it are answered.
  const queries: [string, Call][] = [
    ['app_setting', site],
    ['station_record', state],
    ['station_record', filters],
    ['station_record', networks],
    ['FROM source', about],
    ['import_run', about],
    ['station_record', station],
    ['station_record', search()],
    ['FROM place WHERE id', fromPlace()],
    ['station_record', fromPlace()],
    ['CASE', places],
    ['word_similarity', places],
    ['daily_total', event],
    ['SELECT 1', health],
  ];
  const seen: string[] = [];
  for (const [text, call] of queries) {
    silentFrom = text;
    const got = await send(call);
    seen.push(`${call.path} ${text}: ${got.statusCode} ${got.seconds.toFixed(1)}`);
    expect503(call, got);
    // The API closed that connection, while the database is still silent.
    const silent = () => [...links].filter((link) => link.silent).length;
    await expect.poll(silent, { timeout: 2_000, message: seen.at(-1) }).toBe(0);
    // PostgreSQL's own limit is 5 s and goes first when it can.
    expect(got.seconds, seen.at(-1)).toBeGreaterThan(5.5);
    expect(got.seconds, seen.at(-1)).toBeLessThan(10);
    silentFrom = undefined;
  }
  console.log(seen.join('\n'));
  await expectAllWork();
}, 180_000);

test('the first read of the states, shared by many requests, gives them all the 503', async () => {
  silentFrom = 'coalesce((';
  const calls = [site, state, networks, search(), fromPlace(), places];
  const answers = await Promise.all(calls.map(send));
  for (const [index, got] of answers.entries()) expect503(calls[index]!, got);
  speakAgain();
  await expectAllWork();
}, 60_000);

test('visitors who keep coming to a silent database all get a 503 in time, then it works', async () => {
  await warm();
  allSilent = true;
  const before = [...links];
  const answers: Promise<[Call, Got]>[] = [];
  const calls = all();
  for (let index = 0; index < 100; index += 1) {
    const call = calls[index % calls.length]!;
    answers.push(send(call).then((got) => [call, got]));
    await wait(200);
  }
  const got = await Promise.all(answers);
  const slowest = Math.max(...got.map(([, { seconds }]) => seconds));
  console.log(`100 visitors in 20 s: slowest ${slowest.toFixed(1)} s`);
  for (const [call, one] of got) expect503(call, one);
  expect(slowest).toBeLessThan(15);
  expect(before.filter((link) => links.has(link))).toEqual([]);
  speakAgain();
  // No restart, and no wait: the first request after it works.
  await expectAllWork();
  expect(output).not.toContain('Unhandled');
}, 120_000);

test('an answer that comes too late never reaches another request', async () => {
  await warm();
  silentFrom = 'station_record';
  for (const got of await Promise.all([filters, networks, station].map(send))) {
    expect(got.statusCode).toBe(503);
  }
  speakAgain();
  await expectAllWork();
}, 60_000);

test('a silence of 4 s is not an error: the request gets its answer', async () => {
  await warm();
  allSilent = true;
  const running = Promise.all([filters, search(), about].map(send));
  await wait(4_000);
  speakAgain();
  for (const got of await running) expect(got.statusCode, got.body).toBe(200);
}, 60_000);

test('totals that a silent database does not save are reported, and later ones are saved', async () => {
  await warm();
  const saved = async () =>
    (
      await owner.query<{ n: number }>(
        "SELECT coalesce(sum(count), 0)::int AS n FROM daily_total WHERE metric = 'search'",
      )
    ).rows[0]!.n;
  const lines = () =>
    output
      .split('\n')
      .filter((line) => line.includes('totals_not_saved'))
      .map((line) => JSON.parse(line) as { lost: number });
  const before = await saved();
  silentFrom = 'daily_total';
  const got = await send(search('new'));
  expect(got.statusCode).toBe(200);
  expect(got.seconds).toBeLessThan(3);
  await expect.poll(lines, { timeout: 12_000 }).toHaveLength(1);
  expect(lines()[0]!.lost).toBeGreaterThan(0);
  silentFrom = undefined;
  expect((await send(search('new'))).statusCode).toBe(200);
  await expect.poll(saved, { timeout: 5_000 }).toBeGreaterThan(before);
  expect(lines()).toHaveLength(1);
}, 60_000);

/** Runs another program. It is silent from the first query with this text on, for 12 s. */
async function program(name: string, args: string[], input?: Buffer, silentAt?: string) {
  const started = spawn(
    process.execPath,
    [resolve(dirname(serverFile), name + extname(serverFile)), ...args],
    { env: { ...process.env, DATABASE_URL: url }, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let printed = '';
  for (const stream of [started.stdout, started.stderr]) {
    stream.on('data', (part: Buffer) => (printed += part.toString()));
  }
  const ended = once(started, 'close');
  started.stdin.end(input);
  if (silentAt) {
    silentFrom = silentAt;
    const isSilent = () => [...links].some((link) => link.silent);
    await expect.poll(isSilent, { timeout: 30_000 }).toBe(true);
    await wait(12_000);
    expect(started.exitCode, printed).toBeNull();
    speakAgain();
  }
  const [code] = (await ended) as [number | null];
  return { code, printed };
}

test('a migration, an import and a maintainer command outlast a silence of 12 s', async () => {
  await owner.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [userInfo().username]);
  const up = await program('migrate', ['up'], undefined, 'schema_migration');
  expect(up).toMatchObject({ code: 0, printed: expect.stringContaining('up to date') as string });

  const added = ['network', 'add', 'QA Silent', '--reason', 'QA'];
  expect(await program('evmarg', added, undefined, 'INSERT INTO network')).toMatchObject({
    code: 0,
    printed: expect.stringContaining('Added QA Silent') as string,
  });

  const now = dateInIndia();
  const bytes = csvFile([row({ checked_on: now, reviewed_on: now })]);
  const trial = await program('evmarg', ['import', 'check', '--source', 'own'], bytes, 'station');
  const plan = /Plan code: (\S+)/.exec(trial.printed)?.[1];
  expect(plan, trial.printed).toBeDefined();
  const apply = ['import', 'apply', '--source', 'own', '--reason', 'QA', '--plan', plan!];
  const applied = await program('evmarg', apply, bytes, 'INSERT INTO connector');
  expect(applied).toMatchObject({
    code: 0,
    printed: expect.stringContaining('IMPORT APPLIED') as string,
  });
  const { rowCount } = await owner.query("SELECT 1 FROM station WHERE public_id = 'D1'");
  expect(rowCount).toBe(1);
}, 180_000);
