// QA, T18: what saveStation and saveArea refuse, what they write in the log, and reference loads that
// fail or run beside other work. Expected values come from AC-2, AC-95, BR-5, BR-19 and the acceptance
// text of T18, not from the code.
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PoolClient } from 'pg';
import {
  networkForSpelling,
  reassignStations,
  saveArea,
  saveState,
  setAreaStatus,
  setSetting,
} from '../src/db/changes.ts';
import { getStation } from '../src/db/lists.ts';
import { createPool, inTransaction } from '../src/db/pool.ts';
import { heldStations, saveStation, type HeldStation } from '../src/db/records.ts';
import { addReference, loadReference, resetReference } from '../src/db/reference.ts';
import { search } from '../src/db/search.ts';
import { loadStates } from '../src/db/states.ts';
import { addTotals } from '../src/db/totals.ts';
import type { StationRecord } from '../src/domain/records.ts';
import { testDatabaseUrl } from '../src/env.ts';

const pool = createPool(testDatabaseUrl());
const today = '2026-12-24';
const by = { staffId: 1, reason: 'QA T18' };

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

const change = <T>(work: (client: PoolClient) => Promise<T>) => inTransaction(pool, work);
const held = async (id: string, source = 'own'): Promise<HeldStation> =>
  (await heldStations(pool, source)).find((station) => station.id === id)!;
const save = (next: StationRecord, from?: HeldStation, source = 'own') =>
  change((c) => saveStation(c, by, source, next, from, today));
const log = async (id: string, entity = 'station') =>
  (
    await pool.query<{ field: string; old: string | null; new: string | null }>(
      `SELECT field, old_value AS old, new_value AS new FROM audit_log
       WHERE entity = $1 AND entity_id = $2 AND reason = 'QA T18' ORDER BY id`,
      [entity, id],
    )
  ).rows;

type Box = [west: number, south: number, east: number, north: number];
const ring = ([w, s, e, n]: Box) => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];
const area = (slug: string, box: Box, hole?: Box, type: 'city' | 'highway' = 'city') => ({
  slug,
  state: 'test-state',
  name: slug,
  type,
  roadLine:
    type === 'city'
      ? null
      : {
          type: 'LineString' as const,
          coordinates: [
            [box[0], box[1]],
            [box[0], box[3]],
          ],
        },
  reference: { name: 'Corner', lat: box[1], lon: box[0] },
  boundary: { type: 'Polygon' as const, coordinates: hole ? [ring(box), ring(hole)] : [ring(box)] },
});
const cityBox = (north: number): Box => [-0.05, -0.05, 0.05, north];

/** Where a driver can find the station: its page, a search beside it (AC-2) and its area (AC-95). */
async function shown(id: string, areaSlug = 'test-city') {
  const { lat, lon } = (await held(id)) ?? (await held(id, 'f1'));
  const states = await loadStates(pool);
  const filters = {
    connectorTypes: [],
    networks: [],
    minPowerKw: null,
    hideOutOfService: false,
    includeLightVehicle: true,
  };
  const page = await getStation(pool, today, id).then(
    () => true,
    () => false,
  );
  const near = await search(pool, states, today, {
    intent: 'new',
    origin: { kind: 'device', lat, lon },
    radiusKm: 5,
    filters,
  });
  const browse = await search(pool, states, today, {
    intent: 'new',
    origin: { kind: 'area', state: 'test-state', area: areaSlug },
    radiusKm: null,
    filters,
  });
  const has = (found: typeof near) => found.result.stations.some((station) => station.id === id);
  return { page, near: has(near), browse: has(browse) };
}
const everywhere = { page: true, near: true, browse: true };
const nowhere = { page: false, near: false, browse: false };

