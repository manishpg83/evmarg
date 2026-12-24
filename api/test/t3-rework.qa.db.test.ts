// QA, T3 round 2: attacks on the fixes for defects D1 to D5, and visible_station() against a second
// calculation of BR-5 and BR-15 that is written here from the requirements, not from the SQL.
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SchemaSearchFilters } from '../src/contract/types.ts';
import {
  mapSpelling,
  reassignStations,
  saveArea,
  setAreaStatus,
  setSetting,
  type Reassigned,
} from '../src/db/changes.ts';
import { getFilters, getNetworks, getState, getStation } from '../src/db/lists.ts';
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
import { testDatabaseUrl } from '../src/env.ts';

const pool = createPool(testDatabaseUrl());
const today = '2026-12-24';
const by = { staffId: 1, reason: 'QA' };

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

const held = async (ref: string, source = 'own'): Promise<HeldStation> =>
  (await heldStations(pool, source, ref))[0]!;
const firstSetting: SchemaSearchFilters = {
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: true,
  includeLightVehicle: false,
};
const find = async (lat: number, radiusKm: 5 | 10 | 25 | 50, filters = firstSetting, lon = 0) =>
  (
    await search(pool, await loadStates(pool), today, {
      intent: 'refine',
      origin: { kind: 'device', lat, lon },
      radiusKm,
      filters,
    })
  ).result;
const refused = () => expect(loadReference(pool, today)).rejects.toThrow('Use an empty database');

