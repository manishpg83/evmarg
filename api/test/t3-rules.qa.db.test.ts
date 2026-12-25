// QA, T3: the section 11 tables, the limits around them, and bad input. Expected values were worked out
// from docs/requirements/requirements.md, not from the code. On one meridian 1 degree of latitude is
// 6371 km x pi / 180 = 111.19492664 km.
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import type { SchemaSearchFilters, SchemaSearchRequest } from '../src/contract/types.ts';
import {
  setAreaStatus,
  saveArea,
  saveState,
  networkForSpelling,
  reassignStations,
} from '../src/db/changes.ts';
import { coveredStates, getFilters, getNetworks, getState, getStation } from '../src/db/lists.ts';
import { searchPlaces } from '../src/db/places.ts';
import { createPool, inTransaction } from '../src/db/pool.ts';
import {
  heldStations,
  saveStation,
  stationsDueForRecheck,
  type HeldStation,
} from '../src/db/records.ts';
import { addReference, loadReference, resetReference } from '../src/db/reference.ts';
import { search } from '../src/db/search.ts';
import { loadStates } from '../src/db/states.ts';
import { addDays, dateInIndia } from '../src/domain/dates.ts';
import type { StationConnector, StationRecord } from '../src/domain/records.ts';
import { testDatabaseUrl } from '../src/env.ts';

const pool = createPool(testDatabaseUrl());
const today = '2026-12-24';
const by = { staffId: 1, reason: 'QA' };
const kmPerDegree = (6371 * Math.PI) / 180;

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

type Filters = Partial<SchemaSearchFilters>;
type Radius = 5 | 10 | 25 | 50 | null;

async function run(origin: SchemaSearchRequest['origin'], radiusKm: Radius, filters: Filters = {}) {
  const { result } = await search(pool, await loadStates(pool), today, {
    intent: 'new',
    origin,
    radiusKm,
    filters: {
      connectorTypes: [],
      networks: [],
      minPowerKw: null,
      hideOutOfService: true,
      includeLightVehicle: false,
      ...filters,
    },
  });
  return { ...result, ids: result.stations.map(({ id }) => id) };
}
const from = (lat: number, radius: Radius, filters?: Filters, lon = 0) =>
  run({ kind: 'device', lat, lon }, radius, filters);
const browse = (area: string, filters?: Filters, state = 'test-state') =>
  run({ kind: 'area', state, area }, null, filters);

/** What was held, as a record that can be saved again. */
function recordOf(held: HeldStation): StationRecord {
  const copy: Partial<HeldStation> = { ...held };
  delete copy.hidden;
  delete copy.recordId;
  return copy as StationRecord;
}

const plug = (type: string, powerKw: number | null, quantity = 1): StationConnector => ({
  type,
  powerKw,
  quantity,
  typeAsSupplied: null,
});

/** Saves an own-list station: a copy of T1 with other values. */
async function put(id: string, changes: Partial<StationRecord>, daysAgo = 1): Promise<void> {
  await inTransaction(pool, async (client) => {
    const t1 = recordOf((await heldStations(client, 'own')).find((held) => held.id === 'T1')!);
    const on = addDays(today, -daysAgo);
    await saveStation(client, by, 'own', {
      ...t1,
      id,
      sourceRef: id,
      name: `Station ${id}`,
      confirmedOn: on,
      check: { ...t1.check!, checkedOn: on, reviewedOn: on },
      ...changes,
    });
  });
}
/** Leaves only what a test adds. put() needs T1 to copy, so it is moved far away instead of deleted. */
const onlyT1Far = async () => {
  await pool.query("DELETE FROM station_record WHERE source_ref <> 'T1'");
  await pool.query("DELETE FROM station WHERE public_id <> 'T1'");
  await pool.query("UPDATE station SET hidden_at = now(), hidden_reason = 'QA'");
};
type Box = [west: number, south: number, east: number, north: number];
/** Opens an area with this shape, so that it really holds the stations a test adds there (BR-5, BR-7). */
const openArea = (state: string, slug: string, name: string, ...boxes: Box[]) =>
  inTransaction(pool, async (client) => {
    const boundary = {
      type: 'MultiPolygon' as const,
      coordinates: boxes.map(([west, south, east, north]) => [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ]),
    };
    if (state !== 'test-state') await saveState(client, by, { slug: state, name: state, boundary });
    const [lon, lat] = boxes[0]!;
    await saveArea(client, by, {
      slug,
      state,
      name,
      type: 'city',
      roadLine: null,
      reference: { name: 'Corner', lat, lon },
      boundary,
    });
    await setAreaStatus(client, by, slug, 'partly_covered');
  });