describe('the area must hold the position (AC-2, AC-95, BR-5)', () => {
  test('a new station outside its area is refused, and leaves nothing behind', async () => {
    const t1 = await held('T1');
    const counts = async () =>
      (
        await pool.query(
          `SELECT (SELECT count(*) FROM station) AS s, (SELECT count(*) FROM station_record) AS r,
             (SELECT count(*) FROM connector) AS c, (SELECT count(*) FROM audit_log) AS a`,
        )
      ).rows;
    const before = await counts();
    for (const at of [
      { lat: 9, lon: 9 },
      { lat: 0.25 + 1e-5, lon: 0 },
      { lat: 0, lon: -0.05 - 1e-5 },
      { lat: 0, lon: 0, area: 'test-highway' },
      { lat: -1, lon: 0 },
    ]) {
      await expect(save({ ...t1, id: 'NEW', sourceRef: 'NEW', ...at })).rejects.toThrow(
        'does not hold its position',
      );
    }
    expect(await counts()).toEqual(before);
  });

  test.each([
    ['north edge', 0.25, 0],
    ['corner', -0.05, -0.05],
    ['inside', 0.1, 0.01],
  ])('on the %s it is accepted and shown', async (_name, lat, lon) => {
    const t1 = await held('T1');
    await save({ ...t1, id: 'NEW', sourceRef: 'NEW', lat, lon });
    expect(await shown('NEW')).toEqual(everywhere);
  });

  test('a hole in the area is outside it, and its edge is inside', async () => {
    const t1 = await held('T1');
    await change((c) => saveArea(c, by, area('test-city', cityBox(0.25), [0.02, 0.1, 0.04, 0.12])));
    const at = (id: string, lon: number) => save({ ...t1, id, sourceRef: id, lat: 0.11, lon });
    await expect(at('HOLE', 0.03)).rejects.toThrow('does not hold its position');
    expect((await at('EDGE', 0.02)).saved).toBe('added');
  });

  test('moving a held station outside, or naming another area, changes nothing', async () => {
    const t1 = await held('T1');
    for (const wrong of [{ lat: 5 }, { lon: 0.06 }, { area: 'test-town' }, { lat: 0.4 }]) {
      await expect(save({ ...t1, ...wrong }, t1)).rejects.toThrow('does not hold its position');
    }
    expect(await held('T1')).toEqual(t1);
    expect(await log('T1')).toEqual([]);
  });

  test('the same rule for an outside source', async () => {
    const t4 = await held('T4', 'f1');
    await expect(save({ ...t4, lat: 0.4 }, t4, 'f1')).rejects.toThrow('does not hold its position');
    expect(await held('T4', 'f1')).toEqual(t4);
  });

  test('position and area changed together are saved and logged', async () => {
    const t1 = await held('T1');
    const { changes } = await save({ ...t1, lat: 0.3, area: 'test-highway' }, t1);
    expect(changes.map(({ field }) => field).sort()).toEqual(['area', 'lat']);
    expect(await log('T1')).toEqual([
      { field: 'area', old: 'test-city', new: 'test-highway' },
      { field: 'lat', old: '0.01', new: '0.3' },
    ]);
    expect(await shown('T1', 'test-highway')).toEqual(everywhere);
    expect((await shown('T1', 'test-city')).browse).toBe(false);
  });

  test('an area changed earlier in the same transaction counts', async () => {
    const t5 = await held('T5');
    await expect(
      change(async (c) => {
        await saveArea(c, by, area('test-city', cityBox(0.15)));
        return saveStation(c, by, 'own', { ...t5, name: 'Late' }, t5, today);
      }),
    ).rejects.toThrow('does not hold its position');
    expect(await shown('T5')).toEqual(everywhere);
  });
});

