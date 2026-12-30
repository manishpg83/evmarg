import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PoolClient } from 'pg';
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { DataProblem } from '../domain/problems.ts';
import type { StationRecord } from '../domain/records.ts';
import { testDatabaseUrl } from '../env.ts';
import {
  clearOldStaffLinks,
  mapSpelling,
  networkForSpelling,
  reassignStations,
  saveArea,
  setAreaStatus,
  setSetting,
  writeAudit,
} from './changes.ts';
import {
  getAboutData,
  getFilters,
  getNetworks,
  getSettings,
  getState,
  getStation,
} from './lists.ts';
import { searchPlaces } from './places.ts';
import { createPool, inTransaction, takeLock } from './pool.ts';
import { heldStations, saveStation, stationsDueForRecheck } from './records.ts';
import { addReference, holdsReferenceData, loadReference, resetReference } from './reference.ts';
import { search } from './search.ts';
import { loadStates } from './states.ts';
import { addTotals } from './totals.ts';

const pool = createPool(testDatabaseUrl());
const today = '2026-12-23';
const by = { staffId: 1, reason: 'Test' };
const stillRunning = 'Another change is still running';

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

const change = <T>(work: (client: PoolClient) => Promise<T>) => inTransaction(pool, work);
const own = async (id: string) => (await heldStations(pool, 'own')).find((s) => s.id === id)!;
const history = async (entity: string, id: string) => {
  const { rows } = await pool.query(
    `SELECT field, old_value AS "oldValue", new_value AS "newValue" FROM audit_log
     WHERE entity = $1 AND entity_id = $2 AND reason = 'Test' ORDER BY id`,
    [entity, id],
  );
  return rows;
};

