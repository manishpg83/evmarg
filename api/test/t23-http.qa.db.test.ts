// QA tests of T23, over real HTTP: every invalid address counts, for the right driver; the API stops
// in time when totals cannot be saved; and the log says how many were lost, and nothing else.
// Set QA_SERVER to start another file than src/server.ts, for example the one of a release build.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import addFormats from 'ajv-formats';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { createPool } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { buildApp } from '../src/http/index.ts';
import { createApiRolePool, searchFrom } from '../src/http/testing.ts';

interface Got {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
}
interface Options {
  headers?: http.OutgoingHttpHeaders;
  body?: unknown;
  localAddress?: string;
  to?: number;
}

const ajv = addFormats.default(new Ajv2020({ strict: false }));
ajv.addSchema(
  parse(
    readFileSync(resolve(import.meta.dirname, '../../docs/architecture/api-contract.yaml'), 'utf8'),
  ) as object,
  'yaml',
);
const isError = ajv.compile({ $ref: 'yaml#/components/schemas/Error' });

const today = '2026-12-23';
const owner = createPool(testDatabaseUrl());
let api: Awaited<ReturnType<typeof createApiRolePool>>;
let app: ReturnType<typeof buildApp>;
let port = 0;
let clock = 0;
let lines: string[] = [];
let agent: http.Agent;

beforeAll(async () => {
  api = await createApiRolePool(owner, testDatabaseUrl());
});
afterAll(async () => {
  await api.remove();
  await owner.end();
});
beforeEach(async () => {
  await resetReference(owner, today);
  lines = [];
  clock = 1_000_000;
  agent = new http.Agent({ keepAlive: true, maxSockets: 10 });
  app = buildApp({
    pool: api.pool,
    today: () => today,
    now: () => clock,
    log: { write: (line) => void lines.push(line) },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  // The line that says where it listens.
  lines.length = 0;
});
afterEach(async () => {
  agent.destroy();
  await app.close();
});

function send(method: string, path: string, options: Options = {}): Promise<Got> {
  const { headers, body, localAddress, to = port } = options;
  const payload = body === undefined || typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((done, failed) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: to,
        method,
        path: `/api/v1${path}`,
        agent,
        localAddress,
        headers: {
          ...(payload !== undefined && {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload),
          }),
          ...headers,
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (part: string) => (text += part));
        response.on('end', () =>
          done({ status: response.statusCode ?? 0, headers: response.headers, text }),
        );
      },
    );
    request.on('error', failed);
    request.end(payload);
  });
}
const from = (address: string | string[]) => ({ headers: { 'x-forwarded-for': address } });

async function statuses(count: number, ask: (n: number) => Promise<Got>) {
  const sum: Record<number, number> = {};
  const got = await Promise.all(Array.from({ length: count }, (_, n) => ask(n)));
  for (const { status } of got) sum[status] = (sum[status] ?? 0) + 1;
  return sum;
}

function expectRefused(got: Got, seconds: string): void {
  expect(got.status, got.text).toBe(429);
  expect(got.headers['retry-after']).toBe(seconds);
  expect(got.headers['cache-control']).toBe('no-store');
  expect(got.headers['content-type']).toBe('application/json; charset=utf-8');
  if (got.text === '') return;
  const value = JSON.parse(got.text) as { error: { code: string; requestId: string } };
  expect(isError(value), ajv.errorsText(isError.errors)).toBe(true);
  expect(value.error.code).toBe('rate_limited');
  expect(value.error.requestId).toBe(got.headers['x-request-id']);
}

const near = searchFrom({ kind: 'device', lat: 0, lon: 0 }, 5, {}, 'new');