test('the reference data is the table of section 11', async () => {
  const { rows } = await pool.query(
    `SELECT r.source_ref AS id, r.lat, r.lon, n.name AS network, r.status, src.code AS source,
       $1::date - r.confirmed_on AS days, a.slug AS area,
       (SELECT string_agg(concat_ws(' ', c.type_code, coalesce(c.power_kw::text, '?'), c.quantity),
          ', ' ORDER BY c.type_code) FROM connector c WHERE c.record_id = r.id) AS plugs
     FROM station_record r JOIN network n ON n.id = r.network_id JOIN source src ON src.id = r.source_id
     JOIN station s ON s.id = r.station_id JOIN area a ON a.id = s.area_id
     ORDER BY length(r.source_ref), r.source_ref`,
    [today],
  );
  const row = (
    id: string,
    lat: number,
    network: string,
    plugs: string,
    status: string,
    days: number | null,
    source = 'own',
    area = 'test-city',
  ) => ({ id, lat, lon: 0, network, status, source, days, area, plugs });
  expect(rows).toEqual([
    row('T1', 0.01, 'N1', 'CCS2 50 2, TYPE_2 7 1', 'operational', 10),
    row('T2', 0.04, 'N2', 'TYPE_2 22 2', 'operational', 200),
    row('T3', 0.08, 'N1', 'CCS2 100 1', 'out_of_service', 30),
    row('T4', 0.085, 'N3', 'TYPE_2 ? 1', 'unknown', null, 'f1'),
    row('T5', 0.2, 'N2', 'CCS2 150 4', 'operational', 5),
    row('T6', 0.02, 'N1', 'CCS2 50 1', 'removed', 5),
    row('T7', 0.027, 'N3', 'LECCS 3.3 2', 'operational', 5),
    row('T8', 0.06, 'N2', 'OTHER 15 1', 'operational', 20),
    row('T9', 0.42, 'N1', 'CCS2 60 2', 'operational', 15, 'own', 'test-highway'),
    row('T10', -1, 'N2', 'CCS2 60 1', 'operational', 15, 'own', 'test-town'),
  ]);
});

