// What the API does before or without the database: errors, limits, and what reaches the log.
import pg from 'pg';
import { afterEach, describe, expect, test } from 'vitest';
import { buildApp, type HttpOptions } from './index.ts';
import { base, documented, expectContract, searchFrom, type Answer } from './testing.ts';

type App = ReturnType<typeof buildApp>;
const open: App[] = [];
afterEach(async () => {
  for (const app of open.splice(0)) await app.close();
});

const databaseError = (code: string, message = 'secret'): Error =>
  Object.assign(new pg.DatabaseError(message, 1, 'error'), { code });

/** The API with a database that answers every query with this error, or with no rows. */
function start(error: Error | null = null, options: Partial<HttpOptions> = {}) {
  const queries: string[] = [];
  const lines: string[] = [];
  const query = async (text: string) => {
    queries.push(text);
    if (error) throw error;
    return { rows: [] };
  };
  const app = buildApp({
    pool: { query } as unknown as pg.Pool,
    log: { write: (line) => void lines.push(line) },
    ...options,
  });
  open.push(app);
  return { app, queries, lines };
}

const device = searchFrom({ kind: 'device', lat: 0, lon: 0 }, 10);
const good: Record<string, { url?: string; payload?: object }> = {
  '/searches': { payload: device },
  '/places/search': { payload: { text: 'tes' } },
  '/events': { payload: { type: 'station_opened' } },
  '/states/{state}': { url: '/states/test-state' },
  '/stations/{stationId}': { url: '/stations/T1' },
};
const operations = [...new Set(documented.map(({ method, path }) => `${method} ${path}`))].map(
  (name) => name.split(' ') as ['get' | 'post', string],
);
const posts = operations.filter(([method]) => method === 'post').map(([, path]) => path);
const errorOf = (answer: Answer) =>
  (JSON.parse(answer.body) as { error: { code: string; fields: { path: string }[] } }).error;

async function ask(app: App, method: 'get' | 'post', path: string, more: object = {}) {
  const { url = path, payload } = good[path] ?? {};
  const answer = await app.inject({
    method,
    url: base + url,
    ...(payload && { payload }),
    ...more,
  });
  expectContract(method, path, answer);
  return answer;
}

describe('addresses and methods', () => {
  test.each(['/', '/api/v1', '/api/v1/admin', '/api/v1/site/', '/api/v2/site', '/login'])(
    '%s is not found, whatever the method and body',
    async (url) => {
      const { app } = start();
      for (const method of ['GET', 'POST', 'DELETE', 'OPTIONS'] as const) {
        const answer = await app.inject({
          method,
          url,
          ...(method === 'POST' && { payload: 'x', headers: { 'content-type': 'text/plain' } }),
        });
        expect(answer.statusCode).toBe(404);
        expect(errorOf(answer).code).toBe('route_not_found');
      }
    },
  );

  test.each(operations)('another method than %s for %s is 405 with Allow', async (method, path) => {
    const { app, queries } = start();
    const url = base + (good[path]?.url ?? path);
    const others = [
      'PUT',
      'PATCH',
      'DELETE',
      'OPTIONS',
      method === 'get' ? 'POST' : 'GET',
    ] as const;
    for (const other of others) {
      const answer = await app.inject({
        method: other,
        url,
        ...(other === 'POST' && { payload: 'x', headers: { 'content-type': 'text/plain' } }),
      });
      expect(answer.statusCode).toBe(405);
      expect(answer.headers.allow).toBe(method === 'get' ? 'GET, HEAD' : 'POST');
      expect(answer.headers['cache-control']).toBe('no-store');
      expect(errorOf(answer).code).toBe('method_not_allowed');
    }
    expect(queries).toEqual([]);
  });

  test('HEAD is answered like GET, without a body', async () => {
    const { app } = start();
    const answer = await app.inject({ method: 'HEAD', url: `${base}/health` });
    expect([answer.statusCode, answer.body]).toEqual([200, '']);
  });
});