describe('D1: the loader deletes nothing that it did not load', () => {
  test('no table is forgotten: a row touched in any of them is noticed', async () => {
    await pool.query("INSERT INTO daily_total VALUES ('2026-12-24', 'search', 'all', 1)");
    await refused();
    await pool.query('DELETE FROM daily_total');
    await loadReference(pool, today);

    const { rows: tables } = await pool.query<{ name: string }>(
      `SELECT relname AS name FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
         AND relname NOT IN ('schema_migration', 'connector_type') ORDER BY 1`,
    );
    expect(tables.length).toBeGreaterThanOrEqual(18);
    const unnoticed: string[] = [];
    for (const { name } of tables) {
      await resetReference(pool, today);
      const { rows } = await pool.query<{ column: string }>(
        `SELECT attname AS column FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0
           AND NOT attisdropped AND attidentity = '' ORDER BY attnum LIMIT 1`,
        [name],
      );
      const column = rows[0]!.column;
      // An update that changes no value, on one row that the loader wrote.
      const where = name === 'source' ? "WHERE code = 'f1'" : '';
      const { rowCount } = await pool.query(
        `UPDATE ${name} SET ${column} = ${column}
         WHERE ctid = (SELECT ctid FROM ${name} ${where} LIMIT 1)`,
      );
      if (rowCount === 0) {
        // Empty after a load, so it needs a new row.
        const sql = {
          daily_total: "INSERT INTO daily_total VALUES ('2026-12-24', 'search', 'all', 1)",
          duplicate_decision:
            "INSERT INTO duplicate_decision SELECT min(id), max(id), 'separate' FROM station_record",
        }[name];
        expect(sql, `no row to touch in ${name}`).toBeDefined();
        await pool.query(sql!);
      }
      const message = await loadReference(pool, today).then(
        () => 'loaded',
        (error: Error) => error.message,
      );
      if (!message.includes(`in: ${name}.`)) unnoticed.push(`${name}: ${message}`);
    }
    expect(unnoticed).toEqual([]);
  });

  test('VACUUM FREEZE neither hides a foreign row nor makes our own look foreign', async () => {
    await pool.query('VACUUM (FREEZE)');
    await loadReference(pool, today);
    await pool.query("INSERT INTO staff (code, name) VALUES ('REAL', 'Someone')");
    await pool.query('VACUUM (FREEZE)');
    await refused();
    expect((await pool.query("SELECT 1 FROM staff WHERE code = 'REAL'")).rowCount).toBe(1);
  });

  test('a load that fails half way leaves the old data, and the next one works', async () => {
    const before = await heldStations(pool, 'own');
    await expect(loadReference(pool, 'no date')).rejects.toThrow();
    expect(await heldStations(pool, 'own')).toEqual(before);
    await loadReference(pool, today);
    await expect(addReference(pool, 'growth', 'no date')).rejects.toThrow();
    await addReference(pool, 'growth', today);
    // The same file again adds nothing twice, and does not spoil the mark.
    await addReference(pool, 'growth', today);
    expect(await heldStations(pool, 'own')).toHaveLength(before.length + 1);
    await loadReference(pool, today);
    expect(await heldStations(pool, 'own')).toEqual(before);
  });

  // Open defect R2-1 (minor) in .agency/reports/T3-r2-qa.md: setval() is not undone with the
  // transaction. When this is fixed, the test "fails": then change test.fails to test.
  test.fails('after a load that failed, a maintainer can still make a change', async () => {
    await expect(loadReference(pool, 'no date')).rejects.toThrow();
    // The first audit_log IDs are given out again, but the old rows still have them.
    await inTransaction(pool, (c) => setSetting(c, by, 'map_on', 'false'));
  });

  test('a change that was undone, and a row that was only locked, do not count', async () => {
    const client = await pool.connect();
    await client.query('BEGIN');
    await client.query("UPDATE station_record SET name = 'x'");
    await client.query("INSERT INTO staff (code, name) VALUES ('REAL', 'Someone')");
    await client.query('ROLLBACK');
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM station FOR UPDATE');
    await client.query('COMMIT');
    client.release();
    await expect(loadReference(pool, today)).resolves.toBeUndefined();
  });

  test('what it leaves alone keeps its changes: connector types and the two fixed sources', async () => {
    await pool.query(
      "UPDATE source SET credit_text = 'Edited' WHERE code IN ('own', 'openstreetmap')",
    );
    await pool.query("INSERT INTO connector_type VALUES ('QA_TYPE', 'QA', 'unclear', NULL)");
    try {
      await loadReference(pool, today);
      expect((await pool.query("SELECT 1 FROM source WHERE credit_text = 'Edited'")).rowCount).toBe(
        2,
      );
      expect(
        (await pool.query("SELECT 1 FROM connector_type WHERE code = 'QA_TYPE'")).rowCount,
      ).toBe(1);
    } finally {
      await pool.query("DELETE FROM connector_type WHERE code = 'QA_TYPE'");
      await pool.query(`UPDATE source SET credit_text = CASE code WHEN 'own'
        THEN 'Our own checks, and details given by operators with permission to publish'
        ELSE '© OpenStreetMap contributors' END WHERE code IN ('own', 'openstreetmap')`);
    }
  });

  test.each(['development', 'test', 'staging', ''])(
    'NODE_ENV "%s" changes nothing',
    async (env) => {
      vi.stubEnv('NODE_ENV', env);
      try {
        await pool.query("INSERT INTO staff (code, name) VALUES ('REAL', 'Someone')");
        await refused();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});

const box = (south: number, north: number) => ({
  type: 'Polygon' as const,
  coordinates: [
    [
      [-0.05, south],
      [0.05, south],
      [0.05, north],
      [-0.05, north],
      [-0.05, south],
    ],
  ],
});

describe('D2: a station in no area', () => {
  const resizeHighway = (south: number, north: number): Promise<Reassigned> =>
    inTransaction(pool, async (client) => {
      await saveArea(client, by, {
        slug: 'test-highway',
        state: 'test-state',
        name: 'Test Highway',
        type: 'highway',
        roadLine: {
          type: 'LineString',
          coordinates: [
            [0, 0.25],
            [0, 0.45],
          ],
        },
        reference: { name: 'Test City end', lat: 0.25, lon: 0 },
        boundary: box(south, north),
      });
      return reassignStations(client, by);
    });
  const everywhere = async () => {
    const states = await loadStates(pool);
    const detail = await getStation(pool, today, 'T9').then(
      () => true,
      () => false,
    );
    const state = await getState(pool, states, today, 'test-state');
    return {
      detail,
      search: (await find(0.42, 5)).stations.some(({ id }) => id === 'T9'),
      opensSearchFromOutside: (await find(0.85, 50)).coverage.case === 'outside_areas',
      count: state.areas.find(({ slug }) => slug === 'test-highway')?.stationCount,
      network: (await getNetworks(pool, states, today)).networks
        .flatMap(({ byArea }) => byArea)
        .some(({ area }) => area === 'test-highway'),
    };
  };

  test('it is gone from every answer, stays due for a recheck, and comes back', async () => {
    const shown = await everywhere();
    expect(shown).toEqual({
      detail: true,
      search: true,
      opensSearchFromOutside: true,
      count: 1,
      network: true,
    });
    await pool.query(
      `UPDATE station SET recheck_requested_on = '2026-12-20', recheck_reason = 'Reported'
       WHERE public_id = 'T9'`,
    );
    expect(await resizeHighway(0.25, 0.4)).toEqual({ moved: [], outside: ['T9'], returned: [] });
    expect(await everywhere()).toEqual({
      detail: false,
      search: false,
      opensSearchFromOutside: false,
      count: 0,
      network: false,
    });
    const due = await stationsDueForRecheck(pool, today, 'test-highway');
    expect(due.map(({ id }) => id)).toEqual(['T9']);
    // Any later change of an area reports it again.
    const later = await inTransaction(pool, (c) =>
      setAreaStatus(c, by, 'test-town', 'partly_covered'),
    );
    expect(later.outside).toEqual(['T9']);
    expect(await resizeHighway(0.25, 0.45)).toEqual({ moved: [], outside: [], returned: ['T9'] });
    expect(await everywhere()).toEqual(shown);
  });

  test('on the edge it is still inside, and just past the edge it is not', async () => {
    expect((await resizeHighway(0.25, 0.42)).outside).toEqual([]);
    expect((await resizeHighway(0.25, 0.41999)).outside).toEqual(['T9']);
  });

  test('coming back does not show a station that is hidden or too old', async () => {
    await resizeHighway(0.25, 0.4);
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'QA' WHERE public_id = 'T9'",
    );
    expect((await resizeHighway(0.25, 0.45)).returned).toEqual(['T9']);
    expect((await everywhere()).detail).toBe(false);
  });

  test('it can come back into another area, and a closed area does not show it', async () => {
    await resizeHighway(0.25, 0.4);
    const town = await inTransaction(pool, async (client) => {
      await saveArea(client, by, {
        slug: 'test-town',
        state: 'test-state',
        name: 'Test Town',
        type: 'city',
        roadLine: null,
        reference: { name: 'Town centre', lat: -1, lon: 0 },
        boundary: {
          type: 'MultiPolygon',
          coordinates: [box(-1.05, -0.95).coordinates, box(0.41, 0.43).coordinates],
        },
      });
      return reassignStations(client, by);
    });
    expect(town).toEqual({
      moved: [{ station: 'T9', from: 'test-highway', to: 'test-town' }],
      outside: [],
      returned: ['T9'],
    });
    expect((await everywhere()).detail).toBe(false);
    await inTransaction(pool, (c) => setAreaStatus(c, by, 'test-town', 'partly_covered'));
    expect((await everywhere()).detail).toBe(true);
  });

  test('a station of an outside source is treated in the same way', async () => {
    const shrink = (north: number) =>
      inTransaction(pool, async (client) => {
        await saveArea(client, by, {
          slug: 'test-city',
          state: 'test-state',
          name: 'Test City',
          type: 'city',
          roadLine: null,
          reference: { name: 'City centre', lat: 0, lon: 0 },
          boundary: box(-0.05, north),
        });
        return reassignStations(client, by);
      });
    expect((await shrink(0.082)).outside).toEqual(['T4', 'T5']);
    await expect(getStation(pool, today, 'T4')).rejects.toThrow('station_not_listed');
    expect((await getFilters(pool, today)).networks.map(({ name }) => name)).toEqual([
      'N1',
      'N2',
      'N3',
    ]);
    expect((await shrink(0.25)).returned).toEqual(['T4', 'T5']);
    expect((await getStation(pool, today, 'T4')).id).toBe('T4');
  });
});

describe('D3: a save made from an old copy', () => {
  test.each<[string, (now: HeldStation) => Promise<unknown>]>([
    ['another connector', (now) => edit(now, { connectors: now.connectors.slice(1) })],
    [
      'another quantity',
      (now) => edit(now, { connectors: now.connectors.map((c) => ({ ...c, quantity: 9 })) }),
    ],
    ['a price', (now) => edit(now, { priceText: 'Rs 18', priceSeenOn: '2026-12-01' })],
    ['a removed note', (now) => edit(now, { findingNote: null })],
    [
      'another reviewer of the same check',
      async (now) => {
        await pool.query("INSERT INTO staff (code, name) VALUES ('OTHER', 'Other')");
        return edit(now, { check: { ...now.check!, reviewer: 'OTHER' } });
      },
    ],
    [
      'a newer check',
      (now) =>
        edit(now, {
          confirmedOn: today,
          check: { ...now.check!, checkedOn: today, reviewedOn: today },
        }),
    ],
    [
      'another network for its spelling',
      () => inTransaction(pool, (c) => mapSpelling(c, by, 'N1', 'n2')),
    ],
  ])('is refused after %s, and undoes nothing', async (_name, first) => {
    const old = await held('T1');
    await first(old);
    const now = await held('T1');
    expect(now).not.toEqual(old);
    await expect(edit(old, { name: 'Late' })).rejects.toThrow(
      'changed this station after it was read',
    );
    expect(await held('T1')).toEqual(now);
  });

  test('of 8 saves from one copy at the same time, exactly one is accepted', async () => {
    const old = await held('T1');
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) => edit(old, { name: `Name ${i}` })),
    );
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  });

  test('a held record of another station is refused', async () => {
    const [t1, t2] = [await held('T1'), await held('T2')];
    await expect(
      inTransaction(pool, (c) => saveStation(c, by, 'own', { ...t1, name: 'Mixed' }, t2, today)),
    ).rejects.toThrow();
    expect([await held('T1'), await held('T2')]).toEqual([t1, t2]);
  });

  function edit(from: HeldStation, change: Partial<HeldStation>) {
    return inTransaction(pool, (c) =>
      saveStation(c, by, 'own', { ...from, ...change }, from, today),
    );
  }
});

