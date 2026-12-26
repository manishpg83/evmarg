// The routes on the reference data, working as the API's own database role. The rules themselves are
// tested in db/ and domain/. Every answer is also checked against the contract.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type {
  SchemaFilters,
  SchemaNetworksPage,
  SchemaSearchRequest,
  SchemaSearchResult,
  SchemaSite,
  SchemaStateDetail,
  SchemaStationDetail,
} from '../contract/types.ts';
import { createPool } from '../db/pool.ts';
import { addReference, resetReference } from '../db/reference.ts';
import { testDatabaseUrl } from '../env.ts';
import { buildApp } from './index.ts';
import { base, createApiRolePool, expectContract, searchFrom } from './testing.ts';

const today = '2026-12-23';
const owner = createPool(testDatabaseUrl());
let api: Awaited<ReturnType<typeof createApiRolePool>>;
let app: ReturnType<typeof buildApp>;
const lines: string[] = [];

beforeAll(async () => {
  api = await createApiRolePool(owner, testDatabaseUrl());
});
afterAll(async () => {
  await api.remove();
  await owner.end();
});
beforeEach(async () => {
  await resetReference(owner, today);
  lines.length = 0;
  app = buildApp({
    pool: api.pool,
    today: () => today,
    log: { write: (line) => void lines.push(line) },
  });
});
afterEach(() => app.close());

async function get<T>(path: string, url = path, status = 200): Promise<T> {
  const answer = await app.inject(base + url);
  expect(answer.statusCode).toBe(status);
  expectContract('get', path, answer);
  return answer.json();
}
async function post<T>(path: string, payload: object, status = 200): Promise<T> {
  const answer = await app.inject({ method: 'POST', url: base + path, payload });
  expect(answer.statusCode).toBe(status);
  expectContract('post', path, answer);
  return status === 204 ? (undefined as T) : answer.json();
}
type Failure = { error: { code: string } };

/** The answer in short: the stations in order, the numbers left out, and the coverage. */
async function find(...request: Parameters<typeof searchFrom>) {
  const result = await post<SchemaSearchResult>('/searches', searchFrom(...request));
  const { lightVehicleOnly, outOfService, unknownPower } = result.omitted;
  expect(result.total).toBe(result.stations.length);
  return {
    ids: result.stations.map(({ id }) => id).join(' '),
    left: [lightVehicleOnly, outOfService, unknownPower],
    case: result.coverage.case,
    result,
  };
}
const at = (lat: number, lon = 0) => ({ kind: 'device' as const, lat, lon });
const place = (placeId: string) => ({ kind: 'place' as const, placeId });
const area = (slug: string, state = 'test-state') => ({ kind: 'area' as const, state, area: slug });

/** Closing the app waits until the totals are saved. */
async function savedTotals(): Promise<Record<string, number>> {
  await app.close();
  const { rows } = await owner.query<{ day: string; name: string; count: number }>(
    `SELECT day, metric || ' ' || bucket AS name, count FROM daily_total ORDER BY name`,
  );
  expect(rows.every(({ day }) => day === today)).toBe(true);
  return Object.fromEntries(rows.map(({ name, count }) => [name, count]));
}

test('the pool of these tests has only the rights of the API', async () => {
  const { rows } = await api.pool.query('SELECT current_user AS name');
  expect(rows).toEqual([{ name: 'evmarg_api' }]);
  await expect(api.pool.query('SELECT * FROM staff')).rejects.toThrow('permission denied');
});