describe('expected results of section 11', () => {
  test.each<[string, Radius, Filters, string[], number, number]>([
    ['10 km, first setting', 10, {}, ['T1', 'T2', 'T8', 'T4'], 1, 0],
    [
      '10 km, out of service',
      10,
      { hideOutOfService: false },
      ['T1', 'T2', 'T8', 'T3', 'T4'],
      1,
      0,
    ],
    ['10 km, light', 10, { includeLightVehicle: true }, ['T1', 'T7', 'T2', 'T8', 'T4'], 0, 0],
    ['5 km', 5, {}, ['T1', 'T2'], 1, 0],
    ['25 km', 25, {}, ['T1', 'T2', 'T8', 'T4', 'T5'], 1, 0],
    ['50 km', 50, {}, ['T1', 'T2', 'T8', 'T4', 'T5', 'T9'], 1, 0],
    ['Type 2, 22 kW', 10, { connectorTypes: ['TYPE_2'], minPowerKw: 22 }, ['T2'], 0, 1],
    ['CCS2, 100 kW', 25, { connectorTypes: ['CCS2'], minPowerKw: 100 }, ['T5'], 0, 0],
    ['N2', 10, { networks: ['n2'] }, ['T2', 'T8'], 0, 0],
    ['N1 and N3', 25, { networks: ['n1', 'n3'] }, ['T1', 'T4'], 1, 0],
  ])('%s', async (_name, radius, filters, ids, light, unknownPower) => {
    const answer = await from(0, radius, filters);
    expect(answer.ids).toEqual(ids);
    expect(answer.omitted).toMatchObject({ lightVehicleOnly: light, unknownPower });
  });

  test('distances, warnings and labels', async () => {
    const { stations } = await from(0, 50, { hideOutOfService: false, includeLightVehicle: true });
    const seen = stations.map((s) => [
      s.id,
      s.distanceKm.toFixed(1),
      s.outOfDate,
      s.vehicleFit,
      s.uncheckedSource?.name ?? null,
      s.live.state,
    ]);
    expect(seen).toEqual([
      ['T1', '1.1', false, 'car', null, 'none'],
      ['T7', '3.0', false, 'light_only', null, 'none'],
      ['T2', '4.4', true, 'car', null, 'none'],
      ['T8', '6.7', false, 'unclear', null, 'none'],
      ['T3', '8.9', false, 'car', null, 'none'],
      ['T4', '9.5', true, 'car', 'F1', 'none'],
      ['T5', '22.2', false, 'car', null, 'none'],
      ['T9', '46.7', false, 'car', null, 'none'],
    ]);
  });

  test('B2, B3, B4, B5, B7', async () => {
    const state = await getState(pool, await loadStates(pool), today, 'test-state');
    expect(state.areas.map((a) => [a.name, a.status, a.stationCount, a.networkCount])).toEqual([
      ['Test City', 'verified', 5, 2],
      ['Test Town', 'not_covered', null, null],
      ['Test Highway', 'partly_covered', 1, 1],
    ]);
    const city = await browse('test-city');
    expect([city.ids, city.omitted.lightVehicleOnly, city.coverage.case]).toEqual([
      ['T1', 'T2', 'T8', 'T4', 'T5'],
      1,
      'none',
    ]);
    const highway = await browse('test-highway');
    expect(highway.stations[0]?.distanceKm.toFixed(1)).toBe('18.9');
    expect([highway.ids, highway.coverage.case]).toEqual([['T9'], 'partly_covered']);
    const town = await browse('test-town');
    expect([town.ids, town.coverage.case]).toEqual([[], 'area_not_covered']);
    await inTransaction(pool, (c) => setAreaStatus(c, by, 'test-town', 'partly_covered'));
    const opened = await browse('test-town');
    expect([opened.ids, opened.coverage.case]).toEqual([['T10'], 'partly_covered']);
  });

  test.each<[string, number, Radius, string[], string]>([
    ['O1', 0.3, 25, ['T5 11.1', 'T9 13.3', 'T4 23.9'], 'partly_covered'],
    ['O2', 0.6, 25, ['T9 20.0'], 'outside_areas'],
    ['O3', 0.6, 10, [], 'outside_areas'],
    ['O4', -1, 50, [], 'state_part_not_covered'],
    ['O5', 3, 50, [], 'state_not_covered'],
    ['O6', 0.85, 50, ['T9 47.8'], 'outside_areas'],
    ['O7', 0, 10, ['T1 1.1', 'T2 4.4', 'T8 6.7', 'T4 9.5'], 'none'],
  ])('%s', async (_case, lat, radius, expected, coverage) => {
    const answer = await from(lat, radius);
    expect(answer.stations.map((s) => `${s.id} ${s.distanceKm.toFixed(1)}`)).toEqual(expected);
    expect(answer.coverage.case).toBe(coverage);
  });
});

describe('distance limits (AC-2, BR-1) and order (AC-4)', () => {
  test.each<[5 | 10 | 25 | 50]>([[5], [10], [25], [50]])(
    'the unrounded distance decides at %d km, not the one shown',
    async (radius) => {
      await onlyT1Far();
      const lat = (km: number) => -1 + km / kmPerDegree;
      // Test Town, made longer to the north: 50.04 km from its centre is latitude -0.54998.
      await openArea('test-state', 'test-town', 'Test Town', [-0.05, -1.05, 0.05, -0.5]);
      // 1 cm inside, 1 cm outside, and 40 m outside, which is still shown as the radius itself.
      await put('INSIDE', { lat: lat(radius - 0.00001), area: 'test-town' });
      await put('OUTSIDE', { lat: lat(radius + 0.00001), area: 'test-town' });
      await put('ROUNDED', { lat: lat(radius + 0.04), area: 'test-town' });
      expect((await from(-1, radius)).ids).toEqual(['INSIDE']);
    },
  );

  test('it is also right east and west, and at a high latitude', async () => {
    await onlyT1Far();
    // At latitude 60, 1 degree of longitude is close to half as long.
    const lon = (km: number) =>
      (2 * Math.asin(Math.sin(km / 6371 / 2) / Math.cos(Math.PI / 3)) * 180) / Math.PI;
    // Two parts, with the start of the search between them. From outside every area, stations up to
    // 50 km away are read, so only the radius itself can leave out E-OUT.
    const parts: Box[] = [
      [0.1, 59.9, 0.2, 60.1],
      [-0.2, 59.9, -0.1, 60.1],
    ];
    await openArea('north-state', 'north-city', 'North City', ...parts);
    await put('E-IN', { lat: 60, lon: lon(9.9999), area: 'north-city' });
    await put('W-IN', { lat: 60, lon: -lon(9.9998), area: 'north-city' });
    await put('E-OUT', { lat: 60, lon: lon(10.0001), area: 'north-city' });
    expect((await from(60, 10)).ids).toEqual(['W-IN', 'E-IN']);
  });

  test('equal distances go A to Z without looking at capitals', async () => {
    await onlyT1Far();
    await put('Z1', { name: 'beta' });
    await put('Z2', { name: 'Alpha' });
    await put('Z3', { name: 'Gamma' });
    await put('Z4', { name: 'alpha two' });
    expect((await from(0, 5)).stations.map(({ name }) => name)).toEqual([
      'Alpha',
      'alpha two',
      'beta',
      'Gamma',
    ]);
  });
});