describe('visible_station() against a second calculation', () => {
  test('3,000 random stations: the same rows, suitability and connectors, and the same searches', async () => {
    // A fixed series of numbers, so that a failure can be repeated.
    let seed = 20261224;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(values: T[]): T => values[Math.floor(random() * values.length)]!;
    await addReference(pool, 'second-source', today);
    const { rows: areas } = await pool.query<{ id: number; slug: string }>(
      'SELECT id, slug FROM area',
    );
    const { rows: sources } = await pool.query<{ id: number; code: string }>(
      'SELECT id, code FROM source',
    );
    const { rows: networks } = await pool.query<{ id: number; slug: string }>(
      'SELECT id, slug FROM network',
    );
    const groups: Record<string, 'car' | 'light' | 'unclear'> = {
      CCS2: 'car',
      TYPE_2: 'car',
      CHADEMO: 'car',
      BHARAT_DC_001: 'car',
      BHARAT_AC_001: 'car',
      LECCS: 'light',
      TYPE_6: 'light',
      SOCKET_3_PIN: 'light',
      OTHER: 'unclear',
    };
    const day = (ago: number) =>
      new Date(Date.parse(today) - ago * 86_400_000).toISOString().slice(0, 10);
    const made = Array.from({ length: 3000 }, (_, i) => {
      const network = pick([...networks, null]);
      return {
        id: `R${i}`,
        area: pick(areas),
        in_area: random() > 0.1,
        hidden: random() < 0.1,
        source: pick(sources.filter(({ code }) => ['own', 'own2', 'f1', 'f2'].includes(code))),
        lat: random() * 0.9 - 0.1,
        lon: random() * 0.4 - 0.2,
        network_id: network?.id ?? null,
        network: network?.slug ?? null,
        status: pick(['operational', 'operational', 'out_of_service', 'unknown', 'removed']),
        access: pick(['open', 'customers_only', 'paid_entry', 'private', null]),
        vehicles_served: pick(['car', 'light_only', null, null, null, null]),
        ago: pick([0, 1, 180, 181, 364, 365, 366, 700]),
        has_check: random() > 0.1,
        plugs: Array.from({ length: Math.floor(random() * 4) }, () => ({
          code: pick(Object.keys(groups)),
          power: pick([null, 3.3, 7, 21.99, 22, 50, 99.5, 100, 150]),
          quantity: pick([null, 1, 2]),
        })),
      };
    });
    await pool.query(
      `WITH given AS (
         SELECT * FROM jsonb_to_recordset($1::jsonb) AS g (id text, area jsonb, in_area boolean,
           hidden boolean, source jsonb, lat float8, lon float8, network_id int, status text,
           access text, vehicles_served text, confirmed date, has_check boolean, plugs jsonb)
       ), stations AS (
         INSERT INTO station (public_id, area_id, in_area, hidden_at, hidden_reason)
         SELECT id, (area ->> 'id')::int, in_area, CASE WHEN hidden THEN now() END,
           CASE WHEN hidden THEN 'QA' END FROM given RETURNING id, public_id
       ), records AS (
         INSERT INTO station_record (station_id, source_id, source_ref, name, lat, lon, network_id,
           status, access, vehicles_served, confirmed_on)
         SELECT s.id, (g.source ->> 'id')::int, g.id, 'Station ' || g.id, g.lat, g.lon, g.network_id,
           g.status, g.access, g.vehicles_served, g.confirmed
         FROM given g JOIN stations s ON s.public_id = g.id RETURNING id, source_ref
       ), checks AS (
         INSERT INTO station_check (record_id, checked_on, method, reviewed_on)
         SELECT r.id, g.confirmed, 'in_person', g.confirmed
         FROM given g JOIN records r ON r.source_ref = g.id WHERE g.has_check
       )
       INSERT INTO connector (record_id, type_code, power_kw, quantity)
       SELECT r.id, p.code, p.power, p.quantity FROM given g JOIN records r ON r.source_ref = g.id,
         jsonb_to_recordset(g.plugs) AS p (code text, power numeric, quantity int)`,
      [JSON.stringify(made.map((m) => ({ ...m, confirmed: day(m.ago) })))],
    );

    const plugText = (plugs: { code: string; power: number | null; quantity: number | null }[]) =>
      plugs
        .map((p) => `${p.code} ${p.power} ${p.quantity}`)
        .sort()
        .join(', ');
    const visible = made
      .filter(
        (m) =>
          m.area.slug !== 'test-town' &&
          m.in_area &&
          !m.hidden &&
          m.status !== 'removed' &&
          m.access !== 'private' &&
          m.source.code !== 'f2' &&
          m.plugs.length > 0 &&
          (m.source.code !== 'own' || (m.has_check && m.ago <= 365)),
      )
      .map((m) => {
        const kinds = m.plugs.map(({ code }) => groups[code]);
        const fit =
          m.vehicles_served ??
          (kinds.includes('car')
            ? 'car'
            : kinds.every((k) => k === 'light')
              ? 'light_only'
              : 'unclear');
        return { ...m, fit };
      });
    expect(visible.length).toBeGreaterThan(300);

    const { rows } = await pool.query<{
      id: string;
      fit: string;
      own: boolean;
      connectors: { code: string; powerKw: number | null; quantity: number | null }[];
    }>(
      `SELECT s.public_id AS id, v.vehicle_fit AS fit, v.own_list AS own, v.connectors
       FROM visible_station($1::date) v JOIN station s ON s.id = v.station_id
       WHERE s.public_id ~ '^R[0-9]+$'`,
      [today],
    );
    const line = (id: string, fit: string, own: boolean, plugs: string) =>
      `${id} ${fit} ${own} ${plugs}`;
    expect(
      rows
        .map((r) =>
          line(r.id, r.fit, r.own, plugText(r.connectors.map((c) => ({ ...c, power: c.powerKw })))),
        )
        .sort(),
    ).toEqual(
      visible.map((v) => line(v.id, v.fit, v.source.code === 'own', plugText(v.plugs))).sort(),
    );

    // The reference stations would only repeat what section 11 already covers.
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'QA' WHERE public_id !~ '^R[0-9]+$'",
    );
    const rad = Math.PI / 180;
    const km = (aLat: number, aLon: number, bLat: number, bLon: number) =>
      2 *
      6371 *
      Math.asin(
        Math.sqrt(
          Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
            Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2,
        ),
      );
    let returned = 0;
    for (let n = 0; n < 60; n += 1) {
      const [lat, lon] = [random() * 0.9 - 0.1, random() * 0.3 - 0.15];
      const radius = pick<5 | 10 | 25 | 50>([5, 10, 25, 50]);
      const filters: SchemaSearchFilters = {
        connectorTypes: pick([[], [], ['CCS2'], ['TYPE_2', 'LECCS'], ['OTHER']]),
        networks: pick([[], [], ['n1'], ['n2', 'unknown']]),
        minPowerKw: pick([null, null, 7, 22, 50, 100]),
        hideOutOfService: random() > 0.4,
        includeLightVehicle: random() > 0.6,
      };
      const omitted = { lightVehicleOnly: 0, outOfService: 0, unknownPower: 0 };
      const expected: { id: string; d: number }[] = [];
      for (const v of visible) {
        const d = km(lat, lon, v.lat, v.lon);
        if (d > radius) continue;
        if (filters.networks.length && !filters.networks.includes(v.network ?? 'unknown')) continue;
        const plugs = v.plugs.filter(
          ({ code }) => !filters.connectorTypes.length || filters.connectorTypes.includes(code),
        );
        const strong = plugs.some(
          ({ power }) =>
            filters.minPowerKw === null || (power !== null && power >= filters.minPowerKw),
        );
        if (!strong && !plugs.some(({ power }) => power === null)) continue;
        if (v.fit === 'light_only' && !filters.includeLightVehicle) omitted.lightVehicleOnly += 1;
        else if (v.status === 'out_of_service' && filters.hideOutOfService)
          omitted.outOfService += 1;
        else if (!strong) omitted.unknownPower += 1;
        else expected.push({ id: v.id, d });
      }
      expected.sort((a, b) => a.d - b.d);
      const answer = await find(lat, radius, filters, lon);
      expect(answer.stations.map(({ id }) => id)).toEqual(expected.map(({ id }) => id));
      expect(answer.omitted).toEqual(omitted);
      returned += expected.length;
    }
    expect(returned).toBeGreaterThan(500);
  });
});