describe('POST /searches', () => {
  type Row = [
    radius: 5 | 10 | 25 | 50,
    filters: Partial<SchemaSearchRequest['filters']>,
    ids: string,
    left: number[],
  ];
  test.each<Row>([
    [5, {}, 'T1 T2', [1, 0, 0]],
    [10, {}, 'T1 T2 T8 T4', [1, 1, 0]],
    [25, {}, 'T1 T2 T8 T4 T5', [1, 1, 0]],
    [50, {}, 'T1 T2 T8 T4 T5 T9', [1, 1, 0]],
    [10, { hideOutOfService: false }, 'T1 T2 T8 T3 T4', [1, 0, 0]],
    [10, { includeLightVehicle: true }, 'T1 T7 T2 T8 T4', [0, 1, 0]],
    [10, { connectorTypes: ['TYPE_2'], minPowerKw: 22 }, 'T2', [0, 0, 1]],
    [25, { connectorTypes: ['CCS2'], minPowerKw: 100 }, 'T5', [0, 1, 0]],
    [10, { networks: ['n2'] }, 'T2 T8', [0, 0, 0]],
    [25, { networks: ['n1', 'n3'] }, 'T1 T4', [1, 1, 0]],
    [50, { networks: ['no-such-network'] }, '', [0, 0, 0]],
  ])('%i km with %j gives %s (AC-2, AC-4, AC-15, AC-17)', async (radius, filters, ids, left) => {
    expect(await find(at(0), radius, filters)).toMatchObject({ ids, left, case: 'none' });
  });

  test('equal distances are ordered by name, ignoring case (AC-4)', async () => {
    await owner.query(`UPDATE station_record SET lat = 0.04, name =
      CASE source_ref WHEN 'T8' THEN 'alpha' WHEN 'T2' THEN 'Beta' ELSE 'Alpine' END
      WHERE source_ref IN ('T1', 'T2', 'T8')`);
    expect((await find(at(0), 5)).ids).toBe('T8 T1 T2');
  });

  test.each([
    ['O1', at(0.3), 25, 'T5 T9 T4', 'partly_covered'],
    ['O2', at(0.6), 25, 'T9', 'outside_areas'],
    ['O3', at(0.6), 10, '', 'outside_areas'],
    ['O4', at(-1), 50, '', 'state_part_not_covered'],
    ['O5', at(3), 50, '', 'state_not_covered'],
    ['O6', at(0.85), 50, 'T9', 'outside_areas'],
    ['O7', at(0), 5, 'T1 T2', 'none'],
    ['O8', place('test-village'), 25, 'T9', 'outside_areas'],
    ['O9', place('test-town'), 50, '', 'state_part_not_covered'],
  ] as const)('case %s (AC-7, AC-100 to AC-103)', async (_name, origin, radius, ids, coverage) => {
    const { result, ...found } = await find(origin, radius);
    expect(found).toMatchObject({ ids, case: coverage });
    // The driver's own position is never sent back. A chosen place is.
    if (origin.kind === 'device') expect(result.centre).toBeNull();
    else
      expect(result.centre?.label).toBe(
        origin.placeId === 'test-town' ? 'Test Town' : 'Test Village',
      );
  });

  test.each([
    ['test-city', 'T1 T2 T8 T4 T5', 'none'],
    ['test-highway', 'T9', 'partly_covered'],
    ['test-town', '', 'area_not_covered'],
    ['rest', '', 'rest_of_state'],
  ])('area %s holds %s (AC-95)', async (slug, ids, coverage) => {
    expect(await find(area(slug), null)).toMatchObject({ ids, case: coverage });
  });

  test.each([
    ['state_not_found', area('test-city', 'no-state')],
    ['area_not_found', area('no-area')],
    ['place_not_found', place('no-place')],
  ])('%s', async (code, origin) => {
    const radius = origin.kind === 'area' ? null : 10;
    const { error } = await post<Failure>('/searches', searchFrom(origin, radius), 404);
    expect(error.code).toBe(code);
  });
});

describe('POST /places/search', () => {
  test.each([
    ['tes', ['test-town', 'test-village']],
    // The exact name comes first, then a near match.
    ['  TEST-tówn ', ['test-town', 'test-village']],
    ['zzzzzz', []],
    ['%%%', []],
    ["';--", []],
    ['\u0000\u0000\u0000', []],
  ])('%j (AC-105)', async (text, ids) => {
    const { places } = await post<{ places: { id: string; covered: boolean }[] }>(
      '/places/search',
      { text },
    );
    expect(places.map(({ id }) => id)).toEqual(ids);
    expect(places.some(({ covered }) => covered)).toBe(false);
  });
});