describe('saving stations', () => {
  test('the same record twice changes nothing (AC-30)', async () => {
    const t1 = await own('T1');
    expect(await change((c) => saveStation(c, by, 'own', t1))).toEqual({
      saved: 'unchanged',
      changes: [],
    });
    expect(await history('station', 'T1')).toEqual([]);
    expect(await own('T1')).toEqual(t1);
  });

  test('a new station can be read back as it was saved', async () => {
    const t1 = await own('T1');
    const record: StationRecord = {
      ...t1,
      id: 'T20',
      sourceRef: 'T20',
      priceText: 'Rs 18 a unit',
      priceSeenOn: '2026-12-01',
      vehiclesServed: 'car',
      connectors: [{ type: 'OTHER', typeAsSupplied: 'Odd', powerKw: 7.4, quantity: null }],
    };
    const { saved } = await change((c) => saveStation(c, by, 'own', record));
    expect(saved).toBe('added');
    expect(await own('T20')).toMatchObject({
      ...record,
      hidden: false,
      recordId: expect.any(Number),
    });
    expect(await history('station', 'T20')).toEqual([
      { field: 'added', oldValue: null, newValue: 'Test station T1' },
    ]);
  });

  test('a change is saved and logged, and a hidden station stays hidden (AC-35, AC-87)', async () => {
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE public_id = 'T1'",
    );
    const t1 = await own('T1');
    const next = { ...t1, name: 'New name', connectors: t1.connectors.slice(0, 1) };
    const { saved, changes } = await change((c) => saveStation(c, by, 'own', next));
    expect(saved).toBe('changed');
    expect(changes.map(({ field }) => field)).toEqual(['name', 'connectors']);
    expect(await history('station', 'T1')).toEqual(changes);
    expect(await own('T1')).toEqual({ ...next, hidden: true });
  });

  test('a new check answers a report, but saving the old check again does not', async () => {
    await pool.query(
      `UPDATE station SET recheck_requested_on = '2026-12-20', recheck_reason = 'Reported'
       WHERE public_id = 'T1'`,
    );
    const asked = async () =>
      (await stationsDueForRecheck(pool, today)).some(({ id }) => id === 'T1');
    const t1 = await own('T1');
    await change((c) => saveStation(c, by, 'own', { ...t1, name: 'Other' }));
    expect(await asked()).toBe(true);
    const checkedOn = '2026-12-22';
    await change((c) =>
      saveStation(c, by, 'own', {
        ...t1,
        confirmedOn: checkedOn,
        check: { ...t1.check!, checkedOn, reviewedOn: checkedOn },
      }),
    );
    expect(await asked()).toBe(false);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS checks FROM station_check k JOIN station_record r
       ON r.id = k.record_id WHERE r.source_ref = 'T1'`,
    );
    expect(rows[0].checks).toBe(2);
  });

  test("a save made from an old copy is refused, and the other maintainer's change stays", async () => {
    const old = await own('T1');
    await change((c) => saveStation(c, by, 'own', { ...old, name: 'First' }, old));
    const late = change((c) => saveStation(c, by, 'own', { ...old, findingNote: 'New' }, old));
    await expect(late).rejects.toThrow('changed this station after it was read');
    expect(await own('T1')).toEqual({ ...old, name: 'First' });
    const now = await own('T1');
    await change((c) => saveStation(c, by, 'own', { ...now, findingNote: 'New' }, now));
    expect(await own('T1')).toMatchObject({ name: 'First', findingNote: 'New' });
    await pool.query("DELETE FROM station_record WHERE source_ref = 'T1'");
    await expect(change((c) => saveStation(c, by, 'own', now, now))).rejects.toThrow('Read it');
  });

  test('a check today is saved, and one tomorrow is refused', async () => {
    const t1 = await own('T1');
    const checked = (checkedOn: string, reviewedOn = checkedOn) => {
      const next = {
        ...t1,
        confirmedOn: checkedOn,
        check: { ...t1.check!, checkedOn, reviewedOn },
      };
      return change((c) => saveStation(c, by, 'own', next, t1, today));
    };
    await expect(checked('2026-12-24')).rejects.toThrow('date in the future');
    await expect(checked(today, '2026-12-24')).rejects.toThrow('date in the future');
    expect((await checked(today)).saved).toBe('changed');
  });

  test('a price seen today is saved, and one seen tomorrow is refused', async () => {
    const t1 = await own('T1');
    const seen = (priceSeenOn: string) =>
      change((c) =>
        saveStation(c, by, 'own', { ...t1, priceText: 'Rs 18', priceSeenOn }, t1, today),
      );
    await expect(seen('2026-12-24')).rejects.toThrow('a price cannot have a date in the future');
    expect((await seen(today)).saved).toBe('changed');
  });

  const badDates = ['1/1/2027', '(2027-01-01)', ' 2027-01-01', '2026-12-01 ', '2026-02-30'];
  test.each([...badDates, '0000-01-01', 'yesterday'])(
    'the date "%s" is refused everywhere, and nothing is saved',
    async (date) => {
      const t1 = await own('T1');
      const wrong: Partial<StationRecord>[] = [
        { confirmedOn: date, check: { ...t1.check!, checkedOn: date } },
        { check: { ...t1.check!, reviewedOn: date } },
        { priceText: 'Rs 18', priceSeenOn: date },
      ];
      for (const part of wrong) {
        await expect(
          change((c) => saveStation(c, by, 'own', { ...t1, ...part }, t1, today)),
        ).rejects.toThrow('is not a date written YYYY-MM-DD');
      }
      expect(await own('T1')).toEqual(t1);
    },
  );

  test('a changed source ID is saved and logged, alone and with another change', async () => {
    const save = (next: StationRecord, held: Awaited<ReturnType<typeof own>>) =>
      change((c) => saveStation(c, by, 'own', next, held, today));
    const t1 = await own('T1');
    const first = { field: 'sourceRef', oldValue: 'T1', newValue: 'NEW-1' };
    expect(await save({ ...t1, sourceRef: 'NEW-1' }, t1)).toEqual({
      saved: 'changed',
      changes: [first],
    });
    const now = await own('T1');
    expect(now).toEqual({ ...t1, sourceRef: 'NEW-1' });
    await save({ ...now, sourceRef: 'NEW-2', name: 'Other' }, now);
    const last = await own('T1');
    expect(last).toEqual({ ...t1, sourceRef: 'NEW-2', name: 'Other' });
    expect(await history('station', 'T1')).toEqual([
      first,
      { field: 'sourceRef', oldValue: 'NEW-1', newValue: 'NEW-2' },
      { field: 'name', oldValue: t1.name, newValue: 'Other' },
    ]);
    await expect(save({ ...last, sourceRef: 'T2' }, last)).rejects.toThrow(
      'own already uses "T2" for T2',
    );
    expect(await own('T1')).toEqual(last);
  });

  test('without a date it goes by today in India', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T18:29:59Z'), toFake: ['Date'] });
    try {
      const t1 = await own('T1');
      const on = '2026-12-25';
      const next = {
        ...t1,
        confirmedOn: on,
        check: { ...t1.check!, checkedOn: on, reviewedOn: on },
      };
      const save = () => change((c) => saveStation(c, by, 'own', next));
      await expect(save()).rejects.toThrow('date in the future');
      vi.setSystemTime(new Date('2026-12-24T18:30:00Z'));
      expect((await save()).saved).toBe('changed');
    } finally {
      vi.useRealTimers();
    }
  });

  test.each<[string, Partial<StationRecord>, string]>([
    ['no check', { check: null }, 'needs a check'],
    ['no connector', { connectors: [] }, 'needs a connector'],
    ['another date than its check', { confirmedOn: '2026-12-01' }, 'date of the check'],
    ['an unknown area', { area: 'nowhere' }, 'no area "nowhere"'],
    ['an area that does not hold it', { area: 'test-town' }, 'does not hold its position'],
    ['a position outside its area', { lat: 9, lon: 9 }, 'does not hold its position'],
    ['an unknown network', { network: 'nobody' }, 'no network "nobody"'],
    ['the ID of another station', { id: 'T2' }, 'already uses'],
    ['a used station ID', { sourceRef: 'new' }, 'already uses this station ID'],
    ['too much power', { connectors: [connector(1001)] }, 'connector_power_kw_check'],
    ['no power, written as 0', { connectors: [connector(0)] }, 'connector_power_kw_check'],
    ['a long note', { findingNote: 'x'.repeat(121) }, 'finding_note'],
    ['a price without a date', { priceText: 'Rs 18' }, 'price_has_date'],
    ['"towards" without a place', { direction: 'towards' }, 'towards_has_place'],
  ])('a station with %s is refused and nothing is saved', async (_name, wrong, message) => {
    const t1 = await own('T1');
    const record = { ...t1, ...wrong };
    await expect(change((c) => saveStation(c, by, 'own', record))).rejects.toThrow(message);
    expect(await own('T1')).toEqual(t1);
    expect(await history('station', 'T1')).toEqual([]);
  });

  test('the collector and the reviewer cannot be one person (V1, V2)', async () => {
    const t1 = await own('T1');
    const withReviewer = (reviewer: string | null) => ({
      ...t1,
      check: { ...t1.check!, reviewer },
    });
    // A cleared name is no change, so this needs another change to be saved at all.
    const save = (reviewer: string | null) =>
      change((c) => saveStation(c, by, 'own', { ...withReviewer(reviewer), name: 'Other' }));
    await expect(save('TEST-C1')).rejects.toThrow('station_check_two_people');
    await expect(save(null)).rejects.toThrow('needs a collector and a reviewer');
    await expect(save('NOBODY')).rejects.toThrow('no person with code "NOBODY"');
  });
});

function connector(powerKw: number) {
  return { type: 'CCS2', typeAsSupplied: null, powerKw, quantity: 1 };
}

test('rechecks: from day 150, reported ones too, oldest first (V8, V9, AC-83)', async () => {
  const checked = (id: string, days: number) =>
    pool.query(
      `UPDATE station_record SET confirmed_on = $2::date - $3::int WHERE source_ref = $1`,
      [id, today, days],
    );
  await checked('T1', 149);
  await checked('T3', 150);
  await checked('T5', 400);
  await checked('T6', 400);
  await pool.query(
    `UPDATE station SET recheck_requested_on = '2026-12-22', recheck_reason = 'Email'
     WHERE public_id = 'T9'`,
  );
  const ids = async (area?: string) =>
    (await stationsDueForRecheck(pool, today, area)).map(({ id }) => id);
  // T6 is removed. T4 is not ours.
  expect(await ids()).toEqual(['T5', 'T2', 'T3', 'T9']);
  expect(await ids('test-highway')).toEqual(['T9']);
  expect((await stationsDueForRecheck(pool, today, 'test-highway'))[0]).toEqual({
    id: 'T9',
    name: 'Test station T9',
    address: 'Plot T9, Test Road, Test Highway',
    area: { slug: 'test-highway', name: 'Test Highway' },
    network: 'N1',
    lastCheckedOn: '2026-12-08',
    requestedOn: '2026-12-22',
    requestReason: 'Email',
  });
});

describe('areas', () => {
  const town = (north: number) => ({
    slug: 'test-town',
    state: 'test-state',
    type: 'city' as const,
    name: 'Test Town',
    boundary: {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-0.05, -1.05],
          [0.05, -1.05],
          [0.05, north],
          [-0.05, north],
          [-0.05, -1.05],
        ],
      ],
    },
    roadLine: null,
    reference: { name: 'Town centre', lat: -1, lon: 0 },
  });

  test('stations move when an overlapping area opens or closes (BR-19)', async () => {
    // Test Town now also covers the highway, where T9 is, and Test City.
    expect(await change((c) => saveArea(c, by, town(0.45)))).toBe('changed');
    expect(await change((c) => reassignStations(c, by))).toEqual({
      moved: [],
      outside: [],
      returned: [],
    });
    const opened = await change((c) => setAreaStatus(c, by, 'test-town', 'partly_covered'));
    expect(opened.moved).toEqual([{ station: 'T9', from: 'test-highway', to: 'test-town' }]);
    expect(await history('station', 'T9')).toEqual([
      { field: 'area', oldValue: 'test-highway', newValue: 'test-town' },
    ]);
    const closed = await change((c) => setAreaStatus(c, by, 'test-town', 'not_covered'));
    expect(closed.moved).toEqual([{ station: 'T9', from: 'test-town', to: 'test-highway' }]);
  });

  const city = (north: number) => ({
    ...town(0),
    slug: 'test-city',
    name: 'Test City',
    reference: { name: 'City centre', lat: 0, lon: 0 },
    boundary: {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-0.05, -0.05],
          [0.05, -0.05],
          [0.05, north],
          [-0.05, north],
          [-0.05, -0.05],
        ],
      ],
    },
  });
  const resize = (north: number) =>
    change(async (c) => {
      await saveArea(c, by, city(north));
      return reassignStations(c, by);
    });
  const isShown = () =>
    getStation(pool, today, 'T5').then(
      () => true,
      () => false,
    );

  test('a station that no area holds any more is hidden, reported and kept (BR-5)', async () => {
    expect(await isShown()).toBe(true);
    expect(await resize(0.15)).toEqual({ moved: [], outside: ['T5'], returned: [] });
    expect(await isShown()).toBe(false);
    const { areas } = await getState(pool, await loadStates(pool), today, 'test-state');
    expect(areas[0]?.stationCount).toBe(4);
    // Another change to the station does not show it, and it is reported each time.
    const t5 = await own('T5');
    expect(t5).toMatchObject({ area: 'test-city', inArea: false });
    await change((c) => saveStation(c, by, 'own', { ...t5, findingNote: 'New' }, t5));
    expect(await isShown()).toBe(false);
    expect((await change((c) => reassignStations(c, by))).outside).toEqual(['T5']);

    expect(await resize(0.25)).toEqual({ moved: [], outside: [], returned: ['T5'] });
    expect(await isShown()).toBe(true);
    expect((await history('station', 'T5')).filter(({ field }) => field === 'inArea')).toEqual([
      { field: 'inArea', oldValue: 'true', newValue: 'false' },
      { field: 'inArea', oldValue: 'false', newValue: 'true' },
    ]);

    // A corrected position, in the area that the caller found for it, shows it as well.
    await resize(0.15);
    const outside = await own('T5');
    const { changes } = await change((c) =>
      saveStation(c, by, 'own', { ...outside, lat: 0.1 }, outside),
    );
    expect(changes).toEqual([
      { field: 'lat', oldValue: String(outside.lat), newValue: '0.1' },
      { field: 'inArea', oldValue: 'false', newValue: 'true' },
    ]);
    expect((await history('station', 'T5')).slice(-2)).toEqual(changes);
    expect(await isShown()).toBe(true);
  });

  test('a copy read before the station left its area cannot show it again', async () => {
    const old = await own('T5');
    await resize(0.15);
    const save = (lat: number, held: typeof old) =>
      change((c) => saveStation(c, by, 'own', { ...held, lat }, held));
    await expect(save(0.19, old)).rejects.toThrow('changed this station after it was read');
    await expect(save(0.19, await own('T5'))).rejects.toThrow('does not hold its position');
    expect(await isShown()).toBe(false);
    expect((await own('T5')).lat).toBe(old.lat);
  });

  test('saveArea without reassignStations still leaves every station right', async () => {
    expect(await change((c) => saveArea(c, by, city(0.15)))).toBe('changed');
    expect((await own('T5')).inArea).toBe(false);
    expect(await isShown()).toBe(false);
    // Nothing was reported then, so the next call does it.
    expect((await change((c) => reassignStations(c, by))).outside).toEqual(['T5']);
    await change((c) => saveArea(c, by, city(0.25)));
    expect(await isShown()).toBe(true);
    expect(await history('station', 'T5')).toEqual([
      { field: 'inArea', oldValue: 'true', newValue: 'false' },
      { field: 'inArea', oldValue: 'false', newValue: 'true' },
    ]);
  });

  test('a new area alone also takes back a station that was in none', async () => {
    await resize(0.15);
    await change((c) => saveArea(c, by, { ...city(0.25), slug: 'new-city', name: 'New City' }));
    expect(await own('T5')).toMatchObject({ area: 'new-city', inArea: true });
  });

  test('a change of an area that fails does not run its last step in the next change', async () => {
    const failing = change(async (c) => {
      await saveArea(c, by, city(0.15));
      throw new Error('stop');
    });
    await expect(failing).rejects.toThrow('stop');
    await change((c) => setSetting(c, by, 'map_on', 'false'));
    expect(await history('station', 'T5')).toEqual([]);
    expect(await isShown()).toBe(true);
  });

  test('the same area twice is no change, and the log holds no shape', async () => {
    const area = town(-0.95);
    expect(await change((c) => saveArea(c, by, area))).toBe('unchanged');
    await change((c) => saveArea(c, by, { ...town(0.45), name: 'Renamed' }));
    expect(await history('area', 'test-town')).toEqual([
      { field: 'name', oldValue: 'Test Town', newValue: 'Renamed' },
      { field: 'boundary', oldValue: null, newValue: null },
    ]);
  });

  test('saveArea keeps the type of an area that is covered or was checked (AC-108)', async () => {
    const road = { type: 'LineString' as const, coordinates: [[0, 0], [0, 0.1]] }; // prettier-ignore
    const asHighway = (area: ReturnType<typeof town>) =>
      change((c) => saveArea(c, by, { ...area, type: 'highway', roadLine: road }));
    await expect(asHighway(city(0.25))).rejects.toThrow('Test City (test-city): it is covered');
    await change((c) => setAreaStatus(c, by, 'test-city', 'not_covered'));
    await expect(asHighway(city(0.25))).rejects.toThrow('it has a coverage check of 2026-12-14.');
    expect(await history('area', 'test-city')).toMatchObject([
      { field: 'status' },
      { field: 'verifiedOn' },
    ]);
    // Never covered and never checked, so nothing depends on its type.
    expect(await asHighway(town(-0.95))).toBe('changed');
    expect(await history('area', 'test-town')).toContainEqual({
      ...{ field: 'type', oldValue: 'city', newValue: 'highway' },
    });
  });

  test('the reference data says for which type each check was made', async () => {
    const { rows } = await pool.query(
      `SELECT a.slug, c.area_type AS type FROM coverage_check c JOIN area a ON a.id = c.area_id`,
    );
    expect(rows).toEqual([{ slug: 'test-city', type: 'city' }]);
  });

  test('an area verified today is saved, and one verified tomorrow is refused', async () => {
    const verify = (date: string) =>
      change((c) => setAreaStatus(c, by, 'test-town', 'verified', date, today));
    const held = async () => {
      const { rows } = await pool.query(
        `SELECT status, verified_on AS "verifiedOn" FROM area WHERE slug = 'test-town'`,
      );
      return rows[0];
    };
    await expect(verify('2026-12-24')).rejects.toThrow('date in the future');
    expect(await held()).toEqual({ status: 'not_covered', verifiedOn: null });
    expect(await history('area', 'test-town')).toEqual([]);
    await verify(today);
    expect(await held()).toEqual({ status: 'verified', verifiedOn: today });
  });

  test('without a date an area goes by today in India', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T18:29:59Z'), toFake: ['Date'] });
    try {
      const verify = () =>
        change((c) => setAreaStatus(c, by, 'test-town', 'verified', '2026-12-25'));
      await expect(verify()).rejects.toThrow('date in the future');
      vi.setSystemTime(new Date('2026-12-24T18:30:00Z'));
      await verify();
      expect(await history('area', 'test-town')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('wrong changes are refused', async () => {
    await expect(change((c) => setAreaStatus(c, by, 'nowhere', 'verified', today))).rejects.toThrow(
      'no area "nowhere"',
    );
    await expect(
      change((c) => setAreaStatus(c, by, 'test-town', 'verified', '1/12/2026')),
    ).rejects.toThrow('is not a date written YYYY-MM-DD');
    await expect(change((c) => setAreaStatus(c, by, 'test-town', 'verified'))).rejects.toThrow(
      'needs the date',
    );
    await expect(change((c) => saveArea(c, by, { ...town(0), slug: 'rest' }))).rejects.toThrow(
      'area_slug_check',
    );
    await expect(change((c) => saveArea(c, by, { ...town(0), state: 'nowhere' }))).rejects.toThrow(
      'no state "nowhere"',
    );
  });
});

describe('networks (BR-17)', () => {
  test('a new spelling is shown as supplied until it is mapped', async () => {
    const found = await change((c) => networkForSpelling(c, by, ' Tata  Power '));
    expect(found).toEqual({ slug: 'tata-power', name: 'Tata Power', isNew: true });
    expect(await change((c) => networkForSpelling(c, by, 'TATA POWER'))).toEqual({
      ...found,
      isNew: false,
    });
    const t1 = await own('T1');
    await change((c) =>
      saveStation(c, by, 'own', { ...t1, network: 'tata-power', networkAsSupplied: 'Tata  POWER' }),
    );
    expect((await getStation(pool, today, 'T1')).network?.name).toBe('Tata Power');

    expect(await change((c) => mapSpelling(c, by, 'tata power', 'n2'))).toEqual(['T1']);
    expect((await getStation(pool, today, 'T1')).network?.name).toBe('N2');
    expect(await change((c) => mapSpelling(c, by, 'tata power', 'n2'))).toEqual([]);
    // Nothing used the made-up network any more.
    const { rows } = await pool.query("SELECT 1 FROM network WHERE slug = 'tata-power'");
    expect(rows).toEqual([]);
    expect((await own('T1')).networkAsSupplied).toBe('Tata  POWER');
  });

  test('every name gets a slug of its own, and never "unknown"', async () => {
    const slug = async (name: string) =>
      (await change((c) => networkForSpelling(c, by, name))).slug;
    expect(await slug('Unknown')).toBe('unknown-2');
    expect(await slug('N-1')).toBe('n-1');
    expect(await slug('N 1')).toBe('n-1-2');
    expect(await slug('ટાટા')).toBe('network');
    await expect(slug('  ')).rejects.toThrow('needs a name');
  });

  test('a contact needs its source and date (AC-114, D9)', async () => {
    await expect(
      pool.query("INSERT INTO network_contact (network_id, kind, value) VALUES (3, 'phone', '1')"),
    ).rejects.toThrow('seen_source');
  });
});

test('settings are changed, removed and logged', async () => {
  await change((c) => setSetting(c, by, 'map_on', 'false'));
  await change((c) => setSetting(c, by, 'contact_email', null));
  expect(await getSettings(pool)).toEqual({ contactEmail: null, mapOn: false });
  expect(await history('setting', 'contact_email')).toEqual([
    { field: 'value', oldValue: 'contact@evmarg.example', newValue: null },
  ]);
});

test('after 24 months the history no longer says who, and the change stays', async () => {
  await pool.query("UPDATE audit_log SET at = '2024-12-22T12:00:00Z' WHERE id = 1");
  await pool.query("UPDATE audit_log SET at = '2024-12-23T12:00:00Z' WHERE id = 2");
  await pool.query(
    `UPDATE station_check SET checked_on = '2024-12-01', reviewed_on = '2024-12-22'
     WHERE record_id = (SELECT id FROM station_record WHERE source_ref = 'T1')`,
  );
  expect(await change((c) => clearOldStaffLinks(c, today))).toBe(2);
  expect(await change((c) => clearOldStaffLinks(c, today))).toBe(0);
  const { rows } = await pool.query('SELECT staff_id FROM audit_log WHERE id < 3 ORDER BY id');
  expect(rows).toEqual([{ staff_id: null }, { staff_id: 1 }]);
});

test('a change that fails half way leaves nothing behind', async () => {
  const failing = change(async (client) => {
    await client.query('DELETE FROM place');
    throw new Error('stop');
  });
  await expect(failing).rejects.toThrow('stop');
  const { rows } = await pool.query('SELECT count(*)::int AS places FROM place');
  expect(rows[0].places).toBe(2);
});

test('two changes at once run one after the other', async () => {
  const add = (name: string) => change((c) => networkForSpelling(c, by, name));
  const slugs = (await Promise.all([add('Same name'), add('same NAME')])).map(({ slug }) => slug);
  expect(slugs).toEqual(['same-name', 'same-name']);
});

describe('reference data cannot replace or join real data', () => {
  test('it is refused in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(loadReference(pool, today)).rejects.toThrow('never loaded in production');
    vi.unstubAllEnvs();
    expect(await holdsReferenceData(pool)).toBe(true);
  });

  const refused = () => expect(loadReference(pool, today)).rejects.toThrow('Use an empty database');
  /** Empty as after the migrations. */
  const empty = async () => {
    const { rows } = await pool.query<{ names: string }>(
      `SELECT string_agg(oid::regclass::text, ', ') AS names FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
         AND relname NOT IN ('schema_migration', 'connector_type', 'source')`,
    );
    // Not TRUNCATE CASCADE without a list: it would also empty tables left out here.
    await pool.query(`TRUNCATE ${rows[0]!.names}`);
    await pool.query("DELETE FROM source WHERE code NOT IN ('own', 'openstreetmap')");
  };

  test('it loads into an empty database, and again over its own data', async () => {
    await empty();
    expect(await holdsReferenceData(pool)).toBe(false);
    await loadReference(pool, today);
    await addReference(pool, 'growth', today);
    await addReference(pool, 'second-source', today);
    await loadReference(pool, today);
    expect(await heldStations(pool, 'own')).toHaveLength(9);
    expect(await heldStations(pool, 'f2')).toEqual([]);
  });

  const source = `INSERT INTO source (code, name, kind, credit_text)
    VALUES ('real', 'Real', 'community', 'Real')`;
  test.each([
    ['staff', "INSERT INTO staff (code, name) VALUES ('TEST-X', 'Someone')"],
    ['network', "INSERT INTO network (slug, name) VALUES ('real', 'Real')"],
    ['station', "INSERT INTO station (public_id, area_id) VALUES ('REAL', 1)"],
    ['source', source],
    ['import_run', "INSERT INTO import_run (source_id, file_sha256) VALUES (1, repeat('a', 64))"],
    ['daily_total', "INSERT INTO daily_total VALUES ('2026-12-23', 'search', 'all', 1)"],
    ['app_setting', "UPDATE app_setting SET value = 'false' WHERE name = 'map_on'"],
    ['station_record', "UPDATE station_record SET name = 'Corrected' WHERE source_ref = 'T1'"],
    ['source', "UPDATE source SET display = 'not_shown' WHERE code = 'own'"],
  ])('it is refused when somebody added or changed a row in %s', async (table, sql) => {
    await pool.query(sql);
    await refused();
    await expect(loadReference(pool, today)).rejects.toThrow(`in: ${table}. `);
    await expect(addReference(pool, 'growth', today)).rejects.toThrow('Use an empty database');
  });

  test('it is refused when a source is the only row in an empty database', async () => {
    await empty();
    await pool.query(source);
    await refused();
    expect((await pool.query("SELECT 1 FROM source WHERE code = 'real'")).rowCount).toBe(1);
  });

  test('a load that stops half way leaves the ID counters right', async () => {
    await expect(loadReference(pool, 'no date')).rejects.toThrow();
    await expect(resetReference(pool, 'no date')).rejects.toThrow();
    await change((c) => setSetting(c, by, 'map_on', 'false'));
    await pool.query("INSERT INTO staff (code, name) VALUES ('NEXT', 'Next')");
    expect(await history('setting', 'map_on')).toHaveLength(1);
    // And one that works still starts at 1.
    await resetReference(pool, today);
    const { rows } = await pool.query('SELECT min(id)::int AS first FROM audit_log');
    expect(rows).toEqual([{ first: 1 }]);
  });

  test('a row that somebody saves while the load runs is not lost', async () => {
    const other = await pool.connect();
    try {
      // Plain SQL, which does not wait its turn as inTransaction does.
      await other.query('BEGIN');
      await other.query("INSERT INTO staff (code, name) VALUES ('REAL', 'Someone')");
      await other.query("INSERT INTO daily_total VALUES ('2026-12-23', 'search', 'all', 1)");
      const load = loadReference(pool, today).then(
        () => 'loaded',
        (error: Error) => error.message,
      );
      await vi.waitFor(async () => {
        const { rows } = await pool.query('SELECT 1 FROM pg_locks WHERE NOT granted');
        expect(rows).not.toEqual([]);
      }, 10_000);
      await other.query('COMMIT');
      expect(await load).toContain('in: daily_total, staff.');
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
    const { rows } = await pool.query(
      "SELECT 1 FROM staff WHERE code = 'REAL' UNION ALL SELECT 1 FROM daily_total",
    );
    expect(rows).toHaveLength(2);
  });

  test('a load that cannot get its locks in time says so, and changes nothing', async () => {
    const before = await heldStations(pool, 'own');
    const quick = createPool(testDatabaseUrl(), { queryLimitMs: 1_000 });
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query("INSERT INTO staff (code, name) VALUES ('REAL', 'Someone')");
      const refusal = { constructor: DataProblem, message: expect.stringContaining(stillRunning) };
      await expect(loadReference(quick, today)).rejects.toMatchObject(refusal);
      await expect(addReference(quick, 'growth', today)).rejects.toMatchObject(refusal);
      const lock = 'LOCK TABLE staff IN SHARE ROW EXCLUSIVE MODE';
      await expect(
        inTransaction(pool, (c) => takeLock(c, lock), { lockWaitMs: 100 }),
      ).rejects.toMatchObject(refusal);
    } finally {
      await other.query('ROLLBACK');
      other.release();
      await quick.end();
    }
    expect(await heldStations(pool, 'own')).toEqual(before);
  });

  test('a load and plain SQL that wait for each other: one gives up with a clear message', async () => {
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      // The load takes station before staff, so this one holds what the load needs next.
      await other.query("INSERT INTO staff (code, name) VALUES ('REAL', 'Someone')");
      // PostgreSQL stops the one whose wait reaches this limit first. This makes that the load.
      await other.query("SET LOCAL deadlock_timeout = '20s'");
      const load = loadReference(pool, today).then(
        () => 'loaded',
        (error: unknown) => error,
      );
      await vi.waitFor(async () => {
        const { rows } = await pool.query('SELECT 1 FROM pg_locks WHERE NOT granted');
        expect(rows).not.toEqual([]);
      }, 10_000);
      await other.query("UPDATE station SET hidden_at = now(), hidden_reason = 'x'");
      await other.query('COMMIT');
      const error = await load;
      expect(error).toBeInstanceOf(DataProblem);
      expect((error as Error).message).toContain(stillRunning);
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
    expect((await pool.query("SELECT 1 FROM staff WHERE code = 'REAL'")).rowCount).toBe(1);
  });

  test('two loads at once run one after the other, and lose nothing', async () => {
    const before = await heldStations(pool, 'own');
    await Promise.all([loadReference(pool, today), loadReference(pool, today)]);
    expect(await heldStations(pool, 'own')).toEqual(before);
    await change((c) => setSetting(c, by, 'map_on', 'false'));
    expect(await history('setting', 'map_on')).toHaveLength(1);
  });

  test('it is refused when the marker is gone', async () => {
    await pool.query("DELETE FROM app_setting WHERE name = 'reference_data'");
    await refused();
    expect(await heldStations(pool, 'own')).toHaveLength(9);
  });

  test('the reset for tests needs a database whose name ends in _test', async () => {
    const other = new URL(testDatabaseUrl());
    other.pathname = '/postgres';
    const otherPool = createPool(other.href);
    await expect(resetReference(otherPool, today)).rejects.toThrow('ends in _test');
    await otherPool.end();
    vi.stubEnv('NODE_ENV', 'production');
    await expect(resetReference(pool, today)).rejects.toThrow('never loaded in production');
    vi.unstubAllEnvs();
  });
});

describe('time limits', () => {
  test('a query that takes too long is stopped', async () => {
    const quick = createPool(testDatabaseUrl(), { queryLimitMs: 100 });
    await expect(quick.query('SELECT pg_sleep(20)')).rejects.toMatchObject({ code: '57014' });
    await quick.end();
  });

  test('a change does not wait for ever behind another one', async () => {
    const add = (client: PoolClient) => networkForSpelling(client, by, 'Late');
    await change(async () => {
      await expect(inTransaction(pool, add, { lockWaitMs: 100 })).rejects.toThrow(
        'Another change is still running',
      );
    });
    expect((await inTransaction(pool, add, { lockWaitMs: 100 })).isNew).toBe(true);
  });

  test('every migration waits 5 seconds at most for a lock, up and down', () => {
    const folder = resolve(import.meta.dirname, '../../migrations');
    for (const name of readdirSync(folder).filter((file) => file.endsWith('.sql'))) {
      const parts = readFileSync(resolve(folder, name), 'utf8').split(
        /^-- (?:Up|Down) Migration$/m,
      );
      expect(parts, name).toHaveLength(3);
      for (const part of parts.slice(1)) {
        expect(part.trimStart().startsWith("SET LOCAL lock_timeout = '5s';"), name).toBe(true);
      }
    }
  });
});

test('a place list and a refused import can be logged (AC-35, FC-11)', async () => {
  await change((c) =>
    writeAudit(c, by, 'place', 'places.csv', [{ field: 'places', oldValue: '2', newValue: '3' }]),
  );
  await change((c) =>
    writeAudit(c, by, 'import', 'own', [{ field: 'refused', oldValue: null, newValue: 'x' }]),
  );
  expect(await history('place', 'places.csv')).toHaveLength(1);
  expect(await history('import', 'own')).toHaveLength(1);
});

describe('rights of the two programs', () => {
  /** Runs as the role in a transaction that is undone, so no role stays on this computer. */
  async function asRole<T>(role: string, work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const name of ['evmarg_api', 'evmarg_command']) {
        const { rows } = await client.query('SELECT to_regrole($1) AS found', [name]);
        if (rows[0].found === null) await client.query(`CREATE ROLE ${name}`);
      }
      await client.query('CALL grant_program_rights()');
      await client.query(`SET LOCAL ROLE ${role}`);
      return await work(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }
  const as = (role: 'evmarg_api' | 'evmarg_command', statements: string[]) =>
    asRole(role, async (client) => {
      const answers: string[] = [];
      for (const statement of statements) {
        await client.query('SAVEPOINT one');
        answers.push(
          await client.query(statement).then(
            () => 'allowed',
            (error: Error) =>
              error.message.includes('permission denied') ? 'denied' : error.message,
          ),
        );
        await client.query('ROLLBACK TO one');
      }
      return answers;
    });
  const total = "INSERT INTO daily_total VALUES ('2026-12-23', 'search', 'all', 1)";
  const addTwice = `${total} ON CONFLICT (day, metric, bucket) DO UPDATE SET count = 2`;

  test('the API can give every answer of the contract', async () => {
    await asRole('evmarg_api', async (client) => {
      const states = await loadStates(client);
      const filters = {
        connectorTypes: [],
        networks: [],
        minPowerKw: null,
        hideOutOfService: true,
        includeLightVehicle: false,
      };
      const origin = { kind: 'place' as const, placeId: 'test-village' };
      const request = { intent: 'new' as const, origin, radiusKm: 25 as const, filters };
      const { result, totals } = await search(client, states, today, request);
      expect(result.total).toBe(1);
      await addTotals(client, today, totals);
      await addTotals(client, today, totals);
      expect(await searchPlaces(client, states, 'test')).toHaveLength(2);
      expect((await getStation(client, today, 'T1')).network?.phone).toBe('1800 000 0001');
      expect((await getState(client, states, today, 'test-state')).areas).toHaveLength(3);
      expect((await getFilters(client, today)).networks).toHaveLength(3);
      expect((await getNetworks(client, states, today)).networks).toHaveLength(2);
      expect((await getAboutData(client)).listUpdatedOn).toBe('2026-12-17');
      expect((await getSettings(client)).mapOn).toBe(true);
    });
  });

  test('the API reads public data and writes only the totals', async () => {
    const allowed = [
      "SELECT * FROM visible_station('2026-12-23')",
      'SELECT * FROM place',
      addTwice,
    ];
    expect(await as('evmarg_api', allowed)).toEqual(['allowed', 'allowed', 'allowed']);
    const denied = [
      'SELECT * FROM staff',
      'SELECT * FROM audit_log',
      'SELECT collector_id FROM station_check',
      'SELECT report FROM import_run',
      'SELECT * FROM coverage_check',
      'SELECT * FROM duplicate_decision',
      'SELECT * FROM network_alias',
      "UPDATE station SET hidden_reason = 'x'",
      'DELETE FROM place',
      'DELETE FROM daily_total',
      "INSERT INTO app_setting VALUES ('a', 'b')",
      'CREATE TABLE extra (id int)',
      'CALL grant_program_rights()',
    ];
    expect(await as('evmarg_api', denied)).toEqual(denied.map(() => 'denied'));
  });

  test('the command changes data but not the history or the tables', async () => {
    const allowed = [
      "INSERT INTO staff (code, name) VALUES ('X', 'X')",
      "INSERT INTO audit_log (entity, entity_id, reason) VALUES ('area', 'x', 'x')",
      'UPDATE audit_log SET staff_id = NULL',
      'DELETE FROM place',
    ];
    expect(await as('evmarg_command', allowed)).toEqual(allowed.map(() => 'allowed'));
    const denied = [
      "UPDATE audit_log SET reason = 'x'",
      'DELETE FROM audit_log',
      'DROP TABLE place',
      'TRUNCATE station CASCADE',
    ];
    const answers = await as('evmarg_command', denied);
    expect(answers.slice(0, 2)).toEqual(['denied', 'denied']);
    expect(answers[2]).toContain('must be owner');
    expect(answers[3]).toBe('denied');
  });
});