describe('filters (AC-13 to AC-17, AC-47, AC-49)', () => {
  test('a type filter needs one of the chosen types', async () => {
    expect((await from(0, 10, { connectorTypes: ['TYPE_2'] })).ids).toEqual(['T1', 'T2', 'T4']);
    expect((await from(0, 10, { connectorTypes: ['OTHER', 'CCS2'] })).ids).toEqual(['T1', 'T8']);
    expect((await from(0, 10, { connectorTypes: ['CHADEMO'] })).ids).toEqual([]);
  });

  test.each<[7 | 22 | 50 | 100, string[]]>([
    [7, ['P7', 'P22', 'P50', 'P100']],
    [22, ['P22', 'P50', 'P100']],
    [50, ['P50', 'P100']],
    [100, ['P100']],
  ])('%d kW or more includes exactly that power, and not just below it', async (min, ids) => {
    await onlyT1Far();
    let step = 0;
    for (const power of [7, 22, 50, 100]) {
      step += 1;
      await put(`P${power}`, { lat: step / 1000, connectors: [plug('CCS2', power)] });
      await put(`U${power}`, { lat: step / 1000, connectors: [plug('CCS2', power - 0.01)] });
    }
    const expected = ids.flatMap((id) => {
      const next = { P7: 'U22', P22: 'U50', P50: 'U100', P100: null }[id];
      return next && min < 100 ? [id, next] : [id];
    });
    expect(new Set((await from(0, 5, { minPowerKw: min })).ids)).toEqual(new Set(expected));
  });

  test('the example of AC-15, and what AC-17 counts', async () => {
    await onlyT1Far();
    const type2: Filters = { connectorTypes: ['TYPE_2'], minPowerKw: 22 };
    await put('EXAMPLE', { connectors: [plug('CCS2', 50), plug('TYPE_2', 7)] });
    expect((await from(0, 5, type2)).ids).toEqual([]);
    expect((await from(0, 5, type2)).omitted.unknownPower).toBe(0);
    // Unknown power on the chosen type: counted once, however many such connectors it has.
    await put('BLANK', { connectors: [plug('TYPE_2', null), plug('TYPE_2', null)] });
    // Unknown power on another type cannot meet the filter.
    await put('OTHER-BLANK', { connectors: [plug('TYPE_2', 7), plug('CCS2', null)] });
    // One known connector is enough, so it is shown and not counted.
    await put('BOTH', { connectors: [plug('TYPE_2', null), plug('TYPE_2', 22)] });
    // Another network, and out of service: they fail another filter, so not for unknown power.
    await put('N2', { network: 'n2', connectors: [plug('TYPE_2', null)] });
    await put('BROKEN', { status: 'out_of_service', connectors: [plug('TYPE_2', null)] });
    const answer = await from(0, 5, { ...type2, networks: ['n1'] });
    expect(answer.ids).toEqual(['BOTH']);
    expect(answer.omitted).toEqual({ lightVehicleOnly: 0, outOfService: 1, unknownPower: 1 });
    // Without a minimum power, unknown power leaves nothing out.
    expect((await from(0, 5, { connectorTypes: ['TYPE_2'] })).omitted.unknownPower).toBe(0);
  });

  test.each<[string, StationConnector[], string]>([
    ['light and car', [plug('LECCS', 3), plug('TYPE_2', 7)], 'car'],
    ['light and other', [plug('LECCS', 3), plug('OTHER', null)], 'unclear'],
    [
      'all three light types',
      [plug('LECCS', 3), plug('TYPE_6', 3), plug('SOCKET_3_PIN', 3)],
      'light_only',
    ],
    ['other', [plug('OTHER', 15)], 'unclear'],
    ['Bharat DC-001', [plug('BHARAT_DC_001', 15)], 'car'],
    ['Bharat AC-001', [plug('BHARAT_AC_001', 3.3)], 'car'],
    ['CHAdeMO', [plug('CHADEMO', 50)], 'car'],
  ])('BR-15: %s', async (_name, connectors, fit) => {
    await onlyT1Far();
    await put('FIT', { connectors });
    const shown = await from(0, 5, { includeLightVehicle: true });
    expect(shown.stations.map(({ vehicleFit }) => vehicleFit)).toEqual([fit]);
    const first = await from(0, 5);
    expect(first.ids).toEqual(fit === 'light_only' ? [] : ['FIT']);
    expect(first.omitted.lightVehicleOnly).toBe(fit === 'light_only' ? 1 : 0);
  });
});