describe('thrown statuses', () => {
  test.each([
    [404, 404, 'route_not_found'],
    [405, 405, 'method_not_allowed'],
    [413, 413, 'body_too_large'],
    [415, 415, 'unsupported_media_type'],
    [429, 429, 'rate_limited'],
    [418, 400, 'invalid_request'],
    [200, 500, 'internal_error'],
    [302, 500, 'internal_error'],
    [503, 500, 'internal_error'],
  ])('%i is answered with %i', async (thrown, status, code) => {
    const { app } = start();
    app.get('/test', async () => {
      throw Object.assign(new Error('secret'), { statusCode: thrown });
    });
    const answer = await app.inject('/test');
    expect(answer.statusCode).toBe(status);
    expect(errorOf(answer).code).toBe(code);
    expect(answer.body).not.toContain('secret');
    if (status === 429) expect(answer.headers['retry-after']).toBe('60');
    if (status === 405) expect(answer.headers).toHaveProperty('allow');
  });
});

describe('bodies', () => {
  test.each(posts)('%s refuses 8 KB and one byte with 413, and reads 8 KB', async (path) => {
    const { app } = start();
    const headers = { 'content-type': 'application/json' };
    const over = await ask(app, 'post', path, { headers, payload: ' '.repeat(8 * 1024 + 1) });
    expect(errorOf(over).code).toBe('body_too_large');
    const most = await ask(app, 'post', path, {
      headers,
      payload: `{${' '.repeat(8 * 1024 - 2)}}`,
    });
    expect(most.statusCode).toBe(400);
  });

  test.each(posts)('%s refuses everything but JSON with 415', async (path) => {
    const { app } = start();
    const types = [
      'text/plain',
      'text/csv',
      'application/x-www-form-urlencoded',
      'multipart/form-data',
    ];
    for (const type of types) {
      const headers = { 'content-type': type };
      const answer = await ask(app, 'post', path, { headers, payload: '{}' });
      expect(errorOf(answer).code).toBe('unsupported_media_type');
    }
    const none = await app.inject({ method: 'POST', url: base + path });
    expectContract('post', path, none);
    expect(none.statusCode).toBe(415);
  });

  test.each(posts)('%s refuses what is not readable JSON with 400 and no fields', async (path) => {
    const { app } = start();
    for (const payload of ['', '{', '{"__proto__": {"type": "station_opened"}}', 'Navrangpura']) {
      const headers = { 'content-type': 'application/json; charset=utf-8' };
      const answer = await ask(app, 'post', path, { headers, payload });
      expect([answer.statusCode, errorOf(answer).fields]).toEqual([400, []]);
    }
  });

  const place = { kind: 'place', placeId: 'test-town' };
  const area = { kind: 'area', state: 'test-state', area: 'rest' };
  const withFilter = (filter: object) => ({ ...device, filters: { ...device.filters, ...filter } });
  test.each<[string, string, unknown, string[]]>([
    ['nothing', '/searches', {}, ['filters', 'intent', 'origin', 'radiusKm']],
    ['null', '/searches', null, ['body']],
    ['a list', '/searches', [], ['body']],
    ['an unknown intent', '/searches', { ...device, intent: 'again' }, ['intent']],
    ['another field', '/searches', { ...device, Navrangpura: 1 }, ['body']],
    ['a radius of 7', '/searches', { ...device, radiusKm: 7 }, ['radiusKm']],
    ['a radius as text', '/searches', { ...device, radiusKm: '10' }, ['radiusKm']],
    ['no radius for a point', '/searches', { ...device, radiusKm: null }, ['radiusKm']],
    [
      'no radius for a place',
      '/searches',
      { ...device, origin: place, radiusKm: null },
      ['radiusKm'],
    ],
    ['a radius for an area', '/searches', { ...device, origin: area }, ['radiusKm']],
    ['no kind', '/searches', { ...device, origin: { lat: 1, lon: 1 } }, ['origin.kind']],
    [
      'a kind of Object',
      '/searches',
      { ...device, origin: { kind: 'constructor' } },
      ['origin.kind'],
    ],
    ['an origin of text', '/searches', { ...device, origin: 'Navrangpura' }, ['origin']],
    [
      'a position outside the world',
      '/searches',
      { ...device, origin: { kind: 'device', lat: 90.1, lon: -180.1 } },
      ['origin.lat', 'origin.lon'],
    ],
    [
      'a position as text',
      '/searches',
      { ...device, origin: { kind: 'device', lat: '23.0371', lon: 72 } },
      ['origin.lat'],
    ],
    [
      'a field of another kind of origin',
      '/searches',
      { ...device, origin: { ...place, lat: 23.0371 } },
      ['origin'],
    ],
    [
      'a wrong place, state and area',
      '/searches',
      { ...device, origin: { kind: 'area', state: 'Test State' }, radiusKm: null },
      ['origin.area', 'origin.state'],
    ],
    ['a power of 11', '/searches', withFilter({ minPowerKw: 11 }), ['filters.minPowerKw']],
    [
      'wrong filters',
      '/searches',
      withFilter({ connectorTypes: ['ccs2'], networks: ['n1', 'n1'], hideOutOfService: 1 }),
      ['filters.connectorTypes.0', 'filters.hideOutOfService', 'filters.networks'],
    ],
    [
      'too many types',
      '/searches',
      withFilter({ connectorTypes: Array.from({ length: 31 }, (_, i) => `T${i + 10}`) }),
      ['filters.connectorTypes'],
    ],
    ['another filter', '/searches', withFilter({ sort: 'price' }), ['filters']],
    ['no text', '/places/search', {}, ['text']],
    ['a number', '/places/search', { text: 12345 }, ['text']],
    ['2 letters after trimming', '/places/search', { text: ' \t na  ' }, ['text']],
    ['81 letters', '/places/search', { text: 'n'.repeat(81) }, ['text']],
    ['another field', '/places/search', { text: 'nav', lat: 23.0371 }, ['body']],
    ['null', '/places/search', null, ['body']],
    ['an unknown event', '/events', { type: 'search' }, ['type']],
    ['a station', '/events', { type: 'station_opened', station: 'T1' }, ['body']],
  ])('%s sent to %s is refused with the fields named', async (_name, path, payload, fields) => {
    const { app, queries } = start();
    const headers = { 'content-type': 'application/json' };
    const answer = await ask(app, 'post', path, { headers, payload: JSON.stringify(payload) });
    expect(answer.statusCode).toBe(400);
    const { code, fields: named } = errorOf(answer);
    expect(code).toBe('invalid_request');
    expect(named.map((field) => field.path).sort()).toEqual(fields);
    // AC-37: nothing that was sent comes back.
    expect(answer.body).not.toMatch(/navrangpura|23\.0371|Test State/i);
    expect(queries).toEqual([]);
  });

  test('80 letters with spaces around them are accepted', async () => {
    const { app } = start();
    const answer = await ask(app, 'post', '/places/search', {
      payload: { text: `  ${'n'.repeat(80)}  ` },
    });
    expect(answer.json()).toEqual({ places: [] });
  });

  test('a body full of wrong values does not get a much larger answer', async () => {
    const { app } = start();
    const wrong = withFilter({ networks: Array<number>(3_900).fill(1) });
    const answer = await ask(app, 'post', '/searches', { payload: wrong });
    expect(answer.statusCode).toBe(400);
    expect(errorOf(answer).fields.length).toBeLessThanOrEqual(200);
  });
});

