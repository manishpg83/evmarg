// QA tests of T10, over real HTTP. The expected values come from section 11 of the requirements, and
// every answer is checked against api-contract.yaml itself, not against the generated copy.
// Set QA_API_PORT to choose the port. Without it the system chooses a free one.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import addFormats from 'ajv-formats';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { createPool } from '../src/db/pool.ts';
import { addReference, resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { buildApp, type HttpOptions } from '../src/http/index.ts';
import { createApiRolePool } from '../src/http/testing.ts';

type Json = Record<string, unknown>;
interface Got {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
}
interface Found {
  coverage: { case: string; state: { slug: string } | null; area: { slug: string } | null };
  centre: { lat: number; lon: number; label: string } | null;
  total: number;
  networkCount: number;
  omitted: { lightVehicleOnly: number; outOfService: number; unknownPower: number };
  stations: (Json & { id: string; distanceKm: number })[];
}
interface Problem {
  error: { code: string; message: string; fields: { path: string; problem: string }[] };
}

const contract = parse(
  readFileSync(resolve(import.meta.dirname, '../../docs/architecture/api-contract.yaml'), 'utf8'),
) as { paths: Record<string, Record<string, { responses: Record<string, Json> }>> };
const ajv = addFormats.default(new Ajv2020({ strict: false, allErrors: true }));
ajv.addSchema(contract, 'yaml');

const today = '2026-12-23';
const owner = createPool(testDatabaseUrl());
let api: Awaited<ReturnType<typeof createApiRolePool>>;
let app: ReturnType<typeof buildApp>;
let port = 0;
let lines: string[] = [];
let clients = 0;

async function start(options: Partial<HttpOptions> = {}): Promise<void> {
  app = buildApp({
    pool: api.pool,
    today: () => today,
    log: { write: (line) => void lines.push(line) },
    ...options,
  });
  await app.listen({ host: '127.0.0.1', port: Number(process.env.QA_API_PORT ?? 0) });
  port = (app.server.address() as AddressInfo).port;
}
/** The API holds states and areas for a minute. A new one stands in for waiting. */
async function restart(options: Partial<HttpOptions> = {}): Promise<void> {
  await app.close();
  await start(options);
}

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
  await start();
});
afterEach(() => app.close());