describe('GET', () => {
  test('/site gives the covered areas, the email setting and the map (AC-118)', async () => {
    const site = await get<SchemaSite>('/site');
    expect(site.states).toMatchObject([
      { slug: 'test-state', coveredAreas: [{ slug: 'test-city' }, { slug: 'test-highway' }] },
    ]);
    expect(site.contactEmail).toBe('contact@evmarg.example');
    expect(site.map).toMatchObject({ minZoom: 7, maxZoom: 15, bounds: [71.8, 21.4, 73.8, 23.9] });
    expect(site.map?.credits[0]?.text).toBe('© OpenStreetMap contributors');

    await owner.query(
      "UPDATE app_setting SET value = 'new@evmarg.example' WHERE name = 'contact_email'",
    );
    await owner.query("UPDATE app_setting SET value = 'false' WHERE name = 'map_on'");
    expect(await get('/site')).toMatchObject({ contactEmail: 'new@evmarg.example', map: null });
    await owner.query('DELETE FROM app_setting');
    expect(await get<SchemaSite>('/site')).toMatchObject({
      contactEmail: null,
      map: { minZoom: 7 },
    });
  });

  test('/states/{state} gives every area, and 404 for one not held', async () => {
    const state = await get<SchemaStateDetail>('/states/{state}', '/states/test-state');
    expect(state.areas.map((a) => [a.slug, a.stationCount, a.networkCount])).toEqual([
      ['test-city', 5, 2],
      ['test-town', null, null],
      ['test-highway', 1, 1],
    ]);
    const { error } = await get<Failure>('/states/{state}', '/states/kerala', 404);
    expect(error.code).toBe('state_not_found');
  });

  test('/filters lists networks A to Z, and "not known" only when there is one (AC-53)', async () => {
    const filters = await get<SchemaFilters>('/filters');
    expect(filters.networks.map(({ slug }) => slug)).toEqual(['n1', 'n2', 'n3']);
    expect(filters.hasUnknownNetwork).toBe(false);
    expect(filters.connectorTypes.at(-1)?.code).toBe('OTHER');
    await owner.query("UPDATE station_record SET network_id = NULL WHERE source_ref = 'T1'");
    expect((await get<SchemaFilters>('/filters')).hasUnknownNetwork).toBe(true);
    expect((await find(at(0), 10, { networks: ['unknown'] })).ids).toBe('T1');
  });

  test('/networks counts by area, own list only, also for a second state (AC-54)', async () => {
    const page = await get<SchemaNetworksPage>('/networks');
    expect(page.areas.map(({ slug, status }) => [slug, status])).toEqual([
      ['test-city', 'verified'],
      ['test-highway', 'partly_covered'],
    ]);
    expect(page.networks.map((n) => [n.slug, n.stationCount, n.hasLiveStatus])).toEqual([
      ['n1', 3, false],
      ['n2', 3, false],
    ]);
    await addReference(owner, 'growth', today);
    // The API holds states and areas for a minute, so a new process stands in for waiting.
    await app.close();
    app = buildApp({ pool: api.pool, log: false, today: () => today });
    const both = await get<SchemaNetworksPage>('/networks');
    expect(both.areas.map(({ state }) => state.slug)).toContain('test-state-2');
    expect(both.networks[0]).toMatchObject({ slug: 'n1', stationCount: 4 });
  });

  test('/stations/{stationId} ignores case', async () => {
    const station = await get<SchemaStationDetail>('/stations/{stationId}', '/stations/t1');
    expect(station).toMatchObject({ id: 'T1', findingNote: 'Basement 2, ask security' });
    expect(station.network?.phone).toBe('1800 000 0001');
  });

  test('a hidden station gets the same answer as one that never existed', async () => {
    await owner.query(`UPDATE station SET hidden_at = now(), hidden_reason = 'x'
      WHERE public_id = 'T5'`);
    // Hidden, removed, in an area that is not covered, and never existed.
    const answers = await Promise.all(
      ['T5', 'T6', 'T10', 'NONE'].map((id) =>
        get<Failure>('/stations/{stationId}', `/stations/${id}`, 404),
      ),
    );
    const bodies = answers.map(({ error }) => ({ ...error, requestId: '' }));
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    expect(bodies[0]!.code).toBe('station_not_listed');
  });

  test('/about-data and /health', async () => {
    expect(await get('/about-data')).toMatchObject({ listUpdatedOn: '2026-12-17' });
    expect(await get('/health')).toEqual({ status: 'ok' });
  });
});