describe('parts of the address', () => {
  test.each([
    ['/states/{state}', '/states/Test-State', 'state'],
    ['/states/{state}', '/states/a%2Fb', 'state'],
    ['/states/{state}', `/states/${'a'.repeat(61)}`, 'state'],
    ['/stations/{stationId}', '/stations/T_1', 'stationId'],
    ['/stations/{stationId}', `/stations/${'1'.repeat(21)}`, 'stationId'],
    ['/stations/{stationId}', '/stations/23.0371', 'stationId'],
  ])('%s refuses %s', async (path, url, name) => {
    const { app, queries } = start();
    const answer = await app.inject(base + url);
    expectContract('get', path, answer);
    expect(answer.statusCode).toBe(400);
    expect(errorOf(answer).fields.map((field) => field.path)).toEqual([name]);
    expect(answer.body).not.toMatch(/a\/b|T_1|23\.0371/);
    expect(queries).toEqual([]);
  });

  const withoutHealth = operations.filter(([, path]) => path !== '/health');
  test.each(withoutHealth)(
    '%s %s refuses a query, and does not repeat it',
    async (method, path) => {
      const { app, queries } = start();
      const url = `${base}${good[path]?.url ?? path}?Navrangpura=23.0371`;
      const answer = await ask(app, method, path, { url });
      expect(answer.statusCode).toBe(400);
      expect(answer.body).not.toMatch(/navrangpura|23\.0371/i);
      expect(queries).toEqual([]);
    },
  );

  test('/health has no 400 in the contract, so it ignores a query', async () => {
    const { app } = start();
    expect((await app.inject(`${base}/health?now=1`)).json()).toEqual({ status: 'ok' });
  });
});