describe('a stale area flag (BR-5)', () => {
  const resize = (north: number) =>
    change(async (c) => {
      await saveArea(c, by, area('test-city', cityBox(north)));
      return reassignStations(c, by);
    });

  test('a copy from before the station left is refused for every kind of change', async () => {
    const old = await held('T5');
    await resize(0.15);
    for (const edit of [{ name: 'New' }, { lat: 0.1 }, { sourceRef: 'NEW' }, {}]) {
      await expect(save({ ...old, ...edit }, old)).rejects.toThrow('after it was read');
    }
    expect(await shown('T5')).toEqual(nowhere);
  });

  test('a copy from before the station came back is refused too', async () => {
    await resize(0.15);
    const old = await held('T5');
    expect(old.inArea).toBe(false);
    await resize(0.25);
    await expect(save({ ...old, name: 'New' }, old)).rejects.toThrow('after it was read');
    expect(await shown('T5')).toEqual(everywhere);
  });

  test('other changes to a station in no area are saved and do not show it', async () => {
    await resize(0.15);
    const old = await held('T5');
    await save({ ...old, name: 'New name', sourceRef: 'NEW' }, old);
    expect(await held('T5')).toMatchObject({ name: 'New name', sourceRef: 'NEW', inArea: false });
    expect(await shown('T5')).toEqual(nowhere);
    expect((await log('T5')).map(({ field }) => field)).toEqual(['inArea', 'sourceRef', 'name']);
  });

  test('without a held copy, an unchanged position stays hidden and a wrong one is refused', async () => {
    await resize(0.15);
    const old = await held('T5');
    await save({ ...old, name: 'New name' });
    expect(await shown('T5')).toEqual(nowhere);
    await expect(save({ ...old, lat: 0.16 })).rejects.toThrow('does not hold its position');
    await save({ ...(await held('T5')), lat: 0.14 });
    expect(await shown('T5')).toEqual(everywhere);
    expect((await log('T5')).slice(-2)).toEqual([
      { field: 'lat', old: String(old.lat), new: '0.14' },
      { field: 'inArea', old: 'false', new: 'true' },
    ]);
  });

  test('a corrected position does not show a hidden station', async () => {
    await resize(0.15);
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'QA' WHERE public_id = 'T5'",
    );
    const old = await held('T5');
    await save({ ...old, lat: 0.14 }, old);
    expect(await shown('T5')).toEqual(nowhere);
  });

  test('a boundary change and saves of the same station at once never show it wrongly', async () => {
    for (let round = 0; round < 5; round += 1) {
      await resetReference(pool, today);
      const old = await held('T5');
      const saves = [0.19, 0.18, 0.17].map((lat) => () => save({ ...old, lat }, old));
      const shrink = () => change((c) => saveArea(c, by, area('test-city', cityBox(0.15))));
      const work: (() => Promise<unknown>)[] = [...saves];
      work.splice(round % 4, 0, shrink);
      const results = await Promise.allSettled(work.map((start) => start()));
      const refused = results.flatMap((r) => (r.status === 'rejected' ? [String(r.reason)] : []));
      // One copy can be used once at most.
      expect(refused.length).toBeGreaterThanOrEqual(2);
      for (const reason of refused) expect(reason).toContain('after it was read');
      expect((await held('T5')).inArea).toBe(false);
      expect(await shown('T5')).toEqual(nowhere);
    }
  });

  test('a station in no area that moves into another area is shown there, and both changes are logged', async () => {
    await resize(0.15);
    const old = await held('T5');
    await save({ ...old, lat: 0.3, area: 'test-highway' }, old);
    expect(await shown('T5', 'test-highway')).toEqual(everywhere);
    expect((await log('T5')).slice(1)).toEqual([
      { field: 'area', old: 'test-city', new: 'test-highway' },
      { field: 'lat', old: String(old.lat), new: '0.3' },
      { field: 'inArea', old: 'false', new: 'true' },
    ]);
  });

  test('after 120 random changes, area, flag and log agree with the map', async () => {
    let seed = 20261225;
    const random = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) / 2 ** 24;
    };
    const pick = <T>(from: T[]): T => from[Math.floor(random() * from.length)]!;
    const start = new Map((await heldStations(pool, 'own')).map((s) => [s.id, s]));
    const ids = [...start.keys()];
    const outcomes = { done: 0, refused: 0 };
    const step = async (): Promise<void> => {
      const [kind, id, slug] = [random(), pick(ids), pick(['test-city', 'test-town', 'new-city'])];
      const [a, b, lat] = [random() * 0.6 - 0.1, random() * 0.6 - 0.1, random() * 0.6 - 0.1];
      const work =
        kind < 0.4
          ? change((c) =>
              saveArea(c, by, area(slug, [-0.05, Math.min(a, b), 0.05, Math.max(a, b) + 0.01])),
            )
          : save({ ...(await held(id)), lat, area: pick(['test-city', 'test-highway']) });
      await work.then(
        () => (outcomes.done += 1),
        (error: Error) => {
          outcomes.refused += 1;
          expect(error.message).toMatch(/does not hold its position/);
        },
      );
    };
    for (let i = 0; i < 30; i += 1) await Promise.all([step(), step(), step(), step()]);
    expect(outcomes.done).toBeGreaterThan(30);
    expect(outcomes.refused).toBeGreaterThan(5);

    const { rows: boxes } = await pool.query<{ slug: string; ring: number[][] }>(
      "SELECT slug, boundary->'coordinates'->0 AS ring FROM area",
    );
    const holds = (slug: string, { lat, lon }: { lat: number; lon: number }) => {
      const corners = boxes.find((box) => box.slug === slug)!.ring;
      const [xs, ys] = [corners.map((at) => at[0]!), corners.map((at) => at[1]!)];
      const near = 1e-9;
      return (
        lon >= Math.min(...xs) - near &&
        lon <= Math.max(...xs) + near &&
        lat >= Math.min(...ys) - near &&
        lat <= Math.max(...ys) + near
      );
    };
    for (const id of ids) {
      const now = await held(id);
      const anywhere = boxes.some(({ slug }) => holds(slug, now));
      expect({ id, inArea: now.inArea }).toEqual({ id, inArea: anywhere });
      if (now.inArea) expect(holds(now.area, now), `${id} in ${now.area}`).toBe(true);
      // The log, played from the start, must lead to what is held, with no step missing.
      const value = { ...start.get(id)! } as unknown as Record<string, unknown>;
      for (const { field, old, new: next } of await log(id)) {
        expect(old, `${id} ${field}`).toBe(String(value[field]));
        value[field] = next;
      }
      for (const field of ['area', 'lat', 'inArea'] as const) {
        expect(String(value[field]), `${id} ${field}`).toBe(String(now[field]));
      }
    }
  });
});