describe('daily totals', () => {
  const search = (origin: SchemaSearchRequest['origin'], radius: 5 | 10 | 25 | 50 | null, n = 1) =>
    Promise.all(Array.from({ length: n }, () => find(origin, radius, {}, 'new')));

  test('are kept by the area of the search point, and only for new searches (AC-36, AC-66, AC-91)', async () => {
    await search(at(0), 10, 20);
    await find(at(0), 25, {}, 'refine');
    await search(at(0.3), 5);
    await search(at(0.6), 25);
    await search(at(-1), 50);
    await search(at(3), 50);
    await search(area('test-city'), null, 2);
    await search(area('rest'), null);
    await post('/events', { type: 'station_opened' }, 204);
    await post('/events', { type: 'directions_pressed' }, 204);
    await post('/events', { type: 'directions_pressed' }, 204);
    expect(await savedTotals()).toEqual({
      'area_opened rest:test-state': 1,
      'area_opened test-city': 2,
      'directions_pressed all': 2,
      'search outside': 1,
      'search rest:test-state': 1,
      'search test-city': 20,
      'search test-highway': 1,
      'search test-town': 1,
      'search_no_results outside': 1,
      'search_no_results test-highway': 1,
      'search_no_results test-town': 1,
      'search_several_networks test-city': 20,
      'station_opened all': 1,
    });
  });

  test('do not count what was refused or not found, except as refused requests', async () => {
    await post('/searches', { ...searchFrom(at(0), 10), intent: 'other' }, 400);
    await post('/searches', searchFrom(place('no-place'), 10, {}, 'new'), 404);
    for (let i = 0; i < 58; i += 1) {
      await app.inject({ method: 'POST', url: `${base}/searches`, payload: {} });
    }
    for (let i = 0; i < 25; i += 1) {
      await post('/searches', searchFrom(at(0), 10, {}, 'new'), 429);
    }
    expect(await savedTotals()).toEqual({ 'request_refused all': 25 });
  });

  test('that cannot be saved do not spoil a search', async () => {
    await owner.query('REVOKE INSERT ON daily_total FROM evmarg_api');
    try {
      expect((await find(at(0), 5, {}, 'new')).ids).toBe('T1 T2');
      expect(await savedTotals()).toEqual({});
      const line = lines.map((text) => JSON.parse(text)).find(({ lost }) => lost !== undefined);
      expect(line).toMatchObject({ msg: 'totals_not_saved', code: '42501' });
      expect(line.lost).toBeGreaterThan(0);
    } finally {
      await owner.query('GRANT INSERT ON daily_total TO evmarg_api');
    }
  });

  test('that wait for a locked row do not hold up the stop, and the log says how many', async () => {
    await find(at(0), 5, {}, 'new');
    await savedTotals();
    lines.length = 0;
    app = buildApp({
      pool: api.pool,
      today: () => today,
      log: { write: (line) => void lines.push(line) },
    });
    const other = await owner.connect();
    try {
      await other.query('BEGIN; UPDATE daily_total SET count = count');
      await search(at(0), 5, 3);
      const started = performance.now();
      await app.close();
      expect(performance.now() - started).toBeLessThan(5_000);
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
    // Each of these searches adds two totals: the search, and that it found several networks.
    expect(lines.map((text) => JSON.parse(text))).toMatchObject([
      { msg: 'totals_not_saved', type: 'stopping', lost: 6 },
    ]);
  });
});

test('positions, places and addresses are in no table and no log line (AC-37)', async () => {
  const headers = { 'x-forwarded-for': '203.0.113.77' };
  const send = (path: string, payload: object) =>
    app.inject({ method: 'POST', url: base + path, headers, payload });
  await send('/searches', searchFrom(at(0.012345, 0.023456), 10, {}, 'new'));
  await send('/searches', searchFrom(place('test-village'), 25, {}, 'new'));
  await send('/searches', searchFrom(place('zzunknownplace'), 25, {}, 'new'));
  await send('/places/search', { text: 'Zzunknownplace' });
  await send('/events', { type: 'station_opened', at: '0.012345' });
  await app.close();

  const { rows: tables } = await owner.query<{ name: string }>(
    `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'`,
  );
  let all = lines.join('');
  for (const { name } of tables) {
    const { rows } = await owner.query<{ text: string }>(`SELECT t::text AS text FROM "${name}" t`);
    all += rows.map(({ text }) => text).join('\n');
  }
  expect(tables.length).toBeGreaterThan(15);
  expect(all).not.toMatch(/0\.012345|0\.023456|203\.0\.113|zzunknownplace/i);
  expect(lines.join('')).not.toMatch(/village/i);
});