describe('networks (AC-50, AC-53, AC-57)', () => {
  test('the list holds networks with a visible station only, in order, and "not known"', async () => {
    const names = async () => (await getFilters(pool, today)).networks.map(({ name }) => name);
    expect(await names()).toEqual(['N1', 'N2', 'N3']);
    // T7 is light vehicle only but visible, so N3 stays when F1 goes. Hide T7 too and N3 goes.
    await pool.query("UPDATE source SET display = 'not_shown' WHERE code = 'f1'");
    expect(await names()).toEqual(['N1', 'N2', 'N3']);
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE public_id = 'T7'",
    );
    expect(await names()).toEqual(['N1', 'N2']);
    await inTransaction(pool, (c) => networkForSpelling(c, by, 'aardvark'));
    await put('A1', { network: 'aardvark' });
    await put('NONE', { network: null, networkAsSupplied: null });
    expect(await names()).toEqual(['aardvark', 'N1', 'N2']);
    expect((await getFilters(pool, today)).hasUnknownNetwork).toBe(true);
    expect((await from(0, 5, { networks: ['unknown'] })).ids).toEqual(['NONE']);
    expect((await from(0, 5, { networks: ['unknown', 'aardvark'] })).ids).toEqual(['A1', 'NONE']);
  });

  test('two networks and "not known" at one address stay three results', async () => {
    await onlyT1Far();
    await put('X1', { network: 'n1' });
    await put('X2', { network: 'n2' });
    await put('X3', { network: null });
    const { stations, networkCount } = await from(0, 5);
    expect(stations.map(({ network }) => network?.name ?? null)).toEqual(['N1', 'N2', null]);
    expect(networkCount).toBe(2);
  });
});

describe('visibility (BR-5): what is not visible appears nowhere', () => {
  test.each([
    ['hidden', "UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE public_id = 'T9'"],
    ['private', "UPDATE station_record SET access = 'private' WHERE source_ref = 'T9'"],
    ['removed', "UPDATE station_record SET status = 'removed' WHERE source_ref = 'T9'"],
    ['own list off', "UPDATE source SET display = 'not_shown' WHERE kind = 'own'"],
    [
      '366 days',
      `WITH old AS (UPDATE station_record SET confirmed_on = '2025-12-23' WHERE source_ref = 'T9' RETURNING id)
       UPDATE station_check SET checked_on = '2025-12-23' WHERE record_id IN (SELECT id FROM old)`,
    ],
  ])('T9 %s', async (name, sql) => {
    await pool.query(sql);
    // T5 is 44.5 km from latitude 0.6 and still opens the search (AC-101). Without our own list only
    // T4 is left, 57.3 km away, so the answer is AC-102.
    const outside = await from(0.6, 25);
    expect(outside.ids).toEqual([]);
    expect(outside.coverage.case).toBe(
      name === 'own list off' ? 'state_part_not_covered' : 'outside_areas',
    );
    expect((await browse('test-highway')).ids).toEqual([]);
    await expect(getStation(pool, today, 'T9')).rejects.toThrow('station_not_listed');
    const { networks } = await getNetworks(pool, await loadStates(pool), today);
    expect(networks.flatMap(({ byArea }) => byArea).some((a) => a.area === 'test-highway')).toBe(
      false,
    );
  });

  test.each([
    [149, false, true, false],
    [150, true, true, false],
    [180, true, true, false],
    [181, true, true, true],
    [365, true, true, true],
    [366, true, false, false],
  ])('V8 to V13: checked %d days ago', async (days, due, visible, warning) => {
    await put('V', { lat: 0.001 }, days);
    expect((await stationsDueForRecheck(pool, today)).some(({ id }) => id === 'V')).toBe(due);
    const found = (await from(0, 5)).stations.find(({ id }) => id === 'V');
    expect(found !== undefined).toBe(visible);
    if (visible) expect(found?.outOfDate).toBe(warning);
  });
});

