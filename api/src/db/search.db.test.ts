// The tables of section 11 of the requirements, on the reference data. Every answer is also checked
// against its schema in the contract.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import addFormats from 'ajv-formats';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import type { SchemaSearchFilters, SchemaSearchRequest } from '../contract/types.ts';
import { addDays, dateInIndia } from '../domain/dates.ts';
import { testDatabaseUrl } from '../env.ts';
import { setAreaStatus } from './changes.ts';
import {
  coveredStates,
  getAboutData,
  getFilters,
  getNetworks,
  getSettings,
  getState,
  getStation,
} from './lists.ts';
import { replacePlaces, searchPlaces, type PlaceInput } from './places.ts';
import { createPool, inTransaction, type Db } from './pool.ts';
import { heldStations, saveStation } from './records.ts';
import { addReference, loadReference, resetReference } from './reference.ts';
import { search } from './search.ts';
import { createStatesCache, loadStates } from './states.ts';
import { addTotals } from './totals.ts';

const pool = createPool(testDatabaseUrl());
const today = '2026-12-23';
const by = { staffId: 1, reason: 'Test' };

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

const contract = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../contract/openapi.json'), 'utf8'),
) as { components: { schemas: Record<string, unknown> } };
const ajv = addFormats.default(new Ajv2020({ strict: false, allErrors: true }));
ajv.addSchema(contract, 'contract');

function fits<T>(name: string, answer: T): T {
  const validate = ajv.getSchema(`contract#/components/schemas/${name}`)!;
  void validate(JSON.parse(JSON.stringify(answer)));
  expect(validate.errors ?? []).toEqual([]);
  return answer;
}

const first: SchemaSearchFilters = {
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: true,
  includeLightVehicle: false,
};

async function ask(
  origin: SchemaSearchRequest['origin'],
  radiusKm: SchemaSearchRequest['radiusKm'],
  filters: Partial<SchemaSearchFilters> = {},
  intent: SchemaSearchRequest['intent'] = 'new',
) {
  const request = { intent, origin, radiusKm, filters: { ...first, ...filters } };
  const { result, totals } = await search(pool, await loadStates(pool), today, request);
  fits('SearchResult', result);
  expect(result.total).toBe(result.stations.length);
  const { lightVehicleOnly, outOfService, unknownPower } = result.omitted;
  return {
    ...result,
    totals,
    ids: result.stations.map(({ id }) => id).join(' '),
    shown: result.stations.map(({ distanceKm }) => distanceKm.toFixed(1)).join(' '),
    leftOut: [lightVehicleOnly, outOfService, unknownPower],
  };
}
const at = (lat: number, lon = 0) => ({ kind: 'device' as const, lat, lon });
const area = (slug: string, state = 'test-state') => ({ kind: 'area' as const, state, area: slug });
const place = (placeId: string) => ({ kind: 'place' as const, placeId });