describe('faults', () => {
  test.each(operations)('%s %s is 503 when the database is gone', async (method, path) => {
    const errors = [
      Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
      new Error('Connection terminated unexpectedly'),
      databaseError('57014'),
      databaseError('57P03'),
      databaseError('53300'),
    ];
    for (const error of errors) {
      const { app, lines } = start(error);
      const answer = await ask(app, method, path);
      expect(answer.statusCode).toBe(503);
      const code = path === '/places/search' ? 'place_search_unavailable' : 'service_unavailable';
      expect(errorOf(answer).code).toBe(code);
      expect(lines.join('')).toContain(errorOf(answer).code.replace('place_search', 'service'));
    }
  });

  const withoutHealth = operations.filter(([, path]) => path !== '/health');
  test.each(withoutHealth)('%s %s is 500 for a fault of ours', async (method, path) => {
    const { app, lines } = start(databaseError('42501', 'permission denied for table secret'));
    const answer = await ask(app, method, path);
    expect(answer.statusCode).toBe(500);
    expect(errorOf(answer).code).toBe('internal_error');
    // The log says where, with the request ID, but holds no message: it could repeat a value.
    const line = lines.map((text) => JSON.parse(text)).find(({ msg }) => msg === 'internal_error');
    expect(line).toMatchObject({ reqId: answer.headers['x-request-id'], code: '42501' });
    expect(line.stack).toMatch(/^at /);
    expect(answer.body + lines.join('')).not.toContain('secret');
  });
});