describe('saveArea keeps the stations right by itself', () => {
  test('several areas in one change, without reassignStations', async () => {
    // The city gives up its north to a new covered highway in the same change.
    await change(async (c) => {
      await saveArea(c, by, area('test-city', cityBox(0.15)));
      await saveArea(c, by, area('test-highway', [-0.05, 0.15, 0.05, 0.45], undefined, 'highway'));
    });
    expect(await held('T5')).toMatchObject({ area: 'test-highway', inArea: true });
    expect(await shown('T5', 'test-highway')).toEqual(everywhere);
    expect(await log('T5')).toEqual([{ field: 'area', old: 'test-city', new: 'test-highway' }]);
  });

  test('a later saveArea after reassignStations still counts', async () => {
    await change(async (c) => {
      await saveArea(c, by, area('test-city', cityBox(0.25)));
      await reassignStations(c, by);
      await saveArea(c, by, area('test-city', cityBox(0.15)));
    });
    expect(await shown('T5')).toEqual(nowhere);
  });

  test('two changes of areas at the same time leave every station as BR-19 says', async () => {
    await Promise.all([
      change((c) => saveArea(c, by, area('test-city', cityBox(0.15)))),
      change((c) =>
        saveArea(c, by, area('test-highway', [-0.05, 0.15, 0.05, 0.45], undefined, 'highway')),
      ),
    ]);
    expect(await held('T5')).toMatchObject({ area: 'test-highway', inArea: true });
  });

  test('a state changed alone moves nothing', async () => {
    const before = await heldStations(pool, 'own');
    await change((c) =>
      saveState(c, by, {
        slug: 'test-state',
        name: 'Test State',
        boundary: { type: 'Polygon', coordinates: [ring([-0.5, -2, 0.5, 0.7])] },
      }),
    );
    expect(await heldStations(pool, 'own')).toEqual(before);
  });
});

describe('source IDs', () => {
  test('two stations cannot swap or share one, and the old ID is free afterwards', async () => {
    const [t1, t2] = [await held('T1'), await held('T2')];
    await expect(save({ ...t1, sourceRef: 'T2' }, t1)).rejects.toThrow('already uses "T2"');
    expect([await held('T1'), await held('T2')]).toEqual([t1, t2]);
    await save({ ...t1, sourceRef: 'X' }, t1);
    await save({ ...t2, sourceRef: 'T1' }, t2);
    expect((await held('T1')).sourceRef).toBe('X');
    expect((await held('T2')).sourceRef).toBe('T1');
    // The copy that still says T1 would now find T2. It must not write there.
    await expect(save({ ...t1, name: 'Wrong one' }, t1)).rejects.toThrow('after it was read');
    expect((await held('T2')).name).toBe(t2.name);
    expect(await log('T1')).toEqual([{ field: 'sourceRef', old: 'T1', new: 'X' }]);
  });

  test('an outside source: saved, logged, and connectors and checks stay', async () => {
    const t4 = await held('T4', 'f1');
    await save({ ...t4, sourceRef: 'osm/123' }, t4, 'f1');
    expect(await held('T4', 'f1')).toEqual({ ...t4, sourceRef: 'osm/123' });
    expect(await log('T4')).toEqual([{ field: 'sourceRef', old: 'T4', new: 'osm/123' }]);
  });
});