describe('expected results from the main search point', () => {
  test.each<
    [string, 5 | 10 | 25 | 50, Partial<SchemaSearchFilters>, string, [number, number, number]]
  >([
    ['10 km, first setting', 10, {}, 'T1 T2 T8 T4', [1, 1, 0]],
    ['out-of-service filter off', 10, { hideOutOfService: false }, 'T1 T2 T8 T3 T4', [1, 0, 0]],
    ['light vehicles included', 10, { includeLightVehicle: true }, 'T1 T7 T2 T8 T4', [0, 1, 0]],
    ['5 km', 5, {}, 'T1 T2', [1, 0, 0]],
    ['25 km', 25, {}, 'T1 T2 T8 T4 T5', [1, 1, 0]],
    ['50 km', 50, {}, 'T1 T2 T8 T4 T5 T9', [1, 1, 0]],
    ['Type 2, 22 kW', 10, { connectorTypes: ['TYPE_2'], minPowerKw: 22 }, 'T2', [0, 0, 1]],
    ['CCS2, 100 kW', 25, { connectorTypes: ['CCS2'], minPowerKw: 100 }, 'T5', [0, 1, 0]],
    ['network N2', 10, { networks: ['n2'] }, 'T2 T8', [0, 0, 0]],
    ['networks N1 and N3', 25, { networks: ['n1', 'n3'] }, 'T1 T4', [1, 1, 0]],
    ['a type and network we do not hold', 10, { networks: ['gone'] }, '', [0, 0, 0]],
  ])('%s', async (_name, radius, filters, ids, leftOut) => {
    const answer = await ask(at(0), radius, filters);
    expect(answer.ids).toBe(ids);
    expect(answer.leftOut).toEqual(leftOut);
    expect(answer.coverage.case).toBe('none');
    expect(answer.centre).toBeNull();
  });

  test('each station shows what the table says', async () => {
    const { stations, shown, networkCount } = await ask(at(0), 50, {
      hideOutOfService: false,
      includeLightVehicle: true,
    });
    expect(shown).toBe('1.1 3.0 4.4 6.7 8.9 9.5 22.2 46.7');
    expect(networkCount).toBe(3);
    const byId = Object.fromEntries(stations.map((station) => [station.id, station]));
    expect(byId.T1).toMatchObject({
      network: { slug: 'n1', name: 'N1' },
      connectorTypes: [
        { code: 'CCS2', label: 'CCS2' },
        { code: 'TYPE_2', label: 'Type 2' },
      ],
      maxPowerKw: 50,
      confirmation: { kind: 'in_person', on: '2026-12-13' },
      outOfDate: false,
      uncheckedSource: null,
      road: null,
    });
    expect(byId.T2?.outOfDate).toBe(true);
    expect(byId.T4).toMatchObject({
      maxPowerKw: null,
      status: 'unknown',
      confirmation: { kind: 'source', on: null },
      outOfDate: true,
      uncheckedSource: { name: 'F1' },
    });
    expect(byId.T7?.vehicleFit).toBe('light_only');
    expect(byId.T8?.vehicleFit).toBe('unclear');
    expect(byId.T9?.road).toEqual({ name: 'NH-T', direction: 'towards', towards: 'Test City' });
  });
});