describe('every invalid GET address counts', () => {
  test.each([
    ['a wrong %', '/stations/%zz', 400],
    ['a % at the end', '/stations/T1%', 400],
    ['half a letter', '/stations/%E0%A4', 400],
    ['a byte that is no text', '/stations/%ff', 400],
    ['a zero byte', '/stations/%00', 400],
    ['a wrong % in a state', '/states/%zz', 400],
    ['a wrong % in no route', '/%zz', 400],
    ['100 letters', `/stations/${'A'.repeat(100)}`, 400],
    ['101 letters', `/stations/${'A'.repeat(101)}`, 400],
    ['101 letters in a state', `/states/${'a'.repeat(101)}`, 400],
    ['101 encoded letters', `/stations/${'%41'.repeat(101)}`, 400],
    ['8,000 letters', `/stations/${'A'.repeat(8_000)}`, 400],
    ['a letter that is not allowed', '/stations/T_1', 400],
    ['no station', '/stations/', 400],
    ['a wrong % in the query', '/site?x=%zz', 400],
    ['no route', '/none', 404],
    ['a method that is not allowed', '/searches', 405],
  ])('%s', async (_name, path, status) => {
    const one = from('203.0.113.1');
    expect(await statuses(299, () => send('GET', '/none', one))).toEqual({ 404: 299 });
    // Number 300 still passes, so it is counted once and not twice.
    expect((await send('GET', path, one)).status).toBe(status);
    expectRefused(await send('GET', path, one), '60');
    clock += 59_500;
    expectRefused(await send('GET', path, one), '1');
    expectRefused(await send('HEAD', path, one), '1');
    expectRefused(await send('GET', '/health', one), '1');
    clock += 500;
    expect((await send('GET', path, one)).status).toBe(status);
    // The address asked for is never logged.
    expect(lines).toEqual([]);
  });

  test('HEAD with a wrong % counts with GET', async () => {
    const one = from('203.0.113.1');
    const got = await statuses(301, () => send('HEAD', '/stations/%zz', one));
    expect(got).toEqual({ 400: 300, 429: 1 });
  });

  test('refusals of a wrong % are in the total request_refused', async () => {
    await statuses(305, () => send('GET', '/stations/%zz', from('203.0.113.1')));
    agent.destroy();
    await app.close();
    const { rows } = await owner.query('SELECT metric, bucket, count::int AS n FROM daily_total');
    expect(rows).toEqual([{ metric: 'request_refused', bucket: 'all', n: 5 }]);
  });

  test.each([
    ['a wrong % in the query', '/searches?x=%zz', near],
    ['the path written another way', '/sear%63hes', { wrong: 1 }],
    ['broken JSON', '/searches', '{"lat":'],
  ])('POST with %s counts as a search', async (_name, path, body) => {
    const got = await statuses(61, () => send('POST', path, { ...from('203.0.113.1'), body }));
    expect(got).toEqual({ 400: 60, 429: 1 });
  });
});