describe('dates in India (BR-20)', () => {
  test.each([
    ['2026-12-24T18:29:59.999Z', '2026-12-24'],
    ['2026-12-24T18:30:00.000Z', '2026-12-25'],
    ['2026-12-31T18:30:00.000Z', '2027-01-01'],
    ['2028-02-28T18:30:00.000Z', '2028-02-29'],
    ['2026-12-24T00:00:00.000Z', '2026-12-24'],
  ])('%s is %s', (moment, day) => {
    expect(dateInIndia(new Date(moment))).toBe(day);
  });

  test('a station disappears at midnight in India, not in UTC', async () => {
    await put('LAST', { lat: 0.001 }, 365);
    const at = async (moment: string) =>
      (
        await pool.query(
          'SELECT 1 FROM visible_station($1::date) v JOIN station s ON s.id = v.station_id WHERE s.public_id = $2',
          [dateInIndia(new Date(moment)), 'LAST'],
        )
      ).rowCount;
    expect(await at('2026-12-24T18:29:59Z')).toBe(1);
    expect(await at('2026-12-24T18:30:00Z')).toBe(0);
  });
});

describe('coverage at the edges (AC-100 to AC-103, BR-19)', () => {
  test.each<[string, number, number, string, string | null]>([
    ['south edge of the city', -0.05, 0, 'none', 'Test City'],
    ['corner of the city', -0.05, 0.05, 'none', 'Test City'],
    ['edge that city and highway share', 0.25, 0, 'none', 'Test City'],
    ['just above it', 0.2500001, 0, 'partly_covered', 'Test Highway'],
    ['north edge of the highway', 0.45, 0, 'partly_covered', 'Test Highway'],
    ['just past it', 0.4500001, 0, 'outside_areas', null],
    ['just east of the city', 0, 0.0500001, 'outside_areas', null],
  ])('%s', async (_name, lat, lon, coverage, area) => {
    const answer = await from(lat, 5, {}, lon);
    expect([answer.coverage.case, answer.coverage.area?.name ?? null]).toEqual([coverage, area]);
  });

  test('the 50 km limit is unrounded and does not depend on radius or filters', async () => {
    const edge = 0.42 + 50 / kmPerDegree; // about 0.86967, outside the state
    for (const radius of [5, 50] as const) {
      expect((await from(edge - 1e-7, radius)).coverage.case).toBe('outside_areas');
      expect((await from(edge + 1e-7, radius)).coverage.case).toBe('state_not_covered');
    }
    const filtered = await from(edge - 1e-7, 50, { networks: ['n2'], minPowerKw: 100 });
    expect([filtered.coverage.case, filtered.ids]).toEqual(['outside_areas', []]);
  });

  test('inside and outside the state, with no station within 50 km', async () => {
    const inside = await from(-2, 50);
    expect([inside.coverage.case, inside.coverage.state?.name]).toEqual([
      'state_part_not_covered',
      'Test State',
    ]);
    expect((await from(-2.0001, 50)).coverage).toEqual({
      case: 'state_not_covered',
      state: null,
      area: null,
    });
  });

  test('a station that is not visible does not open the search', async () => {
    // T10 is 0 km away but in an area that is Not yet covered.
    expect((await from(-1, 50)).coverage.case).toBe('state_part_not_covered');
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE public_id <> 'T10'",
    );
    await pool.query("UPDATE source SET display = 'not_shown' WHERE code = 'f1'");
    expect((await from(0.6, 50)).coverage.case).toBe('state_part_not_covered');
  });

  test('a light vehicle or broken station nearby does open it, because it is visible', async () => {
    await pool.query("UPDATE station_record SET status = 'out_of_service' WHERE source_ref = 'T9'");
    const answer = await from(0.85, 50);
    expect([answer.coverage.case, answer.ids, answer.omitted.outOfService]).toEqual([
      'outside_areas',
      [],
      1,
    ]);
  });

  test('in an overlap the covered city wins over the highway, whichever was added first', async () => {
    const [west, south, east, north] = [-0.05, 0.4, 0.05, 0.44];
    await inTransaction(pool, async (client) => {
      await saveArea(client, by, {
        slug: 'late-city',
        state: 'test-state',
        name: 'Late City',
        type: 'city',
        roadLine: null,
        reference: { name: 'Centre', lat: 0.42, lon: 0 },
        boundary: {
          type: 'Polygon',
          coordinates: [
            [
              [west, south],
              [east, south],
              [east, north],
              [west, north],
              [west, south],
            ],
          ],
        },
      });
    });
    expect((await from(0.42, 5)).coverage.area?.name).toBe('Test Highway');
    expect((await browse('test-highway')).ids).toEqual(['T9']);
    await inTransaction(pool, (c) => setAreaStatus(c, by, 'late-city', 'partly_covered'));
    expect((await from(0.42, 5)).coverage.area?.name).toBe('Late City');
    expect((await browse('late-city')).ids).toEqual(['T9']);
    expect((await browse('test-highway')).ids).toEqual([]);
  });
});