describe('browsing an area (B2 to B7)', () => {
  test('B2: the state page', async () => {
    const answer = await getState(pool, await loadStates(pool), today, 'test-state');
    expect(fits('StateDetail', answer).areas).toEqual([
      {
        slug: 'test-city',
        name: 'Test City',
        type: 'city',
        status: 'verified',
        verifiedOn: '2026-12-14',
        stationCount: 5,
        networkCount: 2,
      },
      {
        slug: 'test-town',
        name: 'Test Town',
        type: 'city',
        status: 'not_covered',
        verifiedOn: null,
        stationCount: null,
        networkCount: null,
      },
      {
        slug: 'test-highway',
        name: 'Test Highway',
        type: 'highway',
        status: 'partly_covered',
        verifiedOn: null,
        stationCount: 1,
        networkCount: 1,
      },
    ]);
  });

  test('B3: Test City', async () => {
    const answer = await ask(area('test-city'), null);
    expect(answer.ids).toBe('T1 T2 T8 T4 T5');
    expect(answer.leftOut).toEqual([1, 1, 0]);
    expect(answer.coverage.case).toBe('none');
    expect(answer.centre).toEqual({ lat: 0, lon: 0, label: 'City centre' });
    expect(answer.totals).toEqual([{ metric: 'area_opened', bucket: 'test-city' }]);
  });

  test('B4: Test Highway', async () => {
    const answer = await ask(area('test-highway'), null);
    expect([answer.ids, answer.shown]).toEqual(['T9', '18.9']);
    expect(answer.coverage).toMatchObject({
      case: 'partly_covered',
      area: { name: 'Test Highway' },
    });
  });

  test('B5: Test Town and the rest of the state hold no stations', async () => {
    const town = await ask(area('test-town'), null);
    expect([town.ids, town.coverage.case]).toEqual(['', 'area_not_covered']);
    expect(town.coverage.area?.name).toBe('Test Town');
    const rest = await ask(area('rest'), null);
    expect([rest.ids, rest.coverage.case, rest.centre]).toEqual(['', 'rest_of_state', null]);
    expect(rest.totals).toEqual([{ metric: 'area_opened', bucket: 'rest:test-state' }]);
  });

  test('B7: Test Town after it is set to Partly covered', async () => {
    await inTransaction(pool, (client) => setAreaStatus(client, by, 'test-town', 'partly_covered'));
    const answer = await ask(area('test-town'), null);
    expect([answer.ids, answer.coverage.case]).toEqual(['T10', 'partly_covered']);
    const { rows } = await pool.query(
      "SELECT * FROM audit_log WHERE entity_id = 'test-town' ORDER BY id DESC LIMIT 1",
    );
    expect(rows[0]).toMatchObject({
      field: 'status',
      old_value: 'not_covered',
      new_value: 'partly_covered',
      staff_id: 1,
      reason: 'Test',
    });
  });

  test('an unknown state, area or place is not found', async () => {
    const code = (origin: SchemaSearchRequest['origin'], radius: 10 | null) =>
      ask(origin, radius).then(
        () => 'found',
        (error: { code: string }) => error.code,
      );
    expect(await code(area('test-city', 'nowhere'), null)).toBe('state_not_found');
    expect(await code(area('nowhere'), null)).toBe('area_not_found');
    expect(await code(place('nowhere'), 10)).toBe('place_not_found');
  });

  test('a state whose areas are all closed is not found, and neither are its places', async () => {
    await inTransaction(pool, async (client) => {
      await setAreaStatus(client, by, 'test-city', 'not_covered');
      await setAreaStatus(client, by, 'test-highway', 'not_covered');
    });
    const states = await loadStates(pool);
    expect(coveredStates(states)).toEqual([]);
    await expect(getState(pool, states, today, 'test-state')).rejects.toThrow('state_not_found');
    await expect(ask(area('rest'), null)).rejects.toThrow('state_not_found');
    await expect(ask(place('test-town'), 10)).rejects.toThrow('place_not_found');
    expect(await searchPlaces(pool, states, 'test')).toEqual([]);
    expect((await ask(at(0), 50)).coverage).toEqual({
      case: 'state_not_covered',
      state: null,
      area: null,
    });
    // Closing an area deletes nothing (AC-109).
    expect(await heldStations(pool, 'own')).toHaveLength(9);
  });
});

describe('outside sources (U1 to U4)', () => {
  test('U1: F1 switched off', async () => {
    await pool.query("UPDATE source SET display = 'not_shown' WHERE code = 'f1'");
    expect((await ask(at(0), 10)).ids).toBe('T1 T2 T8');
    const { networks } = await getFilters(pool, today);
    expect(networks.map(({ slug }) => slug)).toEqual(['n1', 'n2', 'n3']);
    await expect(getStation(pool, today, 'T4')).rejects.toThrow('station_not_listed');
  });

  test('U2 to U4: a second source is stored beside ours and hidden until allowed', async () => {
    const own = await heldStations(pool, 'own');
    await addReference(pool, 'second-source', today);
    expect(await heldStations(pool, 'own')).toEqual(own);
    expect(await heldStations(pool, 'f2')).toMatchObject([
      { id: 'F2-1', sourceRef: 'F2-1', confirmedOn: '2026-12-08', licence: 'Test Licence' },
    ]);
    expect((await ask(at(0), 10)).ids).toBe('T1 T2 T8 T4');
    expect((await getFilters(pool, today)).networks).toHaveLength(3);

    await expect(
      pool.query("UPDATE source SET display = 'shown' WHERE code = 'f2'"),
    ).rejects.toThrow('source_shown_needs_agreement');

    await pool.query(
      "UPDATE source SET display = 'shown', agreement_on = '2026-12-01' WHERE code = 'f2'",
    );
    const answer = await ask(at(0), 10);
    expect([answer.ids, answer.shown]).toEqual(['T1 F2-1 T2 T8 T4', '1.1 3.3 4.4 6.7 9.5']);
    expect(answer.stations[1]?.uncheckedSource?.name).toBe('F2');
    const { areas } = await getState(pool, await loadStates(pool), today, 'test-state');
    expect(areas[0]).toMatchObject({ stationCount: 5, networkCount: 2 });
  });
});