// The first is answered by Fastify itself and the second by the hook. Both must find the same driver.
describe.each([
  ['/stations/%zz', 400],
  ['/none', 404],
])('who is counted, %s', (path, status) => {
  const once301 = { [status]: 300, 429: 1 };

  test.each<[string, (n: number) => Options]>([
    ['earlier entries', (n) => from(`9.9.${n >> 8}.${n & 255}, 203.0.113.5`)],
    ['earlier headers', (n) => from([`9.9.${n >> 8}.${n & 255}`, '203.0.113.5'])],
    [
      'other headers',
      (n) => ({ headers: { ...from('203.0.113.5').headers, 'x-real-ip': `9.9.9.${n & 255}` } }),
    ],
    ['addresses of one IPv6 /64', (n) => from(`2001:db8:1:2:${n.toString(16)}::1`)],
    ['ways to write one /64', (n) => from(n % 2 ? '2001:DB8:0:2::1' : '2001:db8::2:0:0:0:9')],
    [
      'a header from another computer',
      (n) => ({ ...from(`9.9.${n >> 8}.${n & 255}`), localAddress: '127.0.0.2' }),
    ],
  ])('%s do not avoid the limit', async (_name, options) => {
    expect(await statuses(301, (n) => send('GET', path, options(n)))).toEqual(once301);
  });

  test('301 drivers do not share a limit, nor do two /64 networks', async () => {
    const v4 = await statuses(301, (n) => send('GET', path, from(`203.0.${n >> 8}.${n & 255}`)));
    expect(v4).toEqual({ [status]: 301 });
    const v6 = await statuses(301, (n) =>
      send('GET', path, from(`2001:db8:1:${n.toString(16)}::1`)),
    );
    expect(v6).toEqual({ [status]: 301 });
  });

  test('behind a proxy that sets the header as ops/nginx/proxy.conf does', async () => {
    const setting = readFileSync(
      resolve(import.meta.dirname, '../../ops/nginx/proxy.conf'),
      'utf8',
    );
    expect(setting).toMatch(/^proxy_set_header X-Forwarded-For \$remote_addr;$/m);
    const proxy = http.createServer((incoming, outgoing) => {
      const headers = { ...incoming.headers, 'x-forwarded-for': incoming.socket.remoteAddress };
      const { method, url } = incoming;
      const onward = http.request({ host: '127.0.0.1', port, method, path: url, headers, agent });
      onward.on('response', (answer) => {
        outgoing.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(outgoing);
      });
      incoming.pipe(onward);
    });
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const to = (proxy.address() as AddressInfo).port;
    try {
      const ask = (n: number, localAddress: string) =>
        send('GET', path, { ...from(`9.9.${n >> 8}.${n & 255}`), localAddress, to });
      expect(await statuses(301, (n) => ask(n, '127.0.0.3'))).toEqual(once301);
      expect((await ask(0, '127.0.0.4')).status).toBe(status);
    } finally {
      agent.destroy();
      proxy.close();
      proxy.closeAllConnections();
    }
  });
});

const private_ = /12\.3456|34\.5678|203\.0\.113|secretagent|navrangpura/i;
const secretSearch = () =>
  send('POST', '/searches', {
    headers: { 'x-forwarded-for': '203.0.113.9', 'user-agent': 'secretagent' },
    body: searchFrom({ kind: 'device', lat: 12.3456, lon: 34.5678 }, 5, {}, 'new'),
  });
const logged = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
const saved = async () =>
  (await owner.query<{ n: number }>('SELECT coalesce(sum(count), 0)::int AS n FROM daily_total'))
    .rows[0]!.n;