test('a station that no area holds any more is not visible (BR-5: "in a covered area")', async () => {
  // Test City now ends at latitude 0.15, so T5 at 0.2 is in no area. Refusing the change is also right.
  const [west, south, east, north] = [-0.05, -0.05, 0.05, 0.15];
  await inTransaction(pool, async (client) => {
    await saveArea(client, by, {
      slug: 'test-city',
      state: 'test-state',
      name: 'Test City',
      type: 'city',
      roadLine: null,
      reference: { name: 'City centre', lat: 0, lon: 0 },
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [west, south],
            [east, south],
            [east, north],
            [west, north],
            [west, south],
          ],
        ],
      },
    });
    await reassignStations(client, by);
  }).catch(() => undefined);
  const covered = (await from(0.2, 5)).coverage.case === 'none';
  expect((await from(0, 25)).ids.includes('T5')).toBe(covered);
});

describe('growth (AC-88, AC-90, AC-104)', () => {
  test('a second state changes nothing in the first', async () => {
    const before = await from(0, 10);
    await addReference(pool, 'growth', today);
    expect(await from(0, 10)).toEqual(before);
    const there = await from(5.1, 10);
    expect(
      there.stations.map((s) => `${s.id} ${s.distanceKm.toFixed(1)} ${s.network?.name}`),
    ).toEqual(['S2-1 1.1 N1']);
    expect((await browse('test-city-2', {}, 'test-state-2')).ids).toEqual(['S2-1']);
    expect(coveredStates(await loadStates(pool)).map(({ name }) => name)).toEqual([
      'Test State',
      'Test State 2',
    ]);
  });

  test('U1, U2, U4 and one source ID in two sources', async () => {
    const own = await heldStations(pool, 'own');
    await addReference(pool, 'second-source', today);
    await inTransaction(pool, async (client) => {
      const [f2] = await heldStations(client, 'f2');
      const record = recordOf(f2!);
      // The same source ID as our T1, in another source: a different record.
      await saveStation(client, by, 'f2', { ...record, id: 'F2-T1', sourceRef: 'T1' });
    });
    expect(await heldStations(pool, 'own')).toEqual(own);
    expect((await heldStations(pool, 'f2')).map(({ sourceRef }) => sourceRef).sort()).toEqual([
      'F2-1',
      'T1',
    ]);
    expect((await from(0, 10)).ids).toEqual(['T1', 'T2', 'T8', 'T4']);
    await pool.query("UPDATE source SET display = 'not_shown' WHERE code = 'f1'");
    expect((await from(0, 10)).ids).toEqual(['T1', 'T2', 'T8']);
  });
});