describe('location test (O1 to O9)', () => {
  test.each<[string, number, 10 | 25 | 50, string, string, string, string | null, string]>([
    ['O1', 0.3, 25, 'T5 T9 T4', '11.1 13.3 23.9', 'partly_covered', 'Test State', 'test-highway'],
    ['O2', 0.6, 25, 'T9', '20.0', 'outside_areas', 'Test State', 'rest:test-state'],
    ['O3', 0.6, 10, '', '', 'outside_areas', 'Test State', 'rest:test-state'],
    ['O4', -1, 50, '', '', 'state_part_not_covered', 'Test State', 'test-town'],
    ['O5', 3, 50, '', '', 'state_not_covered', null, 'outside'],
    ['O6', 0.85, 50, 'T9', '47.8', 'outside_areas', null, 'outside'],
    ['O7', 0, 10, 'T1 T2 T8 T4', '1.1 4.4 6.7 9.5', 'none', 'Test State', 'test-city'],
  ])('%s', async (_case, lat, radius, ids, shown, coverage, state, bucket) => {
    const answer = await ask(at(lat), radius);
    expect([answer.ids, answer.shown]).toEqual([ids, shown]);
    expect(answer.coverage.case).toBe(coverage);
    expect(answer.coverage.state?.name ?? null).toBe(state);
    expect(answer.coverage.area === null).toBe(!['none', 'partly_covered'].includes(coverage));
    expect(new Set(answer.totals.map((total) => total.bucket))).toEqual(new Set([bucket]));
    const metrics = answer.totals.map(({ metric }) => metric);
    expect(metrics.includes('search_no_results')).toBe(ids === '');
    expect(metrics.includes('search_several_networks')).toBe(answer.networkCount >= 2);
  });

  test('O8 and O9: a place gives the same answer as its position, with its name', async () => {
    const village = await ask(place('test-village'), 25);
    expect([village.ids, village.shown]).toEqual(['T9', '20.0']);
    expect(village.coverage.case).toBe('outside_areas');
    expect(village.centre).toEqual({ lat: 0.6, lon: 0, label: 'Test Village' });
    const town = await ask(place('test-town'), 50);
    expect([town.ids, town.coverage.case]).toEqual(['', 'state_part_not_covered']);
    expect(town.centre?.label).toBe('Test Town');
  });

  test('the station that allows a search from outside may be one the filters leave out', async () => {
    const answer = await ask(at(0.6), 25, { networks: ['n2'] });
    expect([answer.ids, answer.coverage.case]).toEqual(['', 'outside_areas']);
  });

  test('a changed filter is not a new search (AC-36)', async () => {
    expect((await ask(at(0), 10, {}, 'refine')).totals).toEqual([]);
  });
});