describe('totals that are not saved', () => {
  test('a refused save: saved and lost together are all, without private data (AC-37)', async () => {
    await secretSearch();
    await expect.poll(saved).toBeGreaterThan(0);
    const each = await saved();
    await owner.query('REVOKE INSERT ON daily_total FROM evmarg_api');
    try {
      expect(await statuses(25, secretSearch)).toEqual({ 200: 25 });
      agent.destroy();
      await app.close();
    } finally {
      await owner.query('GRANT INSERT ON daily_total TO evmarg_api');
    }
    expect(await saved()).toBe(each);
    const lost = logged();
    expect(lost.length).toBeGreaterThan(0);
    for (const line of lost) {
      expect(line).toMatchObject({ level: 50, msg: 'totals_not_saved', code: '42501' });
      expect(Object.keys(line).sort()).toEqual(
        ['code', 'hostname', 'level', 'lost', 'msg', 'pid', 'stack', 'time', 'type'].sort(),
      );
    }
    expect(lost.reduce((sum, line) => sum + (line.lost as number), 0)).toBe(25 * each);
    expect(lines.join('')).not.toMatch(private_);
  });

  test('no database at all: 429 still works, and each refusal that is not saved is logged', async () => {
    const nowhere = createServer().listen(0, '127.0.0.1');
    await once(nowhere, 'listening');
    const closedPort = (nowhere.address() as AddressInfo).port;
    nowhere.close();
    await once(nowhere, 'close');
    const pool = createPool(`postgres://nobody@127.0.0.1:${closedPort}/none_test`);
    const alone = buildApp({
      pool,
      today: () => today,
      now: () => clock,
      log: { write: (line) => void lines.push(line) },
    });
    try {
      await alone.listen({ host: '127.0.0.1', port: 0 });
      lines.length = 0;
      const to = (alone.server.address() as AddressInfo).port;
      const ask = () => send('GET', '/stations/%zz', { ...from('203.0.113.9'), to });
      expect(await statuses(312, ask)).toEqual({ 400: 300, 429: 12 });
    } finally {
      agent.destroy();
      await alone.close();
      await pool.end();
    }
    expect(logged().every(({ msg }) => msg === 'totals_not_saved')).toBe(true);
    expect(logged().reduce((sum, { lost }) => sum + (lost as number), 0)).toBe(12);
    expect(lines.join('')).not.toMatch(private_);
  });

  test('stop with a locked table: gives up after 4 s and logs the number once', async () => {
    await secretSearch();
    await expect.poll(saved).toBeGreaterThan(0);
    const each = await saved();
    const other = await owner.connect();
    let took: number;
    try {
      await other.query('BEGIN; LOCK TABLE daily_total');
      expect(await statuses(7, secretSearch)).toEqual({ 200: 7 });
      agent.destroy();
      const started = performance.now();
      await app.close();
      took = performance.now() - started;
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
    console.log(`app.close() took ${Math.round(took)} ms`);
    expect(took).toBeGreaterThan(3_900);
    expect(took).toBeLessThan(5_000);
    expect(logged()).toMatchObject([{ msg: 'totals_not_saved', type: 'stopping', lost: 7 * each }]);
    expect(lines.join('')).not.toMatch(private_);
  });

  test('stop while the lock ends in time: all is saved and nothing is logged', async () => {
    const other = await owner.connect();
    await other.query('BEGIN; LOCK TABLE daily_total');
    expect(await statuses(7, secretSearch)).toEqual({ 200: 7 });
    agent.destroy();
    const closed = app.close();
    await new Promise((done) => setTimeout(done, 1_500));
    await other.query('ROLLBACK');
    other.release();
    await closed;
    const { rows } = await owner.query(
      "SELECT sum(count)::int AS n FROM daily_total WHERE metric = 'search'",
    );
    expect(rows).toEqual([{ n: 7 }]);
    expect(lines).toEqual([]);
  });

  // Windows cannot send SIGTERM, so the process gives it to itself when it gets a message.
  test.each([true, false])('the started API ends after SIGTERM, locked: %s', async (locked) => {
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const to = (probe.address() as AddressInfo).port;
    probe.close();
    await once(probe, 'close');
    const onMessage = "process.once('message',()=>{process.disconnect();process.emit('SIGTERM')})";
    const server = spawn(
      process.execPath,
      [
        '--import',
        `data:text/javascript,${encodeURIComponent(onMessage)}`,
        process.env.QA_SERVER ?? resolve(import.meta.dirname, '../src/server.ts'),
      ],
      {
        env: { ...process.env, DATABASE_URL: testDatabaseUrl(), API_PORT: String(to) },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      },
    );
    let output = '';
    server.stdout!.on('data', (part: Buffer) => (output += part.toString()));
    server.stderr!.on('data', (part: Buffer) => (output += part.toString()));
    const other = await owner.connect();
    try {
      await expect.poll(() => output, { timeout: 20_000 }).toContain('Server listening');
      if (locked) await other.query('BEGIN; LOCK TABLE daily_total');
      const one = { ...from('203.0.113.9'), body: near, to };
      expect((await send('POST', '/searches', one)).status).toBe(200);
      agent.destroy();
      const exit = once(server, 'exit');
      const started = performance.now();
      server.send('stop');
      const [code] = (await exit) as [number | null];
      const took = performance.now() - started;
      console.log(`the process ended after ${Math.round(took)} ms, locked: ${locked}`);
      expect(code).toBe(0);
      expect(took).toBeLessThan(locked ? 6_000 : 2_500);
      if (locked) expect(output).toMatch(/"type":"stopping","lost":2,"msg":"totals_not_saved"/);
      else expect(output).not.toContain('totals_not_saved');
      expect(output).not.toMatch(private_);
    } finally {
      if (locked) await other.query('ROLLBACK');
      other.release();
      if (server.exitCode === null) server.kill('SIGKILL');
    }
    if (!locked) expect(await saved()).toBe(2);
  });
});