/** Each call is another visitor, unless the headers say who it is. */
function send(
  method: string,
  path: string,
  body?: unknown,
  headers: http.OutgoingHttpHeaders = {},
  localAddress?: string,
): Promise<Got> {
  clients += 1;
  const visitor = `198.51.${(clients >> 8) & 255}.${clients & 255}`;
  const payload = body === undefined || typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((done, failed) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: `/api/v1${path}`,
        agent: false,
        localAddress,
        headers: {
          'x-forwarded-for': visitor,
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

/** The answer must be one that the contract describes for this operation. */
function checked<T>(method: string, template: string, status: number, got: Got): T {
  expect(got.status, got.text).toBe(status);
  const described = contract.paths[template]![method.toLowerCase()]!.responses[String(status)];
  expect(described, `${method} ${template} ${status} is not in the contract`).toBeDefined();
  expect(got.headers['x-request-id']).toBeTruthy();
  if (status === 204) {
    expect(got.text).toBe('');
    return undefined as T;
  }
  expect(got.headers['content-type']).toMatch(/^application\/json/);
  const own = `#/paths/${template.replaceAll('/', '~1')}/${method.toLowerCase()}/responses/${status}`;
  const pointer = (described!.$ref as string | undefined) ?? own;
  const validate = ajv.compile({
    $ref: `yaml${encodeURI(pointer)}/content/application~1json/schema`,
  });
  const value = JSON.parse(got.text) as T;
  expect(validate(value), ajv.errorsText(validate.errors)).toBe(true);
  return value;
}
const get = async <T>(template: string, path = template, status = 200): Promise<T> =>
  checked<T>('GET', template, status, await send('GET', path));
const post = async <T>(path: string, body: unknown, status = 200): Promise<T> =>
  checked<T>('POST', path, status, await send('POST', path, body));

const first = {
  connectorTypes: [] as string[],
  networks: [] as string[],
  minPowerKw: null as number | null,
  hideOutOfService: true,
  includeLightVehicle: false,
};
const at = (lat: number, lon = 0) => ({ kind: 'device', lat, lon });
const place = (placeId: string) => ({ kind: 'place', placeId });
const area = (slug: string, state = 'test-state') => ({ kind: 'area', state, area: slug });
const search = (
  origin: Json,
  radiusKm: number | null,
  filters: Partial<typeof first> = {},
  intent = 'refine',
) => ({ intent, origin, radiusKm, filters: { ...first, ...filters } });

async function find(...request: Parameters<typeof search>) {
  const found = await post<Found>('/searches', search(...request));
  expect(found.total).toBe(found.stations.length);
  const { lightVehicleOnly, outOfService, unknownPower } = found.omitted;
  return {
    found,
    ids: found.stations.map(({ id }) => id).join(' '),
    km: found.stations.map(({ distanceKm }) => distanceKm.toFixed(1)).join(' '),
    left: [lightVehicleOnly, outOfService, unknownPower],
    message: found.coverage.case,
  };
}

async function totals(): Promise<Record<string, number>> {
  await app.close();
  const { rows } = await owner.query<{ name: string; count: string }>(
    "SELECT metric || ' ' || bucket AS name, count FROM daily_total",
  );
  return Object.fromEntries(rows.map(({ name, count }) => [name, Number(count)]));
}

/** How often each status came. Not all at once: Windows refuses hundreds of connections in a moment. */
async function statuses(count: number, ask: (n: number) => Promise<Got>) {
  const sum: Record<number, number> = {};
  for (let from = 0; from < count; from += 40) {
    const size = Math.min(40, count - from);
    const got = await Promise.all(Array.from({ length: size }, (_, n) => ask(from + n)));
    for (const { status } of got) sum[status] = (sum[status] ?? 0) + 1;
  }
  return sum;
}

describe('section 11, expected results from latitude 0', () => {
  // The number left out as out of service is not in section 11. It follows from the contract's step 5.
  test.each<[number, Partial<typeof first>, string, string, number[]]>([
    [10, {}, 'T1 T2 T8 T4', '1.1 4.4 6.7 9.5', [1, 1, 0]],
    [10, { hideOutOfService: false }, 'T1 T2 T8 T3 T4', '1.1 4.4 6.7 8.9 9.5', [1, 0, 0]],
    [10, { includeLightVehicle: true }, 'T1 T7 T2 T8 T4', '1.1 3.0 4.4 6.7 9.5', [0, 1, 0]],
    [5, {}, 'T1 T2', '1.1 4.4', [1, 0, 0]],
    [25, {}, 'T1 T2 T8 T4 T5', '1.1 4.4 6.7 9.5 22.2', [1, 1, 0]],
    [50, {}, 'T1 T2 T8 T4 T5 T9', '1.1 4.4 6.7 9.5 22.2 46.7', [1, 1, 0]],
    [10, { connectorTypes: ['TYPE_2'], minPowerKw: 22 }, 'T2', '4.4', [0, 0, 1]],
    [25, { connectorTypes: ['CCS2'], minPowerKw: 100 }, 'T5', '22.2', [0, 1, 0]],
    [10, { networks: ['n2'] }, 'T2 T8', '4.4 6.7', [0, 0, 0]],
    [25, { networks: ['n1', 'n3'] }, 'T1 T4', '1.1 9.5', [1, 1, 0]],
  ])('%i km, %j: %s', async (radius, filters, ids, km, left) => {
    expect(await find(at(0), radius, filters)).toMatchObject({ ids, km, left, message: 'none' });
  });

  test('warnings and labels', async () => {
    const { found } = await find(at(0), 50, { includeLightVehicle: true });
    const by = Object.fromEntries(found.stations.map((station) => [station.id, station]));
    expect(found.stations.filter((s) => s.outOfDate).map((s) => s.id)).toEqual(['T2', 'T4']);
    expect(by.T4).toMatchObject({
      uncheckedSource: { name: 'F1' },
      confirmation: { kind: 'source', on: null },
      maxPowerKw: null,
      status: 'unknown',
    });
    expect(by.T7!.vehicleFit).toBe('light_only');
    expect(by.T8!.vehicleFit).toBe('unclear');
    expect(by.T1).toMatchObject({
      confirmation: { kind: 'in_person', on: '2026-12-13' },
      maxPowerKw: 50,
      uncheckedSource: null,
    });
    expect(by.T9!.road).toEqual({ name: 'NH-T', direction: 'towards', towards: 'Test City' });
    expect(found.stations.every((s) => (s.live as Json).state === 'none')).toBe(true);
    // N1, N2 and N3.
    expect(found.networkCount).toBe(3);
  });
});

describe('section 11, location and browsing cases', () => {
  test.each<[string, Json, number, string, string, string]>([
    ['O1', at(0.3), 25, 'T5 T9 T4', '11.1 13.3 23.9', 'partly_covered'],
    ['O2', at(0.6), 25, 'T9', '20.0', 'outside_areas'],
    ['O3', at(0.6), 10, '', '', 'outside_areas'],
    ['O4', at(-1), 50, '', '', 'state_part_not_covered'],
    ['O5', at(3), 50, '', '', 'state_not_covered'],
    ['O6', at(0.85), 50, 'T9', '47.8', 'outside_areas'],
    ['O7', at(0), 10, 'T1 T2 T8 T4', '1.1 4.4 6.7 9.5', 'none'],
    ['O8', place('test-village'), 25, 'T9', '20.0', 'outside_areas'],
    ['O9', place('test-town'), 50, '', '', 'state_part_not_covered'],
    ['B3', area('test-city'), 0, 'T1 T2 T8 T4 T5', '1.1 4.4 6.7 9.5 22.2', 'none'],
    ['B4', area('test-highway'), 0, 'T9', '18.9', 'partly_covered'],
    ['B5', area('test-town'), 0, '', '', 'area_not_covered'],
    ['AC-97', area('rest'), 0, '', '', 'rest_of_state'],
  ])('%s', async (name, origin, radius, ids, km, message) => {
    const { found, ...rest } = await find(origin, radius || null);
    expect(rest).toMatchObject({ ids, km, message });
    if (name.startsWith('O') && origin.kind === 'device') expect(found.centre).toBeNull();
    if (name === 'O8') expect(found.centre).toEqual({ lat: 0.6, lon: 0, label: 'Test Village' });
    if (name === 'O9') expect(found.centre).toEqual({ lat: -1, lon: 0, label: 'Test Town' });
    if (name === 'B4') expect(found.centre!.label).toBe('Test City end');
    const state = name === 'O5' || name === 'O6' ? null : 'test-state';
    expect(found.coverage.state?.slug ?? null).toBe(state);
  });

  test('B2 and AC-94', async () => {
    const { areas } = await get<{ areas: Json[] }>('/states/{state}', '/states/test-state');
    expect(
      areas.map((a) => [a.slug, a.status, a.stationCount, a.networkCount, a.verifiedOn]),
    ).toEqual([
      ['test-city', 'verified', 5, 2, '2026-12-14'],
      ['test-town', 'not_covered', null, null, null],
      ['test-highway', 'partly_covered', 1, 1, null],
    ]);
  });

  test('B7: a partly covered Test Town shows T10', async () => {
    await owner.query("UPDATE area SET status = 'partly_covered' WHERE slug = 'test-town'");
    await restart();
    expect(await find(area('test-town'), null)).toMatchObject({
      ids: 'T10',
      message: 'partly_covered',
    });
    expect(await find(place('test-town'), 5)).toMatchObject({ ids: 'T10' });
  });

  test('U1: a source that is not shown', async () => {
    await owner.query("UPDATE source SET display = 'not_shown' WHERE code = 'f1'");
    expect(await find(at(0), 10)).toMatchObject({ ids: 'T1 T2 T8', left: [1, 1, 0] });
    const { networks } = await get<{ networks: Json[] }>('/filters');
    expect(networks.map(({ name }) => name)).toEqual(['N1', 'N2', 'N3']);
  });

  test('U2 and U4: a second source', async () => {
    await addReference(owner, 'second-source', today);
    expect((await find(at(0), 10)).ids).toBe('T1 T2 T8 T4');
    const names = async () =>
      (await get<{ networks: Json[] }>('/filters')).networks.map(({ name }) => name);
    expect(await names()).not.toContain('N4');
    await owner.query(
      "UPDATE source SET agreement_on = '2026-12-01', display = 'shown' WHERE code = 'f2'",
    );
    expect(await find(at(0), 10)).toMatchObject({
      ids: 'T1 F2-1 T2 T8 T4',
      km: '1.1 3.3 4.4 6.7 9.5',
    });
    expect(await names()).toEqual(['N1', 'N2', 'N3', 'N4']);
    const page = await get<{ networks: Json[] }>('/networks');
    expect(page.networks.map((n) => [n.name, n.stationCount])).toEqual([
      ['N1', 3],
      ['N2', 3],
    ]);
  });

  test('growth: a second state', async () => {
    await addReference(owner, 'growth', today);
    await restart();
    expect(await find(at(5.1), 10)).toMatchObject({ ids: 'S2-1', km: '1.1' });
    expect((await find(at(0), 10)).ids).toBe('T1 T2 T8 T4');
    const site = await get<{ states: Json[] }>('/site');
    expect(site.states.map(({ name }) => name)).toEqual(['Test State', 'Test State 2']);
    expect((await find(at(3), 50)).message).toBe('state_not_covered');
  });

  test.each([
    [180, true, false],
    [181, true, true],
    [365, true, true],
    [366, false, false],
  ])('V10 to V13: checked %i days ago', async (days, visible, warned) => {
    await owner.query(
      `UPDATE station_check SET checked_on = $1::date - $2::int, reviewed_on = $1::date - $2::int
       WHERE record_id = (SELECT id FROM station_record WHERE source_ref = 'T1')`,
      [today, days],
    );
    await owner.query(
      "UPDATE station_record SET confirmed_on = $1::date - $2::int WHERE source_ref = 'T1'",
      [today, days],
    );
    const { found } = await find(at(0), 5);
    expect(found.stations.find(({ id }) => id === 'T1')?.outOfDate).toBe(
      visible ? warned : undefined,
    );
    await get('/stations/{stationId}', '/stations/T1', visible ? 200 : 404);
  });

  test('AC-15: 50 kW CCS2 and 7 kW Type 2 is not "Type 2, 22 kW or more"', async () => {
    expect(
      (await find(at(0.01), 5, { connectorTypes: ['TYPE_2'], minPowerKw: 22 })).ids,
    ).not.toContain('T1');
    expect((await find(at(0.01), 5, { connectorTypes: ['TYPE_2'], minPowerKw: 7 })).ids).toBe(
      'T1 T2',
    );
  });

  test('AC-54: networks, by area', async () => {
    const { areas, networks } = await get<{ areas: Json[]; networks: Json[] }>('/networks');
    expect(areas.map(({ slug, status }) => [slug, status])).toEqual([
      ['test-city', 'verified'],
      ['test-highway', 'partly_covered'],
    ]);
    const at2 = (slug: string, stationCount: number) => ({
      state: 'test-state',
      area: slug,
      stationCount,
    });
    expect(networks).toEqual([
      {
        slug: 'n1',
        name: 'N1',
        stationCount: 3,
        hasLiveStatus: false,
        byArea: [at2('test-city', 2), at2('test-highway', 1)],
      },
      {
        slug: 'n2',
        name: 'N2',
        stationCount: 3,
        hasLiveStatus: false,
        byArea: [at2('test-city', 3)],
      },
    ]);
  });

  test('AC-118: the address is one setting, and null until supplied', async () => {
    expect((await get<Json>('/site')).contactEmail).toBe('contact@evmarg.example');
    await owner.query(
      "UPDATE app_setting SET value = 'help@evmarg.example' WHERE name = 'contact_email'",
    );
    expect((await get<Json>('/site')).contactEmail).toBe('help@evmarg.example');
    await owner.query("DELETE FROM app_setting WHERE name = 'contact_email'");
    expect((await get<Json>('/site')).contactEmail).toBeNull();
  });
});

describe('AC-105, place search', () => {
  const names = async (text: string) =>
    (await post<{ places: Json[] }>('/places/search', { text })).places.map((p) => p.name);

  test('both test places are offered and marked not covered', async () => {
    const { places } = await post<{ places: Json[] }>('/places/search', { text: 'tes' });
    expect(places.map((p) => [p.name, p.covered])).toEqual([
      ['Test Town', false],
      ['Test Village', false],
    ]);
  });

  test.each(['  test VILL ', 'tést-vill', 'te\u0000st vill', 'testvill'])('%j', async (text) => {
    expect((await names(text))[0]).toBe('Test Village');
  });

  test.each([
    '\ud83d\ud83d\ud83d',
    '\u202e\u202e\u202e',
    '%__',
    '\\\\\\',
    "te'; DROP TABLE place;--",
    '😀'.repeat(80),
    '\u0301'.repeat(80),
    'અમદાવાદ',
  ])('odd text %j is answered', async (text) => {
    expect(await names(text)).toEqual([]);
  });

  test('80 characters pass, 81 and 2 do not, and at most 5 come back', async () => {
    await owner.query(
      `INSERT INTO place (id, state_id, name, context, search_text, lat, lon, rank)
       SELECT 'test-' || n, (SELECT id FROM state), 'Test ' || n, 'Test State', '=test' || n, 0, 0, 3
         FROM generate_series(1, 9) n`,
    );
    expect(await names('test')).toHaveLength(5);
    expect(await names('x'.repeat(80))).toEqual([]);
    await post('/places/search', { text: 'x'.repeat(81) }, 400);
    await post('/places/search', { text: ' te ' }, 400);
  });

  test('a place of a state without a covered area is neither offered nor searched', async () => {
    await owner.query("UPDATE area SET status = 'not_covered', verified_on = NULL");
    await restart();
    expect(await names('test')).toEqual([]);
    const { error } = await post<Problem>('/searches', search(place('test-town'), 10), 404);
    expect(error.code).toBe('place_not_found');
  });
});

describe('refused requests', () => {
  const good = search(at(0), 10);
  test.each<[string, unknown, string[]]>([
    ['nothing', {}, ['intent', 'origin', 'radiusKm', 'filters']],
    ['a list', [], ['body']],
    ['broken JSON', '{"intent":', []],
    ['latitude as text', search({ kind: 'device', lat: '0', lon: 0 }, 10), ['origin.lat']],
    ['latitude above 90', search(at(90.0001), 10), ['origin.lat']],
    ['1e400', JSON.stringify(good).replace('"lat":0', '"lat":1e400'), ['origin.lat']],
    ['longitude below -180', search(at(0, -180.1), 10), ['origin.lon']],
    ['radius 11', search(at(0), 11), ['radiusKm']],
    ['no radius', search(at(0), null), ['radiusKm']],
    ['a radius for an area', search(area('test-city'), 10), ['radiusKm']],
    ['kind __proto__', search({ kind: '__proto__' }, 10), ['origin.kind']],
    [
      'several',
      { ...good, intent: 'x', filters: { ...first, minPowerKw: 8 } },
      ['intent', 'filters.minPowerKw'],
    ],
  ])('%s', async (_name, body, paths) => {
    const { error } = await post<Problem>('/searches', body, 400);
    expect(error.code).toBe('invalid_request');
    expect(error.fields.map(({ path }) => path)).toEqual(paths);
  });

  test('an unknown field is refused at each level without repeating its name', async () => {
    for (const body of [
      { ...good, Navrangpura: 1 },
      { ...good, filters: { ...first, Navrangpura: 1 } },
      search({ ...at(0), Navrangpura: 1 }, 10),
    ]) {
      const { error } = await post<Problem>('/searches', body, 400);
      expect(error.fields).toHaveLength(1);
      expect(JSON.stringify(error)).not.toContain('Navrangpura');
    }
  });

  test('8192 bytes pass and 8193 do not', async () => {
    const padded = (size: number) => JSON.stringify({ text: 'tes' }).padEnd(size);
    await post('/places/search', padded(8192));
    const { error } = await post<Problem>('/places/search', padded(8193), 413);
    expect(error.code).toBe('body_too_large');
  });

  test.each([
    ['PUT', '/site', 'GET, HEAD'],
    ['OPTIONS', '/searches', 'POST'],
    ['GET', '/events', 'POST'],
    ['DELETE', '/stations/T1', 'GET, HEAD'],
  ])('%s %s is 405 with Allow', async (method, path, allow) => {
    const got = await send(method, path);
    expect(got.status).toBe(405);
    expect(got.headers.allow).toBe(allow);
    expect((JSON.parse(got.text) as Problem).error.code).toBe('method_not_allowed');
  });

  test.each(['/admin', '/site/', '/stations/T1/x', '/maintainer/import'])(
    '%s is 404 route_not_found',
    async (path) => {
      const got = await send('GET', path);
      expect(got.status).toBe(404);
      expect((JSON.parse(got.text) as Problem).error.code).toBe('route_not_found');
    },
  );
});

describe('FC-12, limits over HTTP', () => {
  const from = (address: string | string[]) => ({ 'x-forwarded-for': address });
  const ask = (headers: http.OutgoingHttpHeaders, localAddress?: string) =>
    send('POST', '/searches', search(at(0), 5), headers, localAddress);

  test('80 in a row: 60 pass. Other groups and other visitors go on', async () => {
    const one = from('203.0.113.1');
    // Opens all 10 connections first. On a busy Windows computer that takes seconds, and a search that
    // waits more than 5 s for one is answered with 503, which is not what this test is about.
    await Promise.all(Array.from({ length: 10 }, () => api.pool.query('SELECT pg_sleep(0.5)')));
    expect(await statuses(80, () => ask(one))).toEqual({ 200: 60, 429: 20 });
    expect((await send('POST', '/places/search', { text: 'tes' }, one)).status).toBe(200);
    expect((await send('POST', '/events', { type: 'station_opened' }, one)).status).toBe(204);
    expect((await send('GET', '/site', undefined, one)).status).toBe(200);
    expect((await ask(from('203.0.113.2'))).status).toBe(200);
  });

  test('the block lasts 60 s from request 61, and refused requests do not extend it', async () => {
    let clock = 1_000_000;
    await restart({ now: () => clock });
    const one = from('203.0.113.3');
    expect(await statuses(60, () => ask(one))).toEqual({ 200: 60 });
    const refused = await ask(one);
    checked('POST', '/searches', 429, refused);
    expect(refused.headers['retry-after']).toBe('60');
    clock += 59_999;
    const late = await ask(one);
    expect([late.status, late.headers['retry-after']]).toEqual([429, '1']);
    clock += 1;
    expect((await ask(one)).status).toBe(200);
  });

  test.each([
    ['POST', '/places/search', 120],
    ['POST', '/events', 120],
    ['GET', '/none', 300],
  ])('%s %s: %i', async (method, path, limit) => {
    const one = from('203.0.113.4');
    const body = method === 'POST' ? {} : undefined;
    const got = await statuses(limit + 1, () => send(method, path, body, one));
    expect(got).toEqual({ [method === 'POST' ? 400 : 404]: limit, 429: 1 });
  });

  test.each<[string, (n: number) => http.OutgoingHttpHeaders]>([
    ['earlier entries', (n) => from(`9.9.9.${n}, 203.0.113.5`)],
    ['an earlier header', (n) => from([`9.9.9.${n}`, '203.0.113.6'])],
    [
      'other headers',
      (n) => ({ ...from('203.0.113.7'), 'x-real-ip': `9.9.9.${n}`, forwarded: `for=9.9.9.${n}` }),
    ],
    ['addresses of one IPv6 /64', (n) => from(`2001:db8:1:2:${n.toString(16)}::1`)],
  ])('%s do not avoid the limit', async (_name, headers) => {
    expect(await statuses(61, (n) => ask(headers(n)))).toEqual({ 200: 60, 429: 1 });
  });

  test('the header counts only from nginx: 127.0.0.2 stands in for another computer', async () => {
    const forged = await statuses(61, (n) => ask(from(`9.9.8.${n}`), '127.0.0.2'));
    expect(forged).toEqual({ 200: 60, 429: 1 });
    expect((await ask(from('9.9.8.1'))).status).toBe(200);
  });

  // DEFECT T10-R1-1. "Invalid requests count too" in the contract. When this is mended, the test turns
  // red: then change test.fails to test.
  test.fails.each(['/stations/%zz', `/stations/${'A'.repeat(101)}`])(
    'invalid address %s counts too',
    async (path) => {
      const one = from('203.0.113.8');
      const got = await statuses(301, () => send('GET', path, undefined, one));
      expect(got).toEqual({ 400: 300, 429: 1 });
    },
  );
});

describe('AC-36, AC-66 and AC-91, daily totals', () => {
  test('20 searches at once are counted exactly, and the network rule leaves out "not known"', async () => {
    const one = () => find(at(0), 10, {}, 'new');
    await Promise.all(Array.from({ length: 20 }, one));
    // N1 only, then one known network and one that is not known.
    await find(at(0), 25, { networks: ['n1'] }, 'new');
    await app.close();
    await owner.query("UPDATE station_record SET network_id = NULL WHERE source_ref = 'T1'");
    await start();
    expect((await find(at(0), 5, {}, 'new')).ids).toBe('T1 T2');
    expect(await totals()).toEqual({
      'search test-city': 22,
      'search_several_networks test-city': 20,
    });
  });

  test('by area, rest, outside and opened area; refine and errors add nothing', async () => {
    await find(at(0.3), 5, {}, 'new');
    await find(at(0.6), 25, {}, 'new');
    await find(at(-1), 50, {}, 'new');
    await find(at(3), 50, {}, 'new');
    await find(area('test-town'), null, {}, 'new');
    await find(at(0), 50);
    await post('/searches', { ...search(at(0), 11), intent: 'new' }, 400);
    await post('/searches', search(place('gone'), 10, {}, 'new'), 404);
    await post('/events', { type: 'directions_pressed' }, 204);
    await post('/events', { type: 'directions_pressed', station: 'T1' }, 400);
    expect(await totals()).toEqual({
      'area_opened test-town': 1,
      'directions_pressed all': 1,
      'search outside': 1,
      'search rest:test-state': 1,
      'search test-highway': 1,
      'search test-town': 1,
      'search_no_results outside': 1,
      'search_no_results test-highway': 1,
      'search_no_results test-town': 1,
    });
  });

  test('after broken connections and a faulty query the API goes on and counts right', async () => {
    await find(at(0), 5, {}, 'new');
    await owner.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND datname = current_database()',
    );
    await new Promise((done) => setTimeout(done, 300));
    expect((await find(at(0), 5, {}, 'new')).ids).toBe('T1 T2');
    await owner.query('ALTER TABLE station_record RENAME COLUMN lat TO lat_gone');
    try {
      const { error } = await post<Problem>('/searches', search(at(0), 5, {}, 'new'), 500);
      expect(error).toMatchObject({ code: 'internal_error', message: 'Something went wrong.' });
    } finally {
      await owner.query('ALTER TABLE station_record RENAME COLUMN lat_gone TO lat');
    }
    await find(at(0), 5, {}, 'new');
    expect(await totals()).toMatchObject({ 'search test-city': 3 });
  });

  test('requests that are running when the API stops are answered and counted', async () => {
    const other = await owner.connect();
    try {
      await other.query('BEGIN; LOCK TABLE station_record');
      const running = Promise.all(
        Array.from({ length: 5 }, () => send('POST', '/searches', search(at(0), 5, {}, 'new'))),
      );
      await new Promise((done) => setTimeout(done, 1_000));
      const closed = app.close();
      await other.query('ROLLBACK');
      expect((await running).map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
      await closed;
    } finally {
      other.release();
    }
    expect(await totals()).toMatchObject({ 'search test-city': 5 });
  });

  // DEFECT T10-R1-2. finish() promises at most 5 s, but waits for the query that is running.
  test.fails('the API stops within 10 s when a total cannot be saved', async () => {
    await find(at(0), 5, {}, 'new');
    await restart();
    const other = await owner.connect();
    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      await other.query('ROLLBACK');
      other.release();
    };
    try {
      await other.query('BEGIN; UPDATE daily_total SET count = count');
      await find(at(0), 5, {}, 'new');
      const closed = app.close().then(() => 'stopped');
      const late = new Promise((done) => setTimeout(done, 10_000, 'still open'));
      const result = await Promise.race([closed, late]);
      await release();
      await closed;
      expect(result).toBe('stopped');
    } finally {
      await release();
    }
  });
});

describe('edges, choices, events, details, headers and faults', () => {
  test('AC-2: a station 1 cm inside the radius is shown, 1 cm outside is not', async () => {
    const degrees = (km: number) => ((km / 6371) * 180) / Math.PI;
    expect((await find(at(0.01 - degrees(5 - 0.00001)), 5)).ids).toBe('T1');
    expect((await find(at(0.01 - degrees(5 + 0.00001)), 5)).ids).toBe('');
  });

  test('AC-4: equal distances go by name, A to Z, ignoring case', async () => {
    await owner.query(
      `UPDATE station_record SET lat = 0.04, name = CASE source_ref
         WHEN 'T1' THEN 'beta' WHEN 'T2' THEN 'Gamma' ELSE 'Alpha' END
       WHERE source_ref IN ('T1', 'T2', 'T8')`,
    );
    const names = (await find(at(0), 5)).found.stations.map(({ name }) => name);
    expect(names).toEqual(['Alpha', 'beta', 'Gamma']);
  });

  test('AC-7: a chosen place measures from the place and obeys the filters', async () => {
    const { found, ids } = await find(place('test-village'), 50, { networks: ['n1'] });
    expect(ids).toBe('T9');
    expect(found.stations[0]!.distanceKm).toBeCloseTo(((0.18 * Math.PI) / 180) * 6371, 9);
    expect((await find(place('test-village'), 50, { networks: ['n2'] })).ids).toBe('T5');
    expect((await find(place('test-village'), 50, { networks: ['n3'] })).ids).toBe('');
  });

  test('AC-53: "not known" is offered and can be chosen, and OTHER comes last', async () => {
    interface Filters {
      networks: Json[];
      hasUnknownNetwork: boolean;
      connectorTypes: Json[];
    }
    const before = await get<Filters>('/filters');
    expect(before.networks.map(({ name }) => name)).toEqual(['N1', 'N2', 'N3']);
    expect(before.hasUnknownNetwork).toBe(false);
    const codes = before.connectorTypes.map(({ code }) => code);
    expect(codes).toEqual(['CCS2', 'LECCS', 'TYPE_2', 'OTHER']);
    await owner.query("UPDATE station_record SET network_id = NULL WHERE source_ref = 'T1'");
    expect((await get<Filters>('/filters')).hasUnknownNetwork).toBe(true);
    expect((await find(at(0), 10, { networks: ['unknown'] })).ids).toBe('T1');
    expect((await find(at(0), 10, { networks: ['unknown', 'n2'] })).ids).toBe('T1 T2 T8');
    expect((await find(at(0), 10, { networks: ['no-longer-held'] })).ids).toBe('');
  });

  test('AC-105: covered places are not marked, and an uncovered state is not offered', async () => {
    await addReference(owner, 'growth', today);
    await owner.query(
      `UPDATE area SET status = 'not_covered', verified_on = NULL
       WHERE state_id = (SELECT id FROM state WHERE slug = 'test-state-2')`,
    );
    await owner.query(
      `INSERT INTO place (id, state_id, name, context, search_text, lat, lon, rank)
       SELECT v.id, s.id, v.name, 'Somewhere', '=' || lower(v.name), v.lat, 0, 1
         FROM (VALUES ('p1', 'Quillon', 0.0, 'test-state'), ('p2', 'Quillor', 0.3, 'test-state'),
                      ('p3', 'Quillos', 5.1, 'test-state-2')) v (id, name, lat, state)
         JOIN state s ON s.slug = v.state`,
    );
    await restart();
    const { places } = await post<{ places: Json[] }>('/places/search', { text: 'quillo' });
    expect(places.map(({ name, covered }) => [name, covered])).toEqual([
      ['Quillon', true],
      ['Quillor', true],
    ]);
  });

  test('AC-36: every event is counted, also 20 at once, and each day has its own total', async () => {
    let day = '2026-12-23';
    await restart({ today: () => day });
    await Promise.all(
      Array.from({ length: 20 }, () => post('/events', { type: 'station_opened' }, 204)),
    );
    await post('/events', { type: 'directions_pressed' }, 204);
    await find(place('test-village'), 25, {}, 'new');
    day = '2026-12-24';
    await post('/events', { type: 'station_opened' }, 204);
    await app.close();
    const { rows } = await owner.query<{ line: string }>(
      "SELECT concat_ws(' ', day, metric, bucket, count) AS line FROM daily_total",
    );
    expect(rows.map(({ line }) => line).sort()).toEqual([
      '2026-12-23 directions_pressed all 1',
      '2026-12-23 search rest:test-state 1',
      '2026-12-23 station_opened all 20',
      '2026-12-24 station_opened all 1',
    ]);
  });

  test('details of T1 are those of section 11, in either case', async () => {
    const t1 = await get<Json>('/stations/{stationId}', '/stations/t1');
    expect(t1).toMatchObject({
      id: 'T1',
      network: { slug: 'n1', name: 'N1', phone: '1800 000 0001' },
      connectors: [
        { code: 'CCS2', label: 'CCS2', powerKw: 50, quantity: 2 },
        { code: 'TYPE_2', label: 'Type 2', powerKw: 7, quantity: 1 },
      ],
      findingNote: 'Basement 2, ask security',
      confirmation: { kind: 'in_person', on: '2026-12-13' },
      live: { state: 'none' },
    });
  });

  test('removed, not covered and unknown stations get one and the same answer', async () => {
    const answer = async (id: string) => {
      const { error } = await get<Problem>('/stations/{stationId}', `/stations/${id}`, 404);
      return { ...error, requestId: '' };
    };
    const unknown = await answer('NEVER-1');
    expect(unknown.code).toBe('station_not_listed');
    expect(await answer('T6')).toEqual(unknown);
    expect(await answer('T10')).toEqual(unknown);
  });

  test('unknown state and area are 404 with their own codes', async () => {
    const { error } = await get<Problem>('/states/{state}', '/states/none', 404);
    expect(error.code).toBe('state_not_found');
    const code = async (origin: Json) =>
      (await post<Problem>('/searches', search(origin, null), 404)).error.code;
    expect(await code(area('none'))).toBe('area_not_found');
    expect(await code(area('test-city', 'none'))).toBe('state_not_found');
  });

  test('caching, cookies and CORS headers', async () => {
    const headers = { origin: 'https://other.example', cookie: 'a=b' };
    const caching = async (method: string, path: string, body?: unknown) => {
      const got = await send(method, path, body, headers);
      expect(Object.keys(got.headers).join()).not.toMatch(/set-cookie|access-control|x-powered/);
      return `${got.status} ${got.headers['cache-control']}`;
    };
    for (const path of ['/site', '/filters', '/networks', '/about-data', '/states/test-state']) {
      expect(await caching('GET', path), path).toBe('200 public, max-age=60');
    }
    expect(await caching('GET', '/health')).toBe('200 no-store');
    expect(await caching('POST', '/searches', search(at(0), 5))).toBe('200 no-store');
    expect(await caching('GET', '/stations/none')).toBe('404 no-store');
  });

  test('without a database every address answers 503 as the contract says', async () => {
    const gone = createPool('postgres://qa@127.0.0.1:1/none');
    await restart({ pool: gone });
    try {
      for (const path of ['/site', '/filters', '/networks', '/about-data', '/health']) {
        const { error } = await get<Problem>(path, path, 503);
        expect(error.code).toBe('service_unavailable');
      }
      const searched = await post<Problem>('/searches', search(at(0), 5), 503);
      expect(searched.error.code).toBe('service_unavailable');
      const places = await post<Problem>('/places/search', { text: 'tes' }, 503);
      expect(places.error.code).toBe('place_search_unavailable');
      await post('/events', { type: 'station_opened' }, 503);
    } finally {
      await gone.end();
    }
  });

  test.each([
    ['not HTTP', 'NAVRANGPURA\r\n\r\n', 400],
    ['no Host', 'GET /api/v1/site HTTP/1.1\r\nConnection: close\r\n\r\n', 400],
    [
      'an address of 20 KB',
      `GET /api/v1/${'navrangpura'.repeat(1_900)} HTTP/1.1\r\nHost: x\r\n\r\n`,
      431,
    ],
  ])('%s gets the error body and leaves no trace', async (_name, sent, status) => {
    const text = await new Promise<string>((done, failed) => {
      let all = '';
      const socket = connect(port, '127.0.0.1', () => socket.write(sent));
      socket.setEncoding('utf8');
      socket.on('data', (part: string) => (all += part));
      socket.on('error', failed);
      socket.on('close', () => done(all));
    });
    const [head = '', body = ''] = text.split('\r\n\r\n');
    expect(head).toMatch(new RegExp(`^HTTP/1.1 ${status} `));
    expect((JSON.parse(body) as Problem).error.code).toBe('invalid_request');
    expect(text + lines.join('')).not.toMatch(/navrangpura/i);
  });
});

test('AC-37: no position, typed place, address or header in logs, errors or tables', async () => {
  const secret = /12\.3456|34\.5678|navrangpura|203\.0\.113|9\.9\.9|secretagent/i;
  const headers = { 'x-forwarded-for': '9.9.9.9, 203.0.113.99', 'user-agent': 'secretagent' };
  const bodies: [string, unknown][] = [
    ['/searches', search(at(12.3456, 34.5678), 10, {}, 'new')],
    ['/searches', search({ ...at(12.3456, 34.5678), Navrangpura: 34.5678 }, 10)],
    ['/searches', search({ kind: 'device', lat: '12.3456', lon: 34.5678 }, 10)],
    ['/searches', '{"lat":12.3456,"navrangpura"'],
    ['/searches?lat=12.3456', search(at(0), 10)],
    ['/searches', search(place('navrangpura'), 10, {}, 'new')],
    ['/places/search', { text: 'Navrangpura' }],
    ['/places/search', { text: ['Navrangpura'] }],
    ['/events', { type: 'navrangpura' }],
  ];
  const answers: Got[] = [];
  const all = async () => {
    for (const [path, body] of bodies) answers.push(await send('POST', path, body, headers));
    answers.push(await send('GET', '/stations/navrangpura', undefined, headers));
    answers.push(await send('GET', '/navrangpura/12.3456', undefined, headers));
    answers.push(await send('GET', '/stations/navrangpura%zz', undefined, headers));
  };
  await all();
  // The same with a database that refuses the queries, so that the error log is written.
  await owner.query('ALTER TABLE station_record RENAME COLUMN lat TO lat_gone');
  await owner.query('ALTER TABLE place RENAME COLUMN rank TO rank_gone');
  try {
    await all();
  } finally {
    await owner.query('ALTER TABLE station_record RENAME COLUMN lat_gone TO lat');
    await owner.query('ALTER TABLE place RENAME COLUMN rank_gone TO rank');
  }
  await app.close();
  expect(answers.map(({ status }) => status)).toContain(500);
  expect(answers.map(({ text }) => text).join('\n')).not.toMatch(secret);
  expect(lines.join('')).toContain('internal_error');
  expect(lines.join('')).not.toMatch(secret);
  const { rows } = await owner.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'",
  );
  for (const { name } of rows) {
    const { rows: held } = await owner.query<{ text: string }>(
      `SELECT t::text AS text FROM "${name}" t`,
    );
    expect(held.map(({ text }) => text).join('\n'), name).not.toMatch(secret);
  }
});