describe('visibility (BR-5) and dates (V8 to V13)', () => {
  test.each([
    [180, true, false],
    [181, true, true],
    [365, true, true],
    [366, false, false],
  ])('checked %d days ago', async (days, visible, warning) => {
    await inTransaction(pool, async (client) => {
      const t1 = (await heldStations(client, 'own')).find(({ id }) => id === 'T1')!;
      const checkedOn = addDays(today, -days);
      await saveStation(client, by, 'own', {
        ...t1,
        confirmedOn: checkedOn,
        check: { ...t1.check!, checkedOn, reviewedOn: checkedOn },
      });
    });
    const found = (await ask(at(0), 5)).stations.find(({ id }) => id === 'T1');
    expect(found !== undefined).toBe(visible);
    if (found) expect(found.outOfDate).toBe(warning);
  });

  test.each([
    ['hidden by a maintainer', "UPDATE station SET hidden_at = now(), hidden_reason = 'x'"],
    ['removed', "UPDATE station_record SET status = 'removed'"],
    ['private (V6)', "UPDATE station_record SET access = 'private'"],
    ['without a check', 'DELETE FROM station_check'],
    ['without a connector', 'DELETE FROM connector'],
  ])('a station %s is on no page', async (_name, change) => {
    await pool.query(change);
    expect((await ask(at(0), 5, { includeLightVehicle: true })).ids).toBe('');
    await expect(getStation(pool, today, 'T1')).rejects.toThrow('station_not_listed');
    expect((await getNetworks(pool, await loadStates(pool), today)).networks).toEqual([]);
  });

  test('a statement about the vehicles wins over the connectors (BR-15)', async () => {
    await pool.query(
      "UPDATE station_record SET vehicles_served = 'light_only' WHERE source_ref = 'T1'",
    );
    await pool.query("UPDATE station_record SET vehicles_served = 'car' WHERE source_ref = 'T7'");
    const { ids, stations } = await ask(at(0), 5);
    expect([ids, stations[0]?.vehicleFit]).toEqual(['T7 T2', 'car']);
  });

  test('stations of different networks at one address stay separate (AC-57)', async () => {
    await pool.query("UPDATE station_record SET lat = 0.01 WHERE source_ref = 'T2'");
    const { stations } = await ask(at(0), 5);
    expect(stations.map(({ id, network }) => `${id} ${network?.name}`)).toEqual(['T1 N1', 'T2 N2']);
  });

  test('with 5,000 stations, PostgreSQL finds a search by the index of the position', async () => {
    const states = await loadStates(pool);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `WITH s AS (
           INSERT INTO station (public_id, area_id)
           SELECT 'X' || i, 1 FROM generate_series(1, 5000) i RETURNING id
         ), r AS (
           INSERT INTO station_record (station_id, source_id, source_ref, name, lat, lon, status,
             confirmed_on)
           SELECT id, 1, 'X' || id, 'X', id % 71 / 10.0, id % 73 / 10.0, 'operational', $1 FROM s
           RETURNING id
         ), c AS (INSERT INTO connector (record_id, type_code) SELECT id, 'CCS2' FROM r)
         INSERT INTO station_check (record_id, checked_on, method, reviewed_on)
         SELECT id, $1, 'in_person', $1 FROM r`,
        [today],
      );
      await client.query('ANALYZE');
      // The query that search() really sends, with its plan instead of its answer.
      let plan = '';
      const explain = {
        query: async (sql: string, values: unknown[]) => {
          const { rows } = await client.query<{ 'QUERY PLAN': string }>(`EXPLAIN ${sql}`, values);
          plan = rows.map((row) => row['QUERY PLAN']).join('\n');
          return { rows: [] };
        },
      };
      const request = { intent: 'new' as const, origin: at(0), radiusKm: 10 as const };
      await search(explain as unknown as Db, states, today, { ...request, filters: first });
      expect(plan).toContain('station_record_position');
      // It would be here if visible_station() were not merged into the query.
      expect(plan).not.toContain('Function Scan');
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

test('a second state is added with data only (AC-88, AC-104)', async () => {
  await addReference(pool, 'growth', today);
  const there = await ask(at(5.1), 10);
  expect([there.ids, there.shown, there.coverage.case]).toEqual(['S2-1', '1.1', 'none']);
  expect((await ask(area('test-city-2', 'test-state-2'), null)).ids).toBe('S2-1');
  expect((await ask(at(0), 10)).ids).toBe('T1 T2 T8 T4');
  const states = coveredStates(await loadStates(pool));
  expect(states.map(({ name }) => name)).toEqual(['Test State', 'Test State 2']);
  // An area belongs to its own state only.
  await expect(ask(area('test-city-2'), null)).rejects.toThrow('area_not_found');
});

describe('the other answers', () => {
  test('station details (D1, D2, D4)', async () => {
    const t1 = fits('StationDetail', await getStation(pool, today, 't1'));
    expect(t1).toMatchObject({
      id: 'T1',
      address: 'Plot T1, Test Road, Test City 000000',
      network: { name: 'N1', phone: '1800 000 0001', website: 'https://n1.example' },
      connectors: [
        { code: 'CCS2', powerKw: 50, quantity: 2 },
        { code: 'TYPE_2', powerKw: 7, quantity: 1 },
      ],
      findingNote: 'Basement 2, ask security',
      sources: [{ name: 'EVMarg station list', isOwnList: true, updatedOn: '2026-12-13' }],
    });
    const t2 = fits('StationDetail', await getStation(pool, today, 'T2'));
    expect(t2).toMatchObject({ findingNote: null, network: { phone: null } });
    fits('StationDetail', await getStation(pool, today, 'T4'));
    fits('StationDetail', await getStation(pool, today, 'T9'));

    await pool.query(
      `UPDATE station_record SET network_id = NULL, operator = 'Someone', price_text = 'Rs 18',
         price_seen_on = '2026-12-01' WHERE source_ref = 'T1'`,
    );
    const changed = fits('StationDetail', await getStation(pool, today, 'T1'));
    expect(changed).toMatchObject({
      network: null,
      operator: 'Someone',
      price: { text: 'Rs 18', seenOn: '2026-12-01' },
    });
    expect(await getFilters(pool, today)).toMatchObject({ hasUnknownNetwork: true });
    expect((await ask(at(0), 5, { networks: ['unknown'] })).ids).toBe('T1');
  });

  test('an operator that is the network is left out, and so is a note from outside', async () => {
    await pool.query("UPDATE station_record SET operator = 'n1' WHERE source_ref = 'T1'");
    expect((await getStation(pool, today, 'T1')).operator).toBeNull();
    await pool.query("UPDATE station_record SET finding_note = 'x' WHERE source_ref = 'T4'");
    expect((await getStation(pool, today, 'T4')).findingNote).toBeNull();
  });

  test.each(['T6', 'T10', 'NONE'])('%s is not listed', async (id) => {
    await expect(getStation(pool, today, id)).rejects.toMatchObject({ code: 'station_not_listed' });
  });

  test('filters offer only what visible stations have', async () => {
    const filters = fits('Filters', await getFilters(pool, today));
    expect(filters.networks.map(({ name }) => name)).toEqual(['N1', 'N2', 'N3']);
    expect(filters.connectorTypes.map(({ code }) => code)).toEqual([
      'CCS2',
      'LECCS',
      'TYPE_2',
      'OTHER',
    ]);
    expect(filters.hasUnknownNetwork).toBe(false);
    expect(filters.hasLightVehicleOnlyStations).toBe(true);
    await pool.query('DELETE FROM connector');
    expect(await getFilters(pool, today)).toEqual({
      networks: [],
      hasUnknownNetwork: false,
      connectorTypes: [],
      hasLightVehicleOnlyStations: false,
    });
  });

  test('networks count checked car stations only', async () => {
    const page = fits('NetworksPage', await getNetworks(pool, await loadStates(pool), today));
    expect(page.areas.map(({ slug }) => slug)).toEqual(['test-city', 'test-highway']);
    expect(page.networks.map(({ slug, stationCount }) => [slug, stationCount])).toEqual([
      ['n1', 3],
      ['n2', 3],
    ]);
    expect(page.networks[0]?.byArea).toEqual([
      { state: 'test-state', area: 'test-city', stationCount: 2 },
      { state: 'test-state', area: 'test-highway', stationCount: 1 },
    ]);
  });

  test('about the data, and the settings', async () => {
    const about = fits('AboutData', await getAboutData(pool));
    expect(about.listUpdatedOn).toBe('2026-12-17');
    expect(about.sources.map(({ name, use }) => [name, use])).toEqual([
      ['EVMarg station list', 'stations'],
      ['F1', 'stations'],
      ['OpenStreetMap', 'map_and_places'],
    ]);
    expect(await getSettings(pool)).toEqual({
      contactEmail: 'contact@evmarg.example',
      mapOn: true,
    });
    await pool.query("DELETE FROM app_setting WHERE name <> 'reference_data'");
    await pool.query('DELETE FROM import_run');
    expect(await getSettings(pool)).toEqual({ contactEmail: null, mapOn: true });
    expect((await getAboutData(pool)).listUpdatedOn).toBeNull();
  });
});

describe('place search (AC-105)', () => {
  const add = (id: string, name: string, rank: number, otherNames: string[] = []): PlaceInput => ({
    id,
    state: 'test-state',
    name,
    context: 'Test State',
    otherNames,
    lat: 0,
    lon: 0,
    rank,
  });
  const find = async (text: string) => {
    const places = await searchPlaces(pool, await loadStates(pool), text);
    for (const found of places) fits('Place', found);
    return places.map(({ id }) => id).join(' ');
  };

  test('the test places are offered and marked not covered', async () => {
    const places = await searchPlaces(pool, await loadStates(pool), 'tes');
    expect(places.map(({ name, covered }) => [name, covered])).toEqual([
      ['Test Town', false],
      ['Test Village', false],
    ]);
  });

  test('order: exact, start, later word, other spelling, near match. Larger first', async () => {
    await inTransaction(pool, (client) =>
      replacePlaces(client, [
        add('other', 'Zed', 1, ['Nagar Old']),
        add('later', 'Prahlad Nagar', 1),
        add('start-small', 'Nagarvel', 3),
        add('start-large', 'Nagarpur', 2),
        add('exact', 'Nagar', 5),
        // As the place list holds it, with no other Latin spelling.
        add('city', 'Ahmedabad', 1, ['અમદાવાદ', 'अहमदाबाद']),
        add('village', 'Amreli', 4, ['Amrelli']),
      ]),
    );
    expect(await find('nagar')).toBe('exact start-large start-small later other');
    expect(await find('prahladnagar')).toBe('later');
    expect(await find('PRAHLAD-NAG')).toBe('later');
    expect(await find('Ahemdabad')).toBe('city');
    expect(await find('Vadodra')).toBe('');
    expect(await find('amrelli')).toBe('village');
    expect(await find('અમદાવાદ')).toBe('city');
    expect(await find('xyzxyz')).toBe('');
    expect(await find('%%%')).toBe('');
    expect(await find("a'; DROP TABLE place; --")).toBe('');
    expect((await searchPlaces(pool, await loadStates(pool), 'zed'))[0]?.covered).toBe(true);
  });

  test('a list with an unknown state is refused and the old list stays', async () => {
    const wrong = { ...add('a', 'A', 1), state: 'nowhere' };
    await expect(inTransaction(pool, (client) => replacePlaces(client, [wrong]))).rejects.toThrow(
      'there is no state "nowhere"',
    );
    expect(await find('test')).toBe('test-town test-village');
  });
});

test('daily totals add up, also when many requests come at once (AC-36, AC-37)', async () => {
  const entries = [
    { metric: 'search_no_results' as const, bucket: 'outside' },
    { metric: 'search' as const, bucket: 'outside' },
  ];
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      addTotals(pool, today, i % 2 ? entries : entries.toReversed()),
    ),
  );
  await addTotals(pool, today, []);
  const { rows } = await pool.query('SELECT * FROM daily_total ORDER BY metric');
  expect(rows).toEqual([
    { day: today, metric: 'search', bucket: 'outside', count: 20 },
    { day: today, metric: 'search_no_results', bucket: 'outside', count: 20 },
  ]);
});

test('states are read again after a minute, and after a failure', async () => {
  let now = 0;
  const cached = createStatesCache(pool, { now: () => now });
  const before = await cached();
  await pool.query("UPDATE state SET name = 'Test State renamed'");
  now = 59_999;
  expect(await cached()).toBe(before);
  now = 60_000;
  expect((await cached())[0]?.name).toBe('Test State renamed');

  const broken = { query: () => Promise.reject(new Error('down')) };
  const failing = createStatesCache(broken as unknown as typeof pool, { now: () => now });
  await expect(failing()).rejects.toThrow('down');
  broken.query = () => Promise.resolve({ rows: [] }) as never;
  await expect(failing()).resolves.toEqual([]);
});

test('the reference data also fits today, when no date is given', async () => {
  await loadReference(pool);
  await loadReference(pool);
  const { rows } = await pool.query(
    "SELECT confirmed_on FROM station_record WHERE source_ref = 'T5'",
  );
  expect(rows[0].confirmed_on).toBe(addDays(dateInIndia(), -5));
});