describe('bad and extreme input', () => {
  test.each([
    "'; DROP TABLE place; --",
    "test' OR '1'='1",
    '%',
    '%%%',
    '___',
    '\\',
    "\\'",
    '$1',
    'test\u0000town',
    '\ud800\ud800\ud800',
    '😀😀😀',
    ' \u200b ',
    'x'.repeat(80),
    '=test',
    '+test',
    '-test',
    'NULL',
    '٣٣٣',
  ])('place search survives %j', async (text) => {
    const found = await searchPlaces(pool, await loadStates(pool), text);
    expect(found.length).toBeLessThanOrEqual(5);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM place');
    expect(rows[0].n).toBe(2);
  });

  test('hostile station IDs, places, networks and connector codes match nothing', async () => {
    const bad = "x' OR '1'='1";
    await expect(getStation(pool, today, bad)).rejects.toThrow('station_not_listed');
    await expect(run({ kind: 'place', placeId: bad }, 10)).rejects.toThrow('place_not_found');
    await expect(browse(bad)).rejects.toThrow('area_not_found');
    expect((await from(0, 50, { networks: [bad] })).ids).toEqual([]);
    expect((await from(0, 50, { connectorTypes: [bad] })).ids).toEqual([]);
  });

  test.each([
    [90, 0],
    [-90, 0],
    [90, 180],
    [0, 180],
    [0, -180],
    [89.9999, 179.9999],
    [-0, -0],
  ])('a search from %d, %d answers', async (lat, lon) => {
    expect((await from(lat, 50, {}, lon)).total).toBeGreaterThanOrEqual(0);
  });

  test('a station across the date line is found', async () => {
    await onlyT1Far();
    await openArea('line-state', 'line-city', 'Line City', [-180, -0.1, -179.9, 0.1]);
    await put('DATE-LINE', { lat: 0, lon: -179.99, area: 'line-city' });
    expect((await from(0, 5, {}, 179.99)).ids).toEqual(['DATE-LINE']);
  });

  test.each<[string, Partial<StationRecord>]>([
    ['power 0', { connectors: [plug('CCS2', 0)] }],
    ['power below 0', { connectors: [plug('CCS2', -1)] }],
    ['power 1000.01', { connectors: [plug('CCS2', 1000.01)] }],
    ['power NaN', { connectors: [plug('CCS2', NaN)] }],
    ['no connector', { connectors: [] }],
    ['unknown connector type', { connectors: [plug('NOPE', 1)] }],
    ['latitude 91', { lat: 91 }],
    ['latitude NaN', { lat: NaN }],
    ['longitude NaN', { lon: NaN }],
    ['empty name', { name: '' }],
    ['note of 121 characters', { findingNote: 'x'.repeat(121) }],
    ['unknown status', { status: 'closed' as never }],
  ])('saving a station with %s is refused and changes nothing', async (_name, wrong) => {
    await expect(put('BAD', wrong)).rejects.toThrow();
    const { rows } = await pool.query("SELECT 1 FROM station WHERE public_id = 'BAD'");
    expect(rows).toEqual([]);
  });

  test('1000 kW and a note of 120 characters are accepted', async () => {
    await put('GOOD', { connectors: [plug('CCS2', 1000)], findingNote: 'é'.repeat(120) });
    expect((await getStation(pool, today, 'good')).findingNote).toHaveLength(120);
  });
});

describe('two maintainers at once', () => {
  test('two changes to one station: both are applied in turn and the log is unbroken', async () => {
    const rename = (name: string) =>
      inTransaction(pool, async (client) => {
        const t1 = recordOf((await heldStations(client, 'own')).find((held) => held.id === 'T1')!);
        await saveStation(client, by, 'own', { ...t1, name });
      });
    await Promise.all(Array.from({ length: 8 }, (_, i) => rename(`Name ${i}`)));
    const { rows } = await pool.query(
      `SELECT old_value, new_value FROM audit_log
       WHERE entity_id = 'T1' AND field = 'name' AND reason = 'QA' ORDER BY id`,
    );
    expect(rows).toHaveLength(8);
    for (let i = 1; i < rows.length; i += 1) expect(rows[i].old_value).toBe(rows[i - 1].new_value);
  });

  test('one adds the station that the other adds: one row, no database error', async () => {
    const results = await Promise.allSettled([put('SAME', {}), put('SAME', {})]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM station WHERE public_id = 'SAME'",
    );
    expect(rows[0].n).toBe(1);
  });

  test('an area opens while a station is added in the part that overlaps', async () => {
    await Promise.all([
      inTransaction(pool, (c) => setAreaStatus(c, by, 'test-town', 'partly_covered')),
      put('NEW-TOWN', { lat: -1.01, area: 'test-town' }),
    ]);
    expect((await browse('test-town')).ids).toEqual(['T10', 'NEW-TOWN']);
  });
});

describe('the loader refuses a database with anything it did not load', () => {
  const refused = () => expect(loadReference(pool, today)).rejects.toThrow('Use an empty database');

  test('it loads again over its own data', async () => {
    await expect(loadReference(pool, today)).resolves.toBeUndefined();
  });

  test('a station that somebody added is not deleted', async () => {
    await put('REAL-1', {});
    await refused();
    const { rows } = await pool.query("SELECT 1 FROM station WHERE public_id = 'REAL-1'");
    expect(rows).toHaveLength(1);
  });

  test('a member of staff that somebody added is not deleted', async () => {
    await pool.query(
      "INSERT INTO staff (code, name, is_maintainer) VALUES ('REAL', 'Someone', true)",
    );
    await refused();
  });
});