describe('dates', () => {
  const wrong = [
    '1/1/2027',
    '01-01-2027',
    '2027/01/01',
    '20270101',
    '2027-1-1',
    '2027-01-01T00:00:00Z',
    '(2027-01-01)',
    ' 2026-12-01',
    '2026-12-01 ',
    '2026-12-01\n',
    '\t2026-12-01',
    '+2026-12-01',
    '2026-12-01 BC',
    '2026-02-29',
    '2026-11-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '0000-01-01',
    '10000-01-01',
    'infinity',
    '-infinity',
    'today',
    'now',
    'epoch',
    'Jan 1 2027',
    '2026-W01-1',
    '２０２６-12-01',
    '',
  ];
  test('each other form is refused in every date of a station', async () => {
    const t1 = await held('T1');
    const accepted: string[] = [];
    for (const date of wrong) {
      const parts: Record<string, Partial<StationRecord>> = {
        confirmedOn: { confirmedOn: date, check: { ...t1.check!, checkedOn: date } },
        reviewedOn: { check: { ...t1.check!, reviewedOn: date } },
        priceSeenOn: { priceText: 'Rs 18', priceSeenOn: date },
      };
      for (const [field, part] of Object.entries(parts)) {
        const answer = await save({ ...t1, ...part }, t1).then(
          () => 'saved',
          (error: Error) => error.message,
        );
        if (!answer.includes('is not a date written YYYY-MM-DD')) {
          accepted.push(`${field} ${JSON.stringify(date)}: ${answer}`);
        }
      }
    }
    expect(accepted).toEqual([]);
    expect(await held('T1')).toEqual(t1);
  });

  test('an outside source cannot send a future or badly written date either', async () => {
    const t4 = await held('T4', 'f1');
    for (const part of [
      { confirmedOn: '1/1/2027' },
      { confirmedOn: '2026-12-25' },
      { priceText: 'Rs 1', priceSeenOn: '2026-12-25' },
    ]) {
      await expect(save({ ...t4, ...part }, t4, 'f1')).rejects.toThrow(/YYYY-MM-DD|in the future/);
    }
    expect(await held('T4', 'f1')).toEqual(t4);
  });

  test('a price date: today and long ago are saved, tomorrow is refused, for new stations too', async () => {
    const t1 = await held('T1');
    const fresh = (id: string, priceSeenOn: string) =>
      save({ ...t1, id, sourceRef: id, priceText: 'Rs 18', priceSeenOn });
    await expect(fresh('TOMORROW', '2026-12-25')).rejects.toThrow('in the future');
    await fresh('TODAY', today);
    await fresh('LEAP', '2024-02-29');
    expect((await held('TODAY')).priceSeenOn).toBe(today);
    expect((await held('LEAP')).priceSeenOn).toBe('2024-02-29');
  });

  test('"tomorrow" for a price goes by India, not UTC', async () => {
    const t1 = await held('T1');
    const seen = () =>
      change((c) =>
        saveStation(c, by, 'own', { ...t1, priceText: 'Rs 18', priceSeenOn: '2026-12-25' }, t1),
      );
    vi.useFakeTimers({ now: new Date('2026-12-24T18:29:59Z'), toFake: ['Date'] });
    try {
      await expect(seen()).rejects.toThrow('in the future');
      vi.setSystemTime(new Date('2026-12-24T18:30:00Z'));
      expect((await seen()).saved).toBe('changed');
    } finally {
      vi.useRealTimers();
    }
  });

  test('the date an area was verified is checked in the same way', async () => {
    for (const date of ['1/1/2027', ' 2026-12-01', 'infinity', '2026-02-30', '']) {
      await expect(
        change((c) => setAreaStatus(c, by, 'test-town', 'verified', date)),
      ).rejects.toThrow('YYYY-MM-DD');
    }
    expect(await log('test-town', 'area')).toEqual([]);
  });
});