describe('rate limits', () => {
  const limits: Record<string, number> = { '/searches': 60, '/places/search': 120, '/events': 120 };
  const from = (address: string) => ({ headers: { 'x-forwarded-for': address } });

  test.each(operations)(
    '%s %s refuses the request after the last one allowed',
    async (method, path) => {
      let now = 0;
      const { app, queries } = start(null, { now: () => now, today: () => '2026-12-23' });
      // Invalid requests count too.
      for (let i = 0; i < (limits[path] ?? 300); i += 1) {
        const url = `${base}${good[path]?.url ?? path}?x=1`;
        const { statusCode } = await app.inject({ method, url, payload: good[path]?.payload });
        expect(statusCode).toBe(path === '/health' ? 200 : 400);
      }
      const before = queries.length;
      now = 1_000;
      const refused = await ask(app, method, path);
      expect(refused.statusCode).toBe(429);
      expect(refused.headers['retry-after']).toBe('60');
      // Only the total of refused requests is saved.
      expect(queries.slice(before).join()).toMatch(/^INSERT INTO daily_total [^;]*$/);
      now = 60_999;
      expect((await ask(app, method, path)).headers['retry-after']).toBe('1');
      now = 61_000;
      expect((await ask(app, method, path)).statusCode).not.toBe(429);
    },
  );

  const long = 'A'.repeat(101);
  test.each(['/stations/%zz', '/states/%zz', '/%zz', `/stations/${long}`, `/states/${long}`])(
    'the invalid address %s counts for the driver who sent it',
    async (path) => {
      const { app, queries, lines } = start(null, { now: () => 0 });
      const ask = (address: string) => app.inject({ url: base + path, ...from(address) });
      for (let i = 0; i < 300; i += 1) {
        const answer = await ask('203.0.113.7');
        expect(answer.statusCode).toBe(400);
        if (i === 0) expectContract('get', '/stations/{stationId}', answer);
      }
      expect(queries).toEqual([]);
      const refused = await ask('198.51.100.1, 203.0.113.7');
      expect(refused.statusCode).toBe(429);
      expectContract('get', '/stations/{stationId}', refused);
      expect(refused.headers['retry-after']).toBe('60');
      expect(queries.join()).toMatch(/^INSERT INTO daily_total [^;]*$/);
      // The same limit as every other GET, and only for this driver.
      expect((await app.inject({ url: `${base}/health`, ...from('203.0.113.7') })).statusCode).toBe(
        429,
      );
      expect((await ask('203.0.113.8')).statusCode).toBe(400);
      expect(lines.join('')).not.toMatch(/zz|AAA|203\.0\.113/);
    },
  );

  test('the four limits are apart, and all GET share one', async () => {
    const { app } = start(null, { now: () => 0 });
    for (let i = 0; i < 61; i += 1) await app.inject({ method: 'POST', url: `${base}/searches` });
    expect((await ask(app, 'post', '/searches')).statusCode).toBe(429);
    expect((await ask(app, 'post', '/places/search')).statusCode).toBe(200);
    expect((await ask(app, 'post', '/events')).statusCode).toBe(204);
    const gets = ['/health', '/site', '/none', '/stations/T1'];
    for (let i = 0; i < 300; i += 1) await app.inject(base + gets[i % 4]!);
    expect((await ask(app, 'get', '/about-data')).statusCode).toBe(429);
    expect((await ask(app, 'post', '/events')).statusCode).toBe(204);
  });

  test('behind nginx each driver has a limit, and nobody can choose another address', async () => {
    const { app } = start(null, { now: () => 0 });
    const search = (headers: object) => ask(app, 'post', '/searches', headers);
    for (let i = 0; i < 60; i += 1) await search(from('203.0.113.7'));
    expect((await search(from('203.0.113.7'))).statusCode).toBe(429);
    expect((await search(from('203.0.113.8'))).statusCode).not.toBe(429);
    // Only the last address was written by nginx. The ones before it come from the visitor.
    expect((await search(from('198.51.100.1, 203.0.113.7'))).statusCode).toBe(429);
    expect((await search(from('198.51.100.1, 127.0.0.1, 203.0.113.7'))).statusCode).toBe(429);
    // Someone who is not on this server is counted by the connection, not by the header.
    const direct = { ...from('203.0.113.7'), remoteAddress: '198.51.100.9' };
    expect((await search(direct)).statusCode).not.toBe(429);
  });

  test('all addresses of one IPv6 network share a limit', async () => {
    const { app } = start(null, { now: () => 0 });
    for (let i = 0; i < 60; i += 1) {
      await ask(app, 'post', '/searches', from(`2001:db8:1:2::${i.toString(16)}`));
    }
    const same = await ask(app, 'post', '/searches', from('2001:db8:1:2:9::'));
    const other = await ask(app, 'post', '/searches', from('2001:db8:1:3::1'));
    expect([same.statusCode, other.statusCode === 429]).toEqual([429, false]);
  });
});

test('no log line holds an address, a position, a place or a body (AC-37)', async () => {
  const typed = 'Navrangpura';
  const message = `invalid input: "${typed}" at 23.0371\n    at ${typed} (23.0371)`;
  const { app, lines } = start(databaseError('22P02', message));
  const headers = { 'x-forwarded-for': '203.0.113.7' };
  const near = searchFrom({ kind: 'device', lat: 23.0371, lon: 72.5612 }, 10);
  await app.inject({ method: 'POST', url: `${base}/searches`, headers, payload: near });
  await app.inject({
    method: 'POST',
    url: `${base}/places/search`,
    headers,
    payload: { text: typed },
  });
  await app.inject({ method: 'POST', url: `${base}/searches`, headers, payload: `{"${typed}` });
  await app.inject({ url: `${base}/stations/${typed}?lat=23.0371`, headers });
  await app.inject({ url: `/${typed}`, headers });
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.join('')).not.toMatch(
    /navrangpura|23\.0371|72\.5612|203\.0\.113|stations|127\.0\.0/i,
  );
});