describe('reference loads that fail or run beside other work', () => {
  /** Everything the loader replaces, as text, and where each ID counter stands. */
  async function everything() {
    const { rows: tables } = await pool.query<{ name: string }>(
      `SELECT relname AS name FROM pg_class WHERE relnamespace = 'public'::regnamespace
         AND relkind = 'r' ORDER BY 1`,
    );
    const content: Record<string, unknown> = {};
    for (const { name } of tables) {
      const { rows } = await pool.query<{ text: string }>(
        `SELECT coalesce(string_agg(t::text, E'\n' ORDER BY t::text), '') AS text FROM ${name} t`,
      );
      content[name] = rows[0]!.text;
    }
    return content;
  }
  /** Tables whose next ID is one that a row already has. */
  async function clashes(): Promise<string[]> {
    const { rows } = await pool.query<{ name: string; counter: string }>(
      `SELECT c.relname AS name, pg_get_serial_sequence(c.relname, 'id') AS counter
       FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'id'
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attidentity <> ''`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(9);
    const wrong: string[] = [];
    for (const { name, counter } of rows) {
      const { rows: found } = await pool.query<{ clash: boolean }>(
        `SELECT coalesce((SELECT max(id) FROM ${name}), 0) >=
           last_value + CASE WHEN is_called THEN 1 ELSE 0 END AS clash FROM ${counter}`,
      );
      if (found[0]!.clash) wrong.push(name);
    }
    return wrong;
  }
  const messageOf = (work: Promise<unknown>) =>
    work.then(
      () => 'done',
      (error: Error) => error.message,
    );
  const waiting = () =>
    vi.waitFor(async () => {
      const { rows } = await pool.query('SELECT 1 FROM pg_locks WHERE NOT granted');
      expect(rows).not.toEqual([]);
    }, 10_000);

  /** Lets a load run until a statement that starts with this, then ends its connection or fails. */
  async function stopAt(start: string, how: 'cut' | 'fail', load = loadReference) {
    const other = createPool(testDatabaseUrl());
    const connect = other.connect.bind(other) as () => Promise<PoolClient>;
    let reached = false;
    other.connect = (async () => {
      const client = await connect();
      client.on('error', () => undefined);
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      client.query = (async (...args: unknown[]) => {
        const done = await query(...args);
        if (!reached && String(args[0]).trimStart().startsWith(start)) {
          reached = true;
          if (how === 'fail') throw new Error('stopped by the test');
          const { rows } = (await query('SELECT pg_backend_pid() AS pid')) as {
            rows: { pid: number }[];
          };
          await pool.query('SELECT pg_terminate_backend($1)', [rows[0]!.pid]);
        }
        return done;
      }) as typeof client.query;
      return client;
    }) as typeof other.connect;
    const message = await messageOf(load(other, today));
    await other.end();
    expect(reached, `never came to ${start}`).toBe(true);
    expect(message).not.toBe('done');
  }

  test.each<[string, 'cut' | 'fail']>([
    ['LOCK TABLE', 'cut'],
    ['DELETE FROM audit_log', 'cut'],
    ['ALTER SEQUENCE', 'cut'],
    ['ALTER SEQUENCE', 'fail'],
    ['UPDATE source', 'cut'],
    ['INSERT INTO staff', 'fail'],
    ['WITH added', 'cut'],
    ['INSERT INTO import_run', 'cut'],
    ['INSERT INTO import_run', 'fail'],
  ])('stopped after "%s" (%s): same data, right counters, and work goes on', async (at, how) => {
    await change((c) => networkForSpelling(c, by, 'Extra'));
    await resetReference(pool, today);
    const before = await everything();
    await stopAt(at, how);
    expect(await everything()).toEqual(before);
    expect(await clashes()).toEqual([]);
    const t1 = await held('T1');
    await save({ ...t1, id: 'NEW', sourceRef: 'NEW' });
    await change((c) => networkForSpelling(c, by, 'Extra'));
    await pool.query("INSERT INTO staff (code, name) VALUES ('NEW', 'New')");
  });

  test('a stopped resetReference and addReference lose nothing either', async () => {
    const before = await everything();
    await stopAt('ALTER SEQUENCE', 'cut', resetReference);
    await stopAt('WITH added', 'cut', (p, on) => addReference(p, 'growth', on));
    expect(await everything()).toEqual(before);
    expect(await clashes()).toEqual([]);
    await loadReference(pool, today);
  });

  test('five loads and an extra file at once: nothing lost, nothing double', async () => {
    const before = await heldStations(pool, 'own');
    const answers = await Promise.all([
      ...Array.from({ length: 5 }, () => messageOf(loadReference(pool, today))),
      messageOf(addReference(pool, 'growth', today)),
    ]);
    expect(answers).toEqual(Array(6).fill('done'));
    await loadReference(pool, today);
    expect(await heldStations(pool, 'own')).toEqual(before);
    expect(await clashes()).toEqual([]);
  });

  test('a load that waits for another change then refuses, and keeps that change', async () => {
    let load: Promise<string> | undefined;
    await change(async (c) => {
      const t1 = (await heldStations(c, 'own')).find(({ id }) => id === 'T1')!;
      await saveStation(c, by, 'own', { ...t1, name: 'Somebody was here' }, t1, today);
      load = messageOf(loadReference(pool, today));
      await waiting();
    });
    expect(await load).toContain('Loading would delete it');
    expect((await held('T1')).name).toBe('Somebody was here');
  });

  test.each<[string, (client: PoolClient) => Promise<unknown>, string]>([
    ['staff', (c) => c.query("INSERT INTO staff (code, name) VALUES ('REAL', 'x')"), 'staff'],
    ['a total', (c) => addTotals(c, today, [{ metric: 'search', bucket: 'all' }]), 'daily_total'],
    [
      'a source',
      (c) =>
        c.query(`INSERT INTO source (code, name, kind, display, licence_name, licence_url, credit_text)
          SELECT 'real', 'Real', kind, 'not_shown', licence_name, licence_url, credit_text
          FROM source WHERE code = 'f1'`),
      'source',
    ],
    [
      'an edit',
      (c) =>
        c.query("UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE public_id = 'T1'"),
      'station',
    ],
    ['a place', (c) => c.query('UPDATE place SET name = name'), 'place'],
  ])('plain SQL that is not finished when a load starts: %s', async (_name, write, table) => {
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      const done = (await write(other)) as { rowCount?: number } | undefined;
      if (done) expect(done.rowCount).toBeGreaterThan(0);
      const load = messageOf(loadReference(pool, today));
      await waiting();
      await other.query('COMMIT');
      expect(await load).toContain(`in: ${table}.`);
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
    expect(await messageOf(loadReference(pool, today))).toContain(`in: ${table}.`);
  });

  test('drivers can read during a load, and their totals are counted after it', async () => {
    const totals = async () =>
      (await pool.query<{ count: number }>('SELECT count::int FROM daily_total')).rows;
    let counted: Promise<void> | undefined;
    const seen: string[] = [];
    const watched = createPool(testDatabaseUrl());
    try {
      const connect = watched.connect.bind(watched) as () => Promise<PoolClient>;
      watched.connect = (async () => {
        const client = await connect();
        const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
        client.query = (async (...args: unknown[]) => {
          const done = await query(...args);
          if (String(args[0]).startsWith('ALTER SEQUENCE')) {
            counted = addTotals(pool, today, [{ metric: 'search', bucket: 'all' }]);
            seen.push((await getStation(pool, today, 'T1')).id);
            await waiting();
          }
          return done;
        }) as typeof client.query;
        return client;
      }) as typeof watched.connect;
      await loadReference(watched, today);
      await counted;
    } finally {
      await watched.end();
    }
    expect(seen).toEqual(['T1']);
    expect(await totals()).toEqual([{ count: 1 }]);
  });

  test('two loads into an empty database at once', async () => {
    const { rows } = await pool.query<{ name: string }>(
      `SELECT relname AS name FROM pg_class WHERE relnamespace = 'public'::regnamespace
         AND relkind = 'r' AND relname NOT IN ('schema_migration', 'connector_type', 'source')`,
    );
    await pool.query(`TRUNCATE ${rows.map(({ name }) => name).join(', ')} CASCADE`);
    await pool.query("DELETE FROM source WHERE code NOT IN ('own', 'openstreetmap')");
    const answers = await Promise.all([1, 2].map(() => messageOf(loadReference(pool, today))));
    expect(answers).toEqual(['done', 'done']);
    expect(await heldStations(pool, 'own')).not.toEqual([]);
    expect(await clashes()).toEqual([]);
  });

  test('no last step of a load runs in a later change', async () => {
    await loadReference(pool, today);
    await change((c) => setSetting(c, by, 'map_on', 'false'));
    const { rows } = await pool.query("SELECT entity FROM audit_log WHERE reason = 'QA T18'");
    expect(rows).toEqual([{ entity: 'setting' }]);
  });
});
