import { spawnSync } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { Command, CommanderError } from 'commander';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CommandError } from '../command.ts';
import { getFilters, getSettings, getState, getStation } from '../db/lists.ts';
import { searchPlaces } from '../db/places.ts';
import { createPool, inTransaction } from '../db/pool.ts';
import { heldStations } from '../db/records.ts';
import { addReference, resetReference } from '../db/reference.ts';
import { loadStates } from '../db/states.ts';
import { addTotals } from '../db/totals.ts';
import { addDays, dateInIndia } from '../domain/dates.ts';
import { testDatabaseUrl } from '../env.ts';
import { createApiRolePool } from '../http/testing.ts';
import { applyImport, checkImport } from '../import/run.ts';
import { csvFile, row, type Row } from '../import/testing.ts';
import { saveGeo, readGeoFile, tryGeo } from './geo.ts';
import { addCommands } from './index.ts';
import { loadPlaces, readPlaces } from './place.ts';

const pool = createPool(testDatabaseUrl());
// The commands take the real date, so the reference data is made for today.
const today = dateInIndia();
const daysAgo = (days: number) => addDays(today, -days);
const account = userInfo().username;
const by = { staffId: 1, reason: 'Test' };

const beMaintainer = () =>
  pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);

beforeEach(async () => {
  await resetReference(pool, today);
  await beMaintainer();
  vi.stubEnv('DATABASE_URL', testDatabaseUrl());
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(() => pool.end());

/** Runs one command inside this process, which is much quicker than starting a program. */
async function evmarg(...args: string[]) {
  let out = '';
  let err = '';
  const program = new Command('evmarg').exitOverride().configureOutput({
    writeOut: (text) => (out += text),
    writeErr: (text) => (err += text),
  });
  addCommands(program);
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((
    text: string,
    done?: () => void,
  ) => {
    out += text;
    done?.();
    return true;
  }) as typeof process.stdout.write);
  let code = 0;
  try {
    await program.parseAsync(args, { from: 'user' });
  } catch (error) {
    if (error instanceof CommandError) {
      code = error.code;
      err += error.message;
    } else if (error instanceof CommanderError) code = error.exitCode === 0 ? 0 : 2;
    else throw error;
  } finally {
    write.mockRestore();
  }
  return { code, out, err };
}
const why = ['--reason', 'Test'];
const change = (...args: string[]) => evmarg(...args, ...why);

const audit = async (entity: string, id: string) =>
  (
    await pool.query(
      `SELECT staff_id AS "staffId", field, old_value AS "oldValue", new_value AS "newValue"
       FROM audit_log WHERE entity = $1 AND entity_id = $2 AND reason = 'Test' ORDER BY id`,
      [entity, id],
    )
  ).rows;
const line = (field: string, oldValue: string | null, newValue: string | null, staffId = 1) => ({
  staffId,
  field,
  oldValue,
  newValue,
});
const areaOf = async (slug: string) =>
  (await getState(pool, await loadStates(pool), today, 'test-state')).areas.find(
    (area) => area.slug === slug,
  )!;
const isVisible = (id: string) =>
  getStation(pool, today, id).then(
    () => true,
    () => false,
  );

const tables = [
  'station',
  'station_record',
  'station_check',
  'area',
  'state',
  'coverage_check',
  'source',
  'network',
  'network_alias',
  'network_contact',
  'staff',
  'app_setting',
  'place',
  'audit_log',
];
async function everything(): Promise<string> {
  const parts: unknown[] = [];
  for (const table of tables) {
    parts.push((await pool.query(`SELECT t.*, t.xmin FROM ${table} t ORDER BY t::text`)).rows);
  }
  return JSON.stringify(parts);
}

const importRow = async (changes: Row) => {
  const bytes = csvFile([row({ checked_on: today, reviewed_on: today, ...changes })]);
  const { planCode } = await checkImport(pool, { source: 'own', bytes });
  return applyImport(pool, by, { source: 'own', bytes, planCode: planCode! });
};

/** Adds copies of T1 to Test City, each checked today, for the counts of BR-16. */
async function addStations(count: number, area = 'test-city', lat = 0.1, networks = 5) {
  await pool.query(
    `INSERT INTO network (slug, name) SELECT 'x' || n, 'X' || n FROM generate_series(1, $1) n
     ON CONFLICT DO NOTHING`,
    [networks],
  );
  await pool.query(
    `WITH added AS (
       INSERT INTO station (public_id, area_id)
       SELECT upper(left($2, 6)) || n, a.id FROM generate_series(1, $1) n, area a WHERE a.slug = $2
       RETURNING id, public_id
     ), numbered AS (SELECT *, row_number() OVER (ORDER BY id) AS n FROM added
     ), record AS (
       INSERT INTO station_record (station_id, source_id, source_ref, name, lat, lon, network_id,
         status, access, confirmed_on)
       SELECT d.id, s.id, d.public_id, 'Copy', $3, 0, w.id, 'operational', 'open', $5
         FROM numbered d JOIN source s ON s.code = 'own' JOIN network w ON w.slug = 'x' || (d.n % $4 + 1)
       RETURNING id
     ), plug AS (INSERT INTO connector (record_id, type_code) SELECT id, 'CCS2' FROM record)
     INSERT INTO station_check (record_id, checked_on, method, collector_id, reviewer_id, reviewed_on)
     SELECT id, $5, 'in_person', 2, 3, $5 FROM record`,
    [count, area, lat, networks, today],
  );
}

const cityCheck = (found = '35', on = today) => [
  ...['--on', on, '--sample', '50', '--found', found],
  ...['--networks', '5', '--largest', '15'],
];
const highwayCheck = (found = '14') => [
  ...['--on', today, '--sample', '20', '--found', found],
  ...['--networks', '3', '--largest', '8'],
];

describe('who may run a command (FC-11)', () => {
  const changing = [
    ['station', 'hide', 'T1'],
    ['station', 'show', 'T1'],
    ['station', 'recheck', 'T1'],
    ['area', 'set-status', 'test-town', 'partly-covered'],
    ['area', 'record-check', 'test-town', ...cityCheck()],
    ['area', 'withdraw-check', 'test-city', '--on', daysAgo(9)],
    ['geo', 'apply'],
    ['network', 'add', 'New'],
    ['network', 'rename', 'n1', 'New'],
    ['network', 'alias', 'n1', 'New'],
    ['network', 'contact', 'n1', 'phone', '--remove'],
    ['source', 'add', 'f2', '--name', 'F2', '--kind', 'hub', '--credit', 'F2'],
    ['source', 'show', 'f1', '--agreement', today],
    ['source', 'hide', 'f1'],
    ['source', 'change', 'f1', '--credit', 'New'],
    ['places', 'load'],
    ['setting', 'contact-email', 'new@evmarg.example'],
    ['staff', 'add', 'EV-C1', '--name', 'New'],
    ['staff', 'disable', 'TEST-C1'],
  ];
  const reading = [
    ['station', 'history', 'T1'],
    ['recheck', 'list'],
    ['geo', 'check'],
    ['leads', 'list'],
    ['totals', '--from', today, '--to', today],
    ['launch-check'],
  ];

  test.each(changing)('%s %s: a stranger is refused, and nothing changes', async (...args) => {
    await pool.query('UPDATE staff SET os_user = NULL');
    const before = await everything();
    expect(await change(...args)).toMatchObject({ code: 3, out: '' });
    expect(await everything()).toBe(before);
  });

  test.each(changing)('%s %s: a known person is refused, and it is logged', async (...args) => {
    await pool.query('UPDATE staff SET os_user = NULL');
    await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-C1'", [account]);
    expect(await change(...args)).toMatchObject({ code: 3, out: '' });
    const { rows } = await pool.query(
      "SELECT staff_id AS id, field, new_value AS value FROM audit_log WHERE reason = 'Test'",
    );
    expect(rows).toEqual([{ id: 2, field: 'refused', value: 'not a maintainer' }]);
  });

  /** Holds the turn of the others until the command waits for it, then does "sql" and lets it go. */
  const whileWaiting = async (run: () => ReturnType<typeof evmarg>, sql: string) => {
    let waiting: ReturnType<typeof evmarg> | undefined;
    await inTransaction(pool, async (client) => {
      waiting = run();
      await vi.waitFor(
        async () => {
          const { rowCount } = await pool.query(
            "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
          );
          expect(rowCount).toBe(1);
        },
        { timeout: 10_000 },
      );
      await client.query(sql);
    });
    return waiting!;
  };
  const files: Record<string, string> = {
    geo: JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { kind: 'state', slug: 'new-state', name: 'New State' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 5],
                [1, 5],
                [1, 6],
                [0, 5],
              ],
            ],
          },
        },
      ],
    }),
    places:
      'id,state,name,context,alt_names,lat,lon,rank\nadd-new,test-state,New,Test State,,0.6,0,4\n',
  };

  /** Gives the command the file that it reads, while "work" runs. */
  const withFile = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const stdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;
    Object.defineProperty(process, 'stdin', {
      configurable: true,
      value: Readable.from([Buffer.from(files[name] ?? '')]),
    });
    try {
      return await work();
    } finally {
      Object.defineProperty(process, 'stdin', stdin);
    }
  };

  test.each([
    ...changing.map((args) => [args, 'is_maintainer = false'] as const),
    [['station', 'hide', 'T1'], 'disabled_at = now()'] as const,
    // Disabled and added back for another account.
    [['station', 'hide', 'T1'], "os_user = 'other'"] as const,
  ])('%j: refused when the right is lost while it waits (%s)', async (args, loss) => {
    const { code, out } = await withFile(args[0]!, () =>
      whileWaiting(() => change(...args), `UPDATE staff SET ${loss} WHERE code = 'TEST-M1'`),
    );
    expect([code, out]).toEqual([3, '']);
    const { rows } = await pool.query(
      "SELECT staff_id AS id, field FROM audit_log WHERE reason = 'Test'",
    );
    // The account is nobody's in the last case, so only the system log has it.
    expect(rows).toEqual(loss.startsWith('os_user') ? [] : [{ id: 1, field: 'refused' }]);
  });

  test('geo check: refused too, but not in the audit log, as it only reads', async () => {
    const check = () => evmarg('geo', 'check');
    expect(await withFile('geo', check)).toMatchObject({ code: 0 });
    const { code, out } = await withFile('geo', () =>
      whileWaiting(check, "UPDATE staff SET is_maintainer = false WHERE code = 'TEST-M1'"),
    );
    expect([code, out]).toEqual([3, '']);
    const { rowCount } = await pool.query("SELECT 1 FROM audit_log WHERE field = 'refused'");
    expect(rowCount).toBe(0);
  });

  test('the new commands need no more than the rights of evmarg_command', async () => {
    const api = await createApiRolePool(pool, testDatabaseUrl());
    try {
      const address = new URL(testDatabaseUrl());
      address.searchParams.set('options', '-c role=evmarg_command');
      vi.stubEnv('DATABASE_URL', address.href);
      const codes = [
        await change('area', 'record-check', 'test-town', ...cityCheck()),
        await change('area', 'withdraw-check', 'test-town', '--on', today),
        await change('source', 'change', 'f1', '--credit', 'New', '--url', 'https://new.example'),
      ].map(({ code }) => code);
      expect(codes).toEqual([0, 0, 0]);
    } finally {
      await api.remove();
    }
  });

  test.each(reading)('%s %s: only a maintainer can read it', async (...args) => {
    await pool.query('UPDATE staff SET disabled_at = now()');
    expect(await evmarg(...args)).toMatchObject({ code: 3, out: '' });
  });

  test.each(changing)('%s %s: needs a reason', async (...args) => {
    const before = await everything();
    expect((await evmarg(...args)).code).toBe(2);
    expect((await evmarg(...args, '--reason', '  ')).code).toBe(2);
    expect(await everything()).toBe(before);
  });
});

describe('station', () => {
  test('hide and show (AC-87, AC-35)', async () => {
    const { code, out } = await change('station', 'hide', 't1');
    expect([code, out]).toEqual([0, expect.stringContaining('T1 is hidden')]);
    expect(await isVisible('T1')).toBe(false);
    expect((await change('station', 'hide', 'T1')).out).toContain('already hidden');

    expect((await change('station', 'show', 'T1')).out).toContain('no longer hidden');
    expect(await isVisible('T1')).toBe(true);
    expect((await change('station', 'show', 'T1')).out).toContain('was not hidden');
    expect(await audit('station', 'T1')).toEqual([
      line('hidden', 'false', 'true'),
      line('hidden', 'true', 'false'),
    ]);
  });

  test('a hidden station stays hidden after the next import (AC-85, AC-87)', async () => {
    await importRow({});
    expect(await isVisible('D1')).toBe(true);
    await change('station', 'hide', 'D1');
    await importRow({ name: 'New name' });
    expect(await isVisible('D1')).toBe(false);
    await change('station', 'show', 'D1');
    expect((await getStation(pool, today, 'D1')).name).toBe('New name');
  });

  test.each([
    ['T6', 'its status is Removed'],
    ['T10', 'its area is Not yet covered'],
  ])('show says why drivers still do not see %s', async (id, reason) => {
    await change('station', 'hide', id);
    expect((await change('station', 'show', id)).out).toContain(reason);
  });

  test('show counts 365 days as the site does', async () => {
    const age = (days: number) =>
      pool.query(
        `WITH r AS (UPDATE station_record SET confirmed_on = $1 WHERE source_ref = 'T1' RETURNING id)
         UPDATE station_check SET checked_on = $1 FROM r WHERE record_id = r.id`,
        [daysAgo(days)],
      );
    await age(365);
    expect((await change('station', 'show', 'T1')).out).not.toContain('do not see');
    await age(366);
    expect((await change('station', 'show', 'T1')).out).toContain('more than 365 days ago');
  });

  test('recheck puts it on the list at once (BR-20)', async () => {
    expect((await evmarg('recheck', 'list')).out).not.toContain('T5');
    expect((await change('station', 'recheck', 'T5')).code).toBe(0);
    expect((await evmarg('recheck', 'list')).out).toContain(`Reported ${today}: Test`);
    expect(await audit('station', 'T5')).toEqual([
      line('recheckRequestedOn', null, today),
      line('recheckReason', null, 'Test'),
    ]);
  });

  test('recheck of a station checked today says that only a later check answers it', async () => {
    await importRow({});
    expect((await change('station', 'recheck', 'D1')).out).toContain('with a later date');
    await importRow({ name: 'Same day again' });
    expect((await evmarg('recheck', 'list')).out).toContain('D1');
    expect((await change('station', 'recheck', 'T5')).out).toContain('made today or later');
  });

  test.each([
    ['T4', 'not in our own list'],
    ['T6', 'status Removed'],
    ['T99', 'There is no station T99'],
  ])('recheck of %s is refused', async (id, message) => {
    const { code, err } = await change('station', 'recheck', id);
    expect([code, err]).toEqual([1, expect.stringContaining(message)]);
  });

  test('an ID that cannot exist is bad input', async () => {
    for (const id of ['', 'T 1', "T1'", 'x'.repeat(21)]) {
      expect((await change('station', 'hide', id)).code).toBe(2);
    }
  });

  test('history shows who, when, what and why (AC-35)', async () => {
    await change('station', 'hide', 'T1');
    const { out } = await evmarg('station', 'history', 't1');
    expect(out).toContain('TEST-M1 (Test maintainer). Reason: Test');
    expect(out).toContain('hidden: "false" -> "true"');
    expect(out).toContain(`${daysAgo(10)} in person, collector TEST-C1`);

    await pool.query('UPDATE audit_log SET staff_id = NULL');
    await pool.query('UPDATE station_check SET collector_id = NULL, reviewer_id = NULL');
    const later = await evmarg('station', 'history', 'T1', '--json');
    const history = JSON.parse(later.out);
    expect(history.changes.at(-1)).toMatchObject({
      staff: null,
      field: 'hidden',
      newValue: 'true',
      reason: 'Test',
    });
    expect(history.checks).toMatchObject([{ collector: null, reviewer: null }]);
    expect((await evmarg('station', 'history', 'T99')).code).toBe(1);
  });
});

describe('recheck list (AC-83)', () => {
  test('from 150 days, oldest first, for one area or all', async () => {
    await pool.query(
      `UPDATE station_record SET confirmed_on = CASE source_ref WHEN 'T1' THEN $1::date
         WHEN 'T5' THEN $2::date ELSE $3::date END WHERE source_ref IN ('T1', 'T5', 'T9')`,
      [daysAgo(149), daysAgo(150), daysAgo(300)],
    );
    const ids = async (...args: string[]) =>
      JSON.parse((await evmarg('recheck', 'list', '--json', ...args)).out).map(
        ({ id }: { id: string }) => id,
      );
    expect(await ids()).toEqual(['T9', 'T2', 'T5']);
    expect(await ids('--area', 'test-city')).toEqual(['T2', 'T5']);
    expect((await evmarg('recheck', 'list', '--area', 'test-town')).out).toContain('No station');
  });

  test('as a file for a spreadsheet, without formulas', async () => {
    await pool.query(`UPDATE station_record SET name = '=1+1, "x"' WHERE source_ref = 'T2'`);
    const { out } = await evmarg('recheck', 'list', '--csv');
    expect(out).toBe(
      'id,name,address,area,network,last_check,reported_on,report_reason\r\n' +
        `T2,"'=1+1, ""x""","Plot T2, Test Road, Test City",Test City,N2,${daysAgo(200)},,\r\n`,
    );
  });

  test('refuses an unknown area, and two formats at once', async () => {
    expect((await evmarg('recheck', 'list', '--area', 'nowhere')).code).toBe(1);
    expect((await evmarg('recheck', 'list', '--area', 'No where')).code).toBe(2);
    expect((await evmarg('recheck', 'list', '--csv', '--json')).code).toBe(2);
  });
});

describe('area record-check (section 8.5)', () => {
  test.each([
    ['test-city', cityCheck('35'), true],
    ['test-city', cityCheck('34'), false],
    ['test-highway', highwayCheck('14'), true],
    ['test-highway', highwayCheck('13'), false],
  ])('%s %s: passed is %s', async (slug, args, passed) => {
    const { code, out } = await change('area', 'record-check', slug, ...args, '--json');
    expect(code).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ area: slug, passed });
    const { rows } = await pool.query(
      `SELECT passed, checked_on AS "on", area_type AS type
       FROM coverage_check ORDER BY id DESC LIMIT 1`,
    );
    const type = slug === 'test-city' ? 'city' : 'highway';
    expect(rows).toEqual([{ passed, on: today, type }]);
    expect(await audit('area', slug)).toMatchObject([{ staffId: 1, field: 'coverageCheck' }]);
  });

  const numbers = (sample: number, found: number, networks: number, largest: number) =>
    ['--sample', sample, '--found', found, '--networks', networks, '--largest', largest].map(
      String,
    );
  test.each([
    ['a small city sample', 'test-city', numbers(19, 19, 5, 5), 1],
    ['a large city sample', 'test-city', numbers(51, 50, 5, 15), 1],
    ['too few networks', 'test-city', numbers(50, 50, 4, 15), 1],
    ['too many of one network', 'test-city', numbers(50, 50, 5, 16), 1],
    ['a small highway sample', 'test-highway', numbers(7, 7, 3, 3), 1],
    ['too many of one network on a highway', 'test-highway', numbers(20, 20, 3, 9), 1],
    ['more found than looked for', 'test-city', numbers(50, 51, 5, 15), 2],
    ['numbers that cannot be', 'test-city', numbers(50, 40, 5, 9), 2],
    ['no networks', 'test-city', numbers(50, 40, 0, 15), 2],
    ['an unknown area', 'nowhere', numbers(50, 40, 5, 15), 1],
  ])('refuses %s', async (_, slug, args, expected) => {
    const before = await everything();
    expect((await change('area', 'record-check', slug, '--on', today, ...args)).code).toBe(
      expected,
    );
    expect(await everything()).toBe(before);
  });

  test('refuses a wrong date, a date in the future and half a number', async () => {
    for (const on of [addDays(today, 1), '2026-02-30', '1/2/2026']) {
      const { code } = await change('area', 'record-check', 'test-city', ...cityCheck('35', on));
      expect(code).toBe(2);
    }
    const half = await change('area', 'record-check', 'test-city', ...cityCheck('3.5'));
    expect(half.code).toBe(2);
  });
});

describe('area withdraw-check', () => {
  const withdraw = (slug: string, on: string) => change('area', 'withdraw-check', slug, '--on', on);

  test('a wrong later date no longer blocks the right check, and stays in the log', async () => {
    await change('area', 'record-check', 'test-town', ...cityCheck('20'));
    await change('area', 'record-check', 'test-town', ...cityCheck('40', daysAgo(3)));
    expect((await change('area', 'set-status', 'test-town', 'verified')).code).toBe(1);
    const { code, out } = await change('area', 'withdraw-check', 'test-town', '--on', today);
    expect([code, out]).toEqual([0, expect.stringContaining(`check of ${daysAgo(3)}: 40 of 50`)]);
    expect((await change('area', 'set-status', 'test-town', 'verified')).code).toBe(0);
    expect(await areaOf('test-town')).toMatchObject({ verifiedOn: daysAgo(3) });
    const text = `${today}: 20 of 50 found, 5 networks, 15 from the largest, not passed`;
    const log = await audit('area', 'test-town');
    expect(log).toContainEqual(line('coverageCheck', null, text));
    expect(log).toContainEqual(line('coverageCheck', text, null));
  });

  test('a passing check of the wrong area cannot be used any more', async () => {
    await change('area', 'record-check', 'test-town', ...cityCheck());
    await change('area', 'withdraw-check', 'test-town', '--on', today);
    const { code, err } = await change('area', 'set-status', 'test-town', 'verified');
    expect([code, err]).toEqual([1, expect.stringContaining('no coverage check is recorded')]);
  });

  test('of two on one day it takes the one entered last, and no other area', async () => {
    await change('area', 'record-check', 'test-town', ...cityCheck('35'));
    await change('area', 'record-check', 'test-town', ...cityCheck('34'));
    await change('area', 'record-check', 'test-city', ...cityCheck('36'));
    await change('area', 'withdraw-check', 'test-town', '--on', today);
    const { rows } = await pool.query(
      'SELECT found FROM coverage_check WHERE checked_on = $1 ORDER BY id',
      [today],
    );
    expect(rows).toEqual([{ found: 35 }, { found: 36 }]);
  });

  test('refuses to leave a Verified area without a check (AC-108)', async () => {
    const before = await everything();
    const { code, err } = await change(
      ...['area', 'withdraw-check', 'test-city', '--on', daysAgo(9)],
    );
    expect([code, err]).toEqual([1, expect.stringContaining('set-status test-city partly')]);
    expect(await everything()).toBe(before);

    // The date that was meant: drivers see it at once, without a second command.
    await change('area', 'record-check', 'test-city', ...cityCheck('40', daysAgo(12)));
    const second = await withdraw('test-city', daysAgo(9));
    expect([second.code, second.out]).toEqual([
      0,
      expect.stringContaining(`verified on ${daysAgo(12)}.\nThat is the date drivers see now.`),
    ]);
    expect(await areaOf('test-city')).toMatchObject({
      status: 'verified',
      verifiedOn: daysAgo(12),
    });
    expect((await audit('area', 'test-city')).slice(-2)).toEqual([
      line('coverageCheck', expect.stringContaining(`${daysAgo(9)}: 40 of 50`), null),
      line('verifiedOn', daysAgo(9), daysAgo(12)),
    ]);
  });

  test('refuses it too when a newer check had taken over (AC-108)', async () => {
    await change('area', 'record-check', 'test-city', ...cityCheck('40', daysAgo(5)));
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(5) });
    const before = await everything();
    expect((await withdraw('test-city', daysAgo(5))).code).toBe(1);
    expect(await everything()).toBe(before);
  });

  test('the date stays while its own check is held', async () => {
    await change('area', 'record-check', 'test-city', ...cityCheck('40', daysAgo(5)));
    await change('area', 'record-check', 'test-city', ...cityCheck('20'));
    for (const on of [today, daysAgo(5)]) {
      const { code, out } = await withdraw('test-city', on);
      expect([code, out]).toEqual([0, expect.not.stringContaining('drivers see now')]);
    }
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(9) });
    expect(await audit('area', 'test-city')).toHaveLength(4);
  });

  /** Test City, Verified since that day with only the check of that day. */
  const verifiedSince = async (days: number) => {
    await pool.query('UPDATE coverage_check SET checked_on = $1', [daysAgo(days)]);
    await pool.query("UPDATE area SET verified_on = $1 WHERE slug = 'test-city'", [daysAgo(days)]);
  };
  const record = async (found: number, days: number) =>
    expect(
      (await change('area', 'record-check', 'test-city', ...cityCheck(`${found}`, daysAgo(days))))
        .code,
    ).toBe(0);
  const checksHeld = async () =>
    (
      await pool.query<{ found: number }>(
        `SELECT c.found FROM coverage_check c JOIN area a ON a.id = c.area_id
         WHERE a.slug = 'test-city' ORDER BY c.checked_on, c.id`,
      )
    ).rows.map(({ found }) => found);

  test('to take back a failed check gives a lapsed area no new date (SM-11)', async () => {
    await verifiedSince(200);
    await record(41, 5);
    await record(20, 0);
    const { code, out } = await withdraw('test-city', today);
    expect([code, out]).toEqual([
      0,
      expect.stringContaining(
        `still Verified, verified on ${daysAgo(200)}.\n` +
          'To use the date of the newest check: evmarg area set-status test-city verified\n',
      ),
    ]);
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(200) });
    // That command judges the other conditions too.
    const { err } = await change('area', 'set-status', 'test-city', 'verified');
    expect(err).toContain('SM-11: Test City: 3 of 60');
  });

  test('says what is not met when another check gives the date', async () => {
    await record(41, 5);
    const { code, out } = await withdraw('test-city', daysAgo(9));
    expect([code, out]).toEqual([0, expect.stringContaining('  SM-11: Test City: 3 of 60')]);
    expect(out).not.toContain('SM-9');
    expect(out).not.toContain('To use the date');
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(5) });
  });

  test('a wrong number: the way that the refusal gives works', async () => {
    const { err } = await withdraw('test-city', daysAgo(9));
    expect(err).toContain('of two checks of one day, the one entered last is withdrawn');
    // To record the right number first takes that one back, and the wrong one stays.
    await record(36, 9);
    expect((await withdraw('test-city', daysAgo(9))).out).toContain('(36 of 50 found)');
    expect(await checksHeld()).toEqual([40]);

    const [, slug, status] = /set-status (\S+) (\S+)$/m.exec(err)!;
    expect((await change('area', 'set-status', slug!, status!)).code).toBe(0);
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
    await record(36, 9);
    expect(await checksHeld()).toEqual([36]);
    // Test City needs 60 stations for the last step, and the reference data has fewer (SM-11).
    const { err: last } = await change('area', 'set-status', 'test-city', 'verified');
    expect(last).toContain('SM-11');
    expect(last).not.toContain('SM-9');
  });

  test('takes back a wrong old date from an area whose own check has expired', async () => {
    await verifiedSince(200);
    await record(41, 400);
    const { code, out } = await withdraw('test-city', daysAgo(400));
    expect([code, out]).toEqual([0, expect.stringContaining('Change it within 7 days (BR-21)')]);
    expect(await checksHeld()).toEqual([40]);
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(200) });
  });

  test('takes back a failed check from an area whose own check has expired', async () => {
    await verifiedSince(200);
    await record(20, 0);
    expect((await withdraw('test-city', today)).code).toBe(0);
    expect(await checksHeld()).toEqual([40]);
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(200) });
  });

  test('an expired check that gives the shown date stays, and the reason is right', async () => {
    await verifiedSince(200);
    await record(41, 400);
    const { code, err } = await withdraw('test-city', daysAgo(200));
    expect([code, err]).toEqual([
      1,
      expect.stringMatching(/with the date of this check.*41 of 50 found.*older than 6 months\./),
    ]);
    expect(await checksHeld()).toEqual([41, 40]);
  });

  test('the last check that is not expired stays, and the reason is right', async () => {
    await verifiedSince(200);
    await record(41, 5);
    const before = await everything();
    const { code, err } = await withdraw('test-city', daysAgo(5));
    expect([code, err]).toEqual([
      1,
      expect.stringContaining('its last passed check that is not older than 6 months'),
    ]);
    expect(err).not.toContain('with the date of this check');
    expect(await everything()).toBe(before);
  });

  test('a failed check of the shown date does not stand in for the passed one', async () => {
    await pool.query('DELETE FROM coverage_check');
    await record(20, 9);
    await record(40, 9);
    const { code, err } = await withdraw('test-city', daysAgo(9));
    expect([code, err]).toEqual([1, expect.stringContaining('20 of 50 found, not passed')]);
    expect(await checksHeld()).toEqual([20, 40]);
  });

  // The second start is an area whose own check is older than 6 months, so only a newer one counts.
  test.each([9, 200])(
    'in every order, Verified since %i days keeps a check that counts (AC-108)',
    async (since) => {
      const held: [days: number, found: number][] = [
        [since, 40],
        [12, 41],
        [5, 42],
        [0, 20],
      ];
      const orders = (days: number[]): number[][] =>
        days.length === 0
          ? [[]]
          : days.flatMap((day) => orders(days.filter((d) => d !== day)).map((o) => [day, ...o]));
      for (const order of orders(held.map(([days]) => days))) {
        await pool.query('DELETE FROM coverage_check');
        await pool.query(
          `INSERT INTO coverage_check (area_id, checked_on, sample_size, found, network_count,
             largest_network_share, passed, area_type)
           SELECT a.id, h.checked_on, 50, h.found, 5, 15, h.found >= 35, a.type
             FROM area a, unnest($1::date[], $2::int[]) AS h (checked_on, found)
            WHERE a.slug = 'test-city'`,
          [held.map(([days]) => daysAgo(days)), held.map(([, found]) => found)],
        );
        await pool.query("UPDATE area SET verified_on = $1 WHERE slug = 'test-city'", [
          daysAgo(since),
        ]);
        let left = held;
        let shown = since;
        // Twice, because a check that was refused at first may be the one that goes later.
        for (const days of [...order, ...order]) {
          // The rule in plain words: who may go, and which date drivers see after it.
          const rest = left.filter(([day]) => day !== days);
          const passes = rest.filter(([, found]) => found >= 35).map(([day]) => day);
          const newest = Math.min(...rest.map(([day]) => day));
          const takesOver = passes.includes(newest) && newest < 180;
          const mayGo =
            days === 0 ||
            (days === shown ? takesOver : days > 180 || passes.some((day) => day < 180));
          const isHeld = left.some(([day]) => day === days);
          const { code } = await withdraw('test-city', daysAgo(days));
          expect([order, days, code]).toEqual([order, days, isHeld && mayGo ? 0 : 1]);
          if (code === 0) {
            left = rest;
            if (days === shown) shown = newest;
          }
          expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(shown) });
          const { rows } = await pool.query(
            `SELECT a.status,
               bool_or(c.passed AND c.checked_on >= $1::date - interval '6 months') AS counts,
               bool_or(c.passed AND c.checked_on = a.verified_on) AS "dateIsHeld"
             FROM area a LEFT JOIN coverage_check c ON c.area_id = a.id
             WHERE a.slug = 'test-city' GROUP BY a.id`,
            [today],
          );
          expect([order, rows[0]]).toEqual([
            order,
            { status: 'verified', counts: true, dateIsHeld: true },
          ]);
        }
        const { rowCount } = await pool.query('SELECT 1 FROM coverage_check');
        expect([order, rowCount]).toEqual([order, 1]);
      }
    },
    120_000,
  );

  test('refuses a date without a check, an unknown area and a missing reason', async () => {
    const before = await everything();
    expect((await withdraw('test-town', today)).err).toContain('has no coverage check');
    expect((await withdraw('nowhere', today)).code).toBe(1);
    expect((await withdraw('test-town', 'monday')).code).toBe(2);
    expect((await evmarg('area', 'withdraw-check', 'test-city', '--on', today)).code).toBe(2);
    expect(await everything()).toBe(before);
  });
});

describe('area set-status', () => {
  const set = (slug: string, status: string, ...more: string[]) =>
    change('area', 'set-status', slug, status, ...more);

  test('partly covered shows its stations, and is recorded (B7, AC-107)', async () => {
    const { code, out } = await set('test-town', 'partly-covered');
    expect([code, out]).toEqual([0, expect.stringContaining('Not yet covered -> Partly covered')]);
    expect(await areaOf('test-town')).toMatchObject({ status: 'partly_covered', stationCount: 1 });
    expect(await isVisible('T10')).toBe(true);
    expect(await audit('area', 'test-town')).toEqual([
      line('status', 'not_covered', 'partly_covered'),
    ]);
  });

  test.each([
    ['no station at all', "DELETE FROM station WHERE public_id = 'T10'"],
    ['only a removed one', "UPDATE station_record SET status = 'removed' WHERE source_ref = 'T10'"],
    ['only one without a check', 'DELETE FROM station_check'],
    [
      'only an unchecked one from outside',
      `UPDATE station_record SET source_id = (SELECT id FROM source WHERE code = 'f1')
       WHERE source_ref = 'T10'`,
    ],
  ])('refuses partly covered with %s (AC-108)', async (_, sql) => {
    if (sql.startsWith('DELETE FROM station ')) {
      await pool.query("DELETE FROM station_record WHERE source_ref = 'T10'");
    }
    await pool.query(sql);
    const before = await everything();
    const { code, err } = await set('test-town', 'partly-covered');
    expect([code, err]).toEqual([1, expect.stringContaining('AC-108')]);
    expect(await everything()).toBe(before);
  });

  test('verified needs a passing check, not older than 6 months (B8, AC-108)', async () => {
    const refused = async (message: string) => {
      const before = await everything();
      const { code, err } = await set('test-town', 'verified');
      expect([code, err]).toEqual([1, expect.stringContaining(message)]);
      expect(await everything()).toBe(before);
    };
    await refused('no coverage check is recorded');
    await change('area', 'record-check', 'test-town', ...cityCheck('35', daysAgo(190)));
    await refused('older than 6 months');
    await change('area', 'record-check', 'test-town', ...cityCheck('35', daysAgo(2)));
    await change('area', 'record-check', 'test-town', ...cityCheck('34', daysAgo(1)));
    await refused('34 of 50 found, not passed');
    await change('area', 'record-check', 'test-town', ...cityCheck('36'));
    expect((await set('test-town', 'verified')).code).toBe(0);
    expect(await areaOf('test-town')).toMatchObject({ status: 'verified', verifiedOn: today });
  });

  test('the first city area also needs 60 stations checked in 180 days (BR-21, SM-11)', async () => {
    // T1, T3 and T5 count. T2 is older than 180 days, and T8 may not suit cars.
    await addStations(56);
    const refused = await set('test-city', 'verified');
    expect([refused.code, refused.err]).toEqual([
      1,
      expect.stringContaining('SM-11: Test City: 59'),
    ]);
    expect(await areaOf('test-city')).toMatchObject({ status: 'verified', verifiedOn: daysAgo(9) });
    await importRow({});
    expect((await set('test-city', 'verified')).code).toBe(0);
  });

  test('a highway also needs 8 stations of 3 networks (BR-21, SM-12)', async () => {
    await change('area', 'record-check', 'test-highway', ...highwayCheck());
    await addStations(7, 'test-highway', 0.3, 1);
    const refused = await set('test-highway', 'verified');
    expect(refused.err).toContain('from 2 of 3 networks');
    expect(refused.err).not.toContain('8 of 8');
    await pool.query("UPDATE station_record SET network_id = 3 WHERE source_ref = 'TEST-H1'");
    expect((await set('test-highway', 'verified')).code).toBe(0);
  });

  test('not covered hides every station and deletes none (AC-109)', async () => {
    const stations = await heldStations(pool, 'own');
    const { code, out } = await set('test-city', 'not-covered');
    expect([code, out]).toEqual([0, expect.stringContaining('Its stations are kept')]);
    expect(await areaOf('test-city')).toMatchObject({ status: 'not_covered', stationCount: null });
    expect(await isVisible('T1')).toBe(false);
    expect(await heldStations(pool, 'own')).toEqual(stations);
  });

  test('refuses an unknown area and an unknown status', async () => {
    expect((await set('nowhere', 'not-covered')).code).toBe(1);
    expect((await set('test-city', 'done')).code).toBe(2);
    expect((await set('test-city', 'constructor')).code).toBe(2);
  });
});

describe('network', () => {
  test('add, and refuse a spelling that is taken or means "not known"', async () => {
    expect((await change('network', 'add', 'Tata  Power')).out).toContain('Its slug is tata-power');
    expect((await change('network', 'add', 'TATA POWER')).code).toBe(1);
    expect((await change('network', 'add', 'Network not known')).code).toBe(1);
    expect((await change('network', 'add', '=1+1')).code).toBe(2);
    // The next import finds it, and makes no second one.
    const report = await importRow({ network: 'tata power' });
    expect(report.newNetworks).toEqual([]);
  });

  test('rename keeps the web address, and the new name is a spelling too', async () => {
    expect((await change('network', 'rename', 'n1', 'Network One')).code).toBe(0);
    expect((await getStation(pool, today, 'T1')).network).toMatchObject({
      slug: 'n1',
      name: 'Network One',
    });
    expect((await importRow({ network: 'network one' })).newNetworks).toEqual([]);
    const taken = await change('network', 'rename', 'n1', 'N2');
    expect([taken.code, taken.err]).toEqual([1, expect.stringContaining('network alias n1 "N2"')]);
    expect(await audit('network', 'n1')).toEqual([
      line('name', 'N1', 'Network One'),
      line('spelling "network one"', null, 'n1'),
    ]);
  });

  test('alias moves the stations with that spelling (BR-17)', async () => {
    const { code, out } = await change('network', 'alias', 'n1', 'N2');
    expect(code).toBe(0);
    expect(out).toContain('Stations that moved to it: T10, T2, T5, T8');
    expect(out).toContain('The network N2 (n2) stays');
    expect((await getStation(pool, today, 'T2')).network?.slug).toBe('n1');
    expect((await change('network', 'alias', 'n1', 'n2')).out).toContain('Nothing was changed');
    expect((await change('network', 'alias', 'nobody', 'N3')).code).toBe(1);
  });

  const seen = ['--source', 'sign', '--seen-on', today, '--evidence', 'folder 7'];

  test('a contact is on all stations of the network, until it is removed (AC-114)', async () => {
    const { code } = await change('network', 'contact', 'N3', 'phone', '1800 000 0003', ...seen);
    expect(code).toBe(0);
    expect((await getStation(pool, today, 'T7')).network?.phone).toBe('1800 000 0003');
    const site = 'https://n3.example/help';
    await change('network', 'contact', 'n3', 'website', site, ...seen);
    expect((await getStation(pool, today, 'T7')).network?.website).toBe(site);
    await change('network', 'contact', 'n3', 'phone', '--remove');
    expect((await getStation(pool, today, 'T7')).network?.phone).toBeNull();
    expect((await change('network', 'contact', 'n3', 'phone', '--remove')).code).toBe(1);
    expect((await audit('network', 'n3')).slice(0, 4)).toEqual([
      line('phone', null, '1800 000 0003'),
      line('phone source', null, 'sign'),
      line('phone seen on', null, today),
      line('phone evidence', null, 'folder 7'),
    ]);
  });

  test('refuses a contact without its source or date (D9, AC-114)', async () => {
    const before = await everything();
    for (const some of [[], ['--source', 'sign'], ['--seen-on', today]]) {
      const { code, err } = await change('network', 'contact', 'n3', 'phone', '1800', ...some);
      expect([code, err]).toEqual([1, expect.stringContaining('AC-114')]);
    }
    expect(await everything()).toBe(before);
  });

  test('the details that were seen last are used (BR-17)', async () => {
    const old = ['--source', 'sign', '--seen-on', daysAgo(11)];
    expect((await change('network', 'contact', 'n1', 'phone', '1912', ...old)).code).toBe(1);
    expect((await change('network', 'contact', 'n1', 'phone', '1912', ...seen)).code).toBe(0);
  });

  test.each([
    ['phone', 'call me'],
    ['phone', '12'],
    ['phone', '1800 000 0001 ext 5'],
    ['website', 'n3.example'],
    ['website', 'javascript:alert(1)'],
    ['website', 'https://user:pw@n3.example'],
    ['website', 'https://n3.example/<b>'],
    ['fax', '1800 000 0001'],
  ])('refuses the %s "%s"', async (kind, value) => {
    expect((await change('network', 'contact', 'n3', kind, value, ...seen)).code).toBe(2);
  });

  test('refuses a date in the future and an unknown source of the contact', async () => {
    const contact = (source: string, on: string) =>
      change('network', 'contact', 'n3', 'phone', '1912', '--source', source, '--seen-on', on);
    expect((await contact('sign', addDays(today, 1))).code).toBe(2);
    expect((await contact('guard', today)).code).toBe(2);
  });
});

describe('source and leads', () => {
  test('hide takes away only its own stations (U1, AC-67)', async () => {
    expect((await change('source', 'hide', 'f1')).code).toBe(0);
    expect([await isVisible('T4'), await isVisible('T1')]).toEqual([false, true]);
    expect((await getFilters(pool, today)).networks.map(({ slug }) => slug)).toContain('n3');
    expect(await audit('source', 'f1')).toEqual([line('display', 'shown', 'not_shown')]);
    expect(JSON.parse((await evmarg('leads', 'list', '--json')).out)).toMatchObject([
      { source: 'f1', station: 'T4', network: 'N3' },
    ]);
  });

  test('a new source starts as Not shown, and its records are leads (U2, AC-110)', async () => {
    const added = await change(
      ...['source', 'add', 'f3', '--name', 'F3', '--kind', 'hub', '--credit', 'Data from F3'],
    );
    expect(added.code).toBe(0);
    const { rows } = await pool.query("SELECT display FROM source WHERE code = 'f3'");
    expect(rows).toEqual([{ display: 'not_shown' }]);

    await resetReference(pool, today);
    await addReference(pool, 'second-source', today);
    await beMaintainer();
    const leads = JSON.parse((await evmarg('leads', 'list', '--json', '--source', 'f2')).out);
    expect(leads).toMatchObject([{ source: 'f2', network: 'N4' }]);
    expect(await isVisible(leads[0].station)).toBe(false);
    expect((await evmarg('leads', 'list', '--csv')).out).toContain('source,source_id,station,name');
    expect((await getFilters(pool, today)).networks.map(({ slug }) => slug)).not.toContain('n4');
  });

  test('show needs the date of the agreement, each time (U3, U4, AC-112)', async () => {
    await resetReference(pool, today);
    await addReference(pool, 'second-source', today);
    await beMaintainer();
    const before = await everything();
    const refused = await change('source', 'show', 'f2');
    expect([refused.code, refused.err]).toEqual([1, expect.stringContaining('AC-112')]);
    expect(await everything()).toBe(before);
    expect((await change('source', 'show', 'f2', '--agreement', addDays(today, 1))).code).toBe(2);

    const shown = await change('source', 'show', 'f2', '--agreement', daysAgo(1));
    expect([shown.code, shown.out]).toEqual([0, expect.stringContaining('BR-22')]);
    expect(await audit('source', 'f2')).toEqual([
      line('display', 'not_shown', 'shown'),
      line('agreementOn', null, daysAgo(1)),
    ]);
    await change('source', 'hide', 'f2');
    expect((await change('source', 'show', 'f2')).code).toBe(1);
  });

  test('show needs a licence, which can be given then', async () => {
    await change('source', 'add', 'f3', '--name', 'F3', '--kind', 'hub', '--credit', 'F3');
    const show = ['source', 'show', 'f3', '--agreement', today];
    expect((await change(...show)).err).toContain('--licence-name');
    const licence = ['--licence-name', 'CC BY 4.0', '--licence-url', 'https://f3.example/licence'];
    expect((await change(...show, ...licence)).code).toBe(0);
  });

  test('the credit and website can be corrected, and both are in the log', async () => {
    const site = 'https://f3.example';
    const about = ['--name', 'F3', '--kind', 'hub', '--credit', 'Dta from F3', '--url', site];
    await change('source', 'add', 'f3', ...about);
    const edit = (...more: string[]) => change('source', 'change', 'f3', ...more);
    expect((await edit('--credit', 'Data from F3')).code).toBe(0);
    expect((await edit('--url', `${site}/data`)).code).toBe(0);
    expect((await edit('--credit', 'Data from F3')).out).toContain('Nothing was changed');
    const { rows } = await pool.query("SELECT credit_text, url FROM source WHERE code = 'f3'");
    expect(rows).toEqual([{ credit_text: 'Data from F3', url: `${site}/data` }]);
    expect((await audit('source', 'f3')).slice(2)).toEqual([
      line('creditText', null, 'Dta from F3'),
      line('url', null, site),
      line('creditText', 'Dta from F3', 'Data from F3'),
      line('url', site, `${site}/data`),
    ]);
    expect((await edit()).code).toBe(2);
    expect((await edit('--credit', ' ')).code).toBe(2);
    expect((await edit('--url', 'javascript:alert(1)')).code).toBe(2);
    expect((await change('source', 'change', 'nobody', '--credit', 'X')).code).toBe(1);
  });

  test('a licence given to add is in the log', async () => {
    const licence = ['--licence-name', 'CC BY 4.0', '--licence-url', 'https://f3.example/licence'];
    const about = ['--name', 'F3', '--kind', 'hub', '--credit', 'F3'];
    expect((await change('source', 'add', 'f3', ...about, ...licence)).code).toBe(0);
    expect((await audit('source', 'f3')).slice(3)).toEqual([
      line('licenceName', null, 'CC BY 4.0'),
      line('licenceUrl', null, 'https://f3.example/licence'),
    ]);
  });

  test('show refuses an agreement or licence for our own list', async () => {
    await change('source', 'hide', 'own');
    const before = await everything();
    for (const extra of [
      ['--agreement', today],
      ['--licence-name', 'CC BY 4.0'],
      ['--licence-url', 'https://f3.example/licence'],
    ]) {
      const { code, err } = await change('source', 'show', 'own', ...extra);
      expect([code, err]).toEqual([2, expect.stringContaining('our own list')]);
    }
    expect(await everything()).toBe(before);
  });

  test('refuses what makes no sense', async () => {
    const add = (code: string, kind: string) =>
      change('source', 'add', code, '--name', 'X', '--kind', kind, '--credit', 'X');
    expect((await add('f1', 'hub')).code).toBe(1);
    expect((await add('mine', 'own')).code).toBe(2);
    expect((await add('Not a code', 'hub')).code).toBe(2);
    expect((await change('source', 'hide', 'openstreetmap')).code).toBe(1);
    expect((await change('source', 'hide', 'nobody')).code).toBe(1);
    expect((await evmarg('leads', 'list', '--source', 'own')).code).toBe(1);
    // Our own list needs no agreement.
    await change('source', 'hide', 'own');
    expect(await isVisible('T1')).toBe(false);
    expect((await change('source', 'show', 'own')).code).toBe(0);
    expect(await isVisible('T1')).toBe(true);
  });
});

describe('setting and staff', () => {
  test('the contact address is one setting (AC-118)', async () => {
    expect((await change('setting', 'contact-email', 'hello@evmarg.example')).code).toBe(0);
    expect((await getSettings(pool)).contactEmail).toBe('hello@evmarg.example');
    expect(await audit('setting', 'contact_email')).toEqual([
      line('value', 'contact@evmarg.example', 'hello@evmarg.example'),
    ]);
    for (const wrong of ['hello', 'a@b', 'a b@c.example', 'a..b@c.example', 'a@c.example>']) {
      expect((await change('setting', 'contact-email', wrong)).code).toBe(2);
    }
  });

  test('add and disable people, without a name or code in the audit log', async () => {
    const added = await change('staff', 'add', 'ev-c1', '--name', 'New Person');
    expect([added.code, added.out]).toEqual([0, expect.stringContaining('Added EV-C1')]);
    expect((await importRow({ collector: 'EV-C1' })).counts.added).toBe(1);
    expect((await change('staff', 'add', 'EV-C1', '--name', 'New Person')).code).toBe(1);

    expect((await change('staff', 'disable', 'EV-C1')).code).toBe(0);
    expect((await change('staff', 'disable', 'EV-C1')).out).toContain('Nothing was changed');
    expect((await change('staff', 'add', 'EV-C1', '--name', 'Other')).code).toBe(1);
    expect((await change('staff', 'add', 'EV-C1', '--name', 'New Person')).out).toContain('back');
    expect((await change('staff', 'disable', 'EV-X9')).code).toBe(1);
    expect(await audit('staff', '4')).toEqual([
      line('added', null, 'not a maintainer'),
      line('disabled', 'not a maintainer', 'disabled'),
      line('addedBack', null, 'not a maintainer'),
    ]);
    const { rows } = await pool.query("SELECT * FROM audit_log WHERE entity = 'staff'");
    expect(JSON.stringify(rows)).not.toMatch(/EV-C1|New Person/i);
  });

  test('a maintainer needs an account of their own', async () => {
    const add = (...more: string[]) => change('staff', 'add', 'EV-M2', '--name', 'Second', ...more);
    expect((await add('--maintainer')).code).toBe(2);
    expect((await add('--account', 'second')).code).toBe(2);
    expect((await add('--maintainer', '--account', account)).code).toBe(1);
    expect((await change('staff', 'disable', 'TEST-M1')).err).toContain('only maintainer');
    expect((await add('--maintainer', '--account', 'second')).code).toBe(0);
    expect((await change('staff', 'disable', 'TEST-M1')).code).toBe(0);
    expect((await change('station', 'hide', 'T1')).code).toBe(3);
  });

  test('a person gets the right of a maintainer by being added again', async () => {
    await change('staff', 'add', 'EV-M2', '--name', 'Second');
    const again = ['staff', 'add', 'EV-M2', '--name', 'Second', '--maintainer', '--account', 'two'];
    const refused = await change(...again);
    expect([refused.code, refused.err]).toEqual([1, expect.stringContaining('add it again')]);
    await change('staff', 'disable', 'EV-M2');
    expect((await change(...again)).out).toContain('Added back EV-M2, maintainer');
  });

  test('a code without a hyphen is refused', async () => {
    for (const code of ['C1', 'EV-', 'EV C1']) {
      expect((await change('staff', 'add', code, '--name', 'New')).code).toBe(2);
    }
  });
});

describe('geo (AC-88)', () => {
  const box = (south: number, north: number) => ({
    type: 'Polygon',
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
  const state = {
    type: 'Feature',
    properties: { kind: 'state', slug: 'new-state', name: 'New State' },
    geometry: box(4.9, 5.3),
  };
  const area = (changes: object = {}, geometry: object = box(5, 5.2)) => ({
    type: 'Feature',
    properties: {
      kind: 'area',
      state: 'new-state',
      slug: 'new-city',
      name: 'New City',
      type: 'city',
      ref_name: 'City centre',
      ref_lat: 5.1,
      ref_lon: 0,
      ...changes,
    },
    geometry,
  });
  const file = (...features: object[]) => JSON.stringify({ type: 'FeatureCollection', features });

  test('check changes nothing, and apply adds the same', async () => {
    const geo = readGeoFile(file(area(), state));
    const before = await everything();
    const trial = await tryGeo(pool, by, geo);
    expect(await everything()).toBe(before);
    expect(trial).toMatchObject({
      applied: false,
      states: [{ slug: 'new-state', saved: 'added' }],
      areas: [{ slug: 'new-city', saved: 'added' }],
      notInFile: ['test-city', 'test-highway', 'test-state', 'test-town'],
      outside: [],
    });
    const saved = await inTransaction(pool, (c) => saveGeo(c, by, geo));
    expect(saved).toEqual({ ...trial, applied: true });
    const again = await inTransaction(pool, (c) => saveGeo(c, by, geo));
    expect(again.areas).toEqual([{ slug: 'new-city', saved: 'unchanged' }]);
    const added = (await loadStates(pool)).find(({ slug }) => slug === 'new-state');
    expect(added?.areas).toMatchObject([{ slug: 'new-city', status: 'not_covered' }]);
  });

  test('says which stations are in no area any more', async () => {
    const smaller = area(
      { state: 'test-state', slug: 'test-city', name: 'Test City', ref_lat: 0 },
      box(-1, 0.1),
    );
    const result = await tryGeo(pool, by, readGeoFile(file(smaller)));
    expect(result.outside).toEqual(['T5']);
  });

  test('our own file is accepted, and waits for its state', async () => {
    const path = resolve(import.meta.dirname, '../../../data/geo/areas.geojson');
    const geo = readGeoFile(readFileSync(path, 'utf8'));
    expect(geo.areas.map(({ slug }) => slug)).toContain('ahmedabad-karjan-highway');
    if (geo.states.length === 0) {
      await expect(tryGeo(pool, by, geo)).rejects.toThrow('there is no state "gujarat"');
    }
  });

  test.each([
    ['not JSON', '{', 'not GeoJSON'],
    ['another kind of file', '{"type":"Feature"}', 'FeatureCollection'],
    ['no features', file(), 'no states or areas'],
    ['a kept word as slug', file(area({ slug: 'rest' })), 'slug must'],
    ['one slug twice', file(area(), area()), 'twice'],
    ['a status', file(area({ status: 'verified' })), 'not ours: status'],
    ['a ring that is open', file(area({}, { ...box(5, 6), coordinates: [[[0, 5]]] })), 'boundary'],
    ['no reference point', file(area({ ref_lat: '5.1' })), 'ref_lat'],
    ['a reference point outside', file(area({ ref_lat: 0, ref_lon: 5.1 })), 'the wrong way round'],
    [
      'a NUL in the shape',
      file(area({}, { ...box(5, 5.2), note: 'a\0b' })),
      'Feature 1 (new-city): has a NUL',
    ],
    ['a NUL in the name of a member', file(area({ road_line: { a: [{ '\0': 1 }] } })), 'has a NUL'],
    ['half a letter', file(area({}, { ...box(5, 5.2), note: '\ud800' })), 'damaged character'],
    [
      'a NUL beside the features',
      '{"type":"FeatureCollection","features":[],"a":"\\u0000"}',
      'NUL',
    ],
    ['a highway without a road', file(area({ type: 'highway' })), 'road_line'],
    ['a city with a road', file(area({ road_line: {} })), 'only a highway'],
    ['no name', file(area({ name: '' })), 'name is empty'],
    ['nothing at all in a feature', file({}), 'kind must be'],
  ])('refuses a file with %s', (_, text, message) => {
    expect(() => readGeoFile(text)).toThrow(message);
  });
});

describe('places load', () => {
  const header = 'id,state,name,context,alt_names,lat,lon,rank\n';
  const place = 'add-new,test-state,New Village,Test State,Naya|Nava,0.6000,0.0000,4\n';

  test('replaces the whole list and says so in the log', async () => {
    const places = readPlaces(header + place);
    const result = await inTransaction(pool, (c) => loadPlaces(c, by, places, 'abc'));
    expect(result).toMatchObject({ before: 2, after: 1 });
    const states = await loadStates(pool);
    expect(await searchPlaces(pool, states, 'naya')).toMatchObject([{ name: 'New Village' }]);
    const { rows } = await pool.query('SELECT id FROM place');
    expect(rows).toEqual([{ id: 'add-new' }]);
    expect(await audit('place', 'places.csv')).toEqual([
      line('list', '2 places', '1 places, SHA-256 abc'),
    ]);
  });

  test('our own list is accepted', () => {
    const path = resolve(import.meta.dirname, '../../../data/places/places.csv');
    expect(readPlaces(readFileSync(path, 'utf8')).length).toBeGreaterThan(3000);
  });

  test.each([
    ['another header', place, 'first line'],
    ['no places', header, 'no places'],
    ['a wrong quotation mark', `${header}"a`, 'quotation mark'],
    ['a row that was cut off', `${header}${place}add-x,test-st`, 'Row 3: has 2 cells'],
    ['one ID twice', header + place + place, 'twice'],
    ['a position off the earth', header + place.replace('0.6000', '95'), 'degrees'],
    ['an empty position', header + place.replace('0.6000', ''), 'degrees'],
    ['a wrong rank', header + place.replace(',4', ',0'), 'rank'],
    ['a state that is no slug', header + place.replace('test-state', '\u001b[2J'), 'state must'],
    ['a name without letters', header + place.replace('New Village', '...'), 'no letters'],
  ])('refuses a file with %s', (_, text, message) => {
    expect(() => readPlaces(text)).toThrow(message);
  });

  test('refuses a place in a state we do not hold, and keeps the old list', async () => {
    const places = readPlaces(header + place.replace('test-state', 'nowhere'));
    const attempt = inTransaction(pool, (c) => loadPlaces(c, by, places, 'abc'));
    await expect(attempt).rejects.toThrow('there is no state "nowhere"');
    expect(await searchPlaces(pool, await loadStates(pool), 'test village')).toHaveLength(1);
  });
});

describe('totals', () => {
  test('sums each day of the period, and works out the measures', async () => {
    const add = (day: string, metric: 'search' | 'search_no_results', bucket: string) =>
      addTotals(pool, day, [{ metric, bucket }]);
    await add(daysAgo(3), 'search', 'test-city');
    await add(daysAgo(2), 'search', 'test-city');
    await add(daysAgo(1), 'search', 'test-city');
    await add(daysAgo(1), 'search_no_results', 'test-city');
    await add(today, 'search', 'outside');
    await addTotals(pool, today, [
      { metric: 'search_several_networks', bucket: 'test-city' },
      { metric: 'directions_pressed', bucket: 'all' },
      { metric: 'area_opened', bucket: 'test-city' },
    ]);
    const args = ['totals', '--from', daysAgo(2), '--to', today];
    const { totals, measures } = JSON.parse((await evmarg(...args, '--json')).out);
    expect(totals).toContainEqual({ metric: 'search', bucket: 'test-city', count: 2 });
    expect(measures).toMatchObject([
      { id: 'SM-6', count: 1, of: 2, percent: 50, met: true },
      { id: 'SM-2', count: 1, of: 2, percent: 50, met: false },
      { id: 'SM-3', count: 1, of: 4, percent: 25, met: true },
    ]);
    expect((await evmarg(...args)).out).toContain('Searches: 3\n  outside: 1\n  test-city: 2');
  });

  test('refuses a wrong period', async () => {
    expect((await evmarg('totals', '--from', today, '--to', daysAgo(1))).code).toBe(2);
    expect((await evmarg('totals', '--from', 'monday', '--to', today)).code).toBe(2);
    expect((await evmarg('totals')).code).toBe(2);
  });

  test('an empty period has no percentages', async () => {
    const { out } = await evmarg('totals', '--from', today, '--to', today);
    expect(out).toContain('nothing to count yet');
  });
});

describe('the type of an area (AC-108, BR-21)', () => {
  const boxes = { 'test-city': [-0.05, 0.25], 'test-highway': [0.25, 0.45], 'test-town': [-1.05, -0.95] }; // prettier-ignore
  const names = { 'test-city': 'Test City', 'test-highway': 'Test Highway', 'test-town': 'Test Town' }; // prettier-ignore
  type Slug = keyof typeof boxes;
  const area = (slug: Slug, type: 'city' | 'highway', name: string = names[slug]) => {
    const [south, north] = boxes[slug] as [number, number];
    const ring = [[-0.05, south], [0.05, south], [0.05, north], [-0.05, north], [-0.05, south]]; // prettier-ignore
    const road = { type: 'LineString', coordinates: [[0, south], [0, north]] }; // prettier-ignore
    return {
      type: 'Feature',
      properties: {
        ...{ kind: 'area', state: 'test-state', slug, name, type },
        ...{ ref_name: 'Start', ref_lat: south, ref_lon: 0 },
        road_line: type === 'highway' ? road : null,
      },
      geometry: { type: 'Polygon', coordinates: [ring] },
    };
  };
  /** Runs "geo check" or "geo apply" with these areas as its file. */
  const geo = async (what: 'check' | 'apply', ...features: object[]) => {
    const stdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;
    const text = JSON.stringify({ type: 'FeatureCollection', features });
    Object.defineProperty(process, 'stdin', {
      configurable: true,
      value: Readable.from([Buffer.from(text)]),
    });
    try {
      return await (what === 'check' ? evmarg('geo', 'check') : change('geo', 'apply'));
    } finally {
      Object.defineProperty(process, 'stdin', stdin);
    }
  };
  const refused = async (named: Slug[], ...features: object[]) => {
    const before = await everything();
    const answers = [await geo('check', ...features), await geo('apply', ...features)];
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[0]).toMatchObject({ code: 1, out: '' });
    for (const [slug, name] of Object.entries(names)) {
      const isNamed = answers[0]!.err.includes(`${name} (${slug})`);
      expect([slug, isNamed]).toEqual([slug, named.includes(slug as Slug)]);
    }
    expect(await everything()).toBe(before);
    return answers[0]!.err;
  };
  const typeOf = async (slug: Slug) =>
    (await pool.query('SELECT type, status FROM area WHERE slug = $1', [slug])).rows[0];
  const addCheck = (slug: Slug, type: string | null, on: string, passed = true) =>
    pool.query(
      `INSERT INTO coverage_check (area_id, checked_on, sample_size, found, network_count,
         largest_network_share, passed, area_type)
       SELECT id, $2, 20, CASE WHEN $3 THEN 20 ELSE 5 END, 5, 8, $3, $4 FROM area WHERE slug = $1`,
      [slug, on, passed, type],
    );

  test('a covered area keeps its type, and the rest of the file is not saved either (B9)', async () => {
    const err = await refused(
      ['test-city'],
      area('test-town', 'city', 'New Town'),
      area('test-city', 'highway'),
    );
    expect(err).toContain(`it is covered, and it has a coverage check of ${daysAgo(9)}.`);
  });

  test('every such area is named, also one that is only Partly covered', async () => {
    await refused(
      ['test-city', 'test-highway'],
      area('test-highway', 'city'),
      area('test-town', 'highway'),
      area('test-city', 'highway'),
    );
  });

  test('a check on record keeps the type, until it is withdrawn (B10, B11)', async () => {
    await change('area', 'record-check', 'test-town', ...cityCheck());
    const err = await refused(['test-town'], area('test-town', 'highway'));
    expect(err).toContain(`Test Town (test-town): it has a coverage check of ${today}.`);

    expect((await change('area', 'withdraw-check', 'test-town', '--on', today)).code).toBe(0);
    expect((await geo('check', area('test-town', 'highway'))).code).toBe(0);
    expect(await typeOf('test-town')).toEqual({ type: 'city', status: 'not_covered' });
    expect((await geo('apply', area('test-town', 'highway'))).code).toBe(0);
    expect(await typeOf('test-town')).toEqual({ type: 'highway', status: 'not_covered' });
  });

  test.each([
    ['failed', 'city', daysAgo(1), false],
    ['expired', 'city', daysAgo(400), true],
    ['made for the new type', 'highway', daysAgo(1), true],
    ['of unknown type', null, daysAgo(1), true],
  ])('a check that is %s keeps the type too', async (_, type, on, passed) => {
    await addCheck('test-town', type, on, passed);
    await refused(['test-town'], area('test-town', 'highway'));
  });

  test('other changes of a covered area are still saved', async () => {
    expect((await geo('apply', area('test-city', 'city', 'Renamed'))).code).toBe(0);
    expect(await areaOf('test-city')).toMatchObject({ name: 'Renamed', status: 'verified' });
  });

  test.each(['highway', null])('set-status does not count a check for %s', async (type) => {
    await addCheck('test-town', type, today);
    const before = await everything();
    const { code, err } = await change('area', 'set-status', 'test-town', 'verified');
    expect([code, err]).toEqual([
      1,
      expect.stringContaining('no coverage check is recorded for a city area'),
    ]);
    expect(await everything()).toBe(before);
    // Nor does a newer one stand in the way of one that counts.
    await change('area', 'record-check', 'test-town', ...cityCheck('40', daysAgo(3)));
    expect((await change('area', 'set-status', 'test-town', 'verified')).code).toBe(0);
    expect(await areaOf('test-town')).toMatchObject({ verifiedOn: daysAgo(3) });
  });

  test.each(['highway', null])('launch-check does not count a check for %s', async (type) => {
    const sm9 = async () => {
      const { conditions } = JSON.parse((await evmarg('launch-check', '--json')).out);
      return conditions.find(({ id }: { id: string }) => id === 'SM-9');
    };
    expect(await sm9()).toMatchObject({ met: true });
    await pool.query('UPDATE coverage_check SET area_type = $1', [type]);
    expect(await sm9()).toEqual({
      ...{ id: 'SM-9', met: false },
      detail: 'Test City: no coverage check is recorded for a city area',
    });
  });

  test.each(['highway', null])('one for %s does not replace a withdrawn check', async (type) => {
    // One is newer, and one is of the same day as the check that gives the date.
    await pool.query('DELETE FROM coverage_check');
    await addCheck('test-city', type, daysAgo(9));
    await addCheck('test-city', 'city', daysAgo(9));
    await addCheck('test-city', type, daysAgo(2));
    const withdraw = (on: string) => change('area', 'withdraw-check', 'test-city', '--on', on);
    const before = await everything();
    const { code, err } = await withdraw(daysAgo(9));
    expect([code, err]).toEqual([1, expect.stringContaining('no coverage check is recorded')]);
    expect(await everything()).toBe(before);

    // But such a check can be taken back itself, and that moves no date.
    expect((await withdraw(daysAgo(2))).code).toBe(0);
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(9) });
    await change('area', 'record-check', 'test-city', ...cityCheck('40', daysAgo(5)));
    expect((await withdraw(daysAgo(9))).code).toBe(0);
    // The one left of that day does not count, so the date is of the check that does.
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(5) });
  });

  test('a check that never counted can go from a Verified area without one that does', async () => {
    await pool.query('UPDATE coverage_check SET area_type = NULL');
    await addCheck('test-city', null, daysAgo(2));
    const { code, out } = await change('area', 'withdraw-check', 'test-city', '--on', daysAgo(2));
    expect([code, out]).toEqual([0, expect.stringContaining('Change it within 7 days (BR-21)')]);
    expect(await areaOf('test-city')).toMatchObject({ verifiedOn: daysAgo(9) });
  });
});

describe('launch-check (BR-16)', () => {
  const missing = async () => {
    const { code, out } = await evmarg('launch-check', '--json');
    const { ready, conditions } = JSON.parse(out);
    expect(code).toBe(ready ? 0 : 1);
    return conditions
      .filter(({ met }: { met: boolean }) => !met)
      .map(({ id, detail }: { id: string; detail: string }) => `${id}: ${detail}`);
  };

  test('says everything that is missing in the reference data', async () => {
    expect(await missing()).toEqual([
      'SM-11: Test City: 3 of 60 visible car stations checked in the last 180 days',
      'BR-16: First highway stretch, Test Highway: Partly covered, needs Verified',
      'SM-12: Test Highway: no coverage check is recorded for a highway stretch',
      'SM-12: Test Highway: 1 of 8 visible car stations checked in the last 180 days',
      'SM-12: Test Highway: those stations are from 1 of 3 networks',
      expect.stringContaining('SM-7: 1 of 5 networks'),
      expect.stringContaining('AC-118'),
      'BR-22: These outside sources are Shown: f1',
      'Section 11: The database holds invented test data',
    ]);
    expect((await evmarg('launch-check')).out).toContain('NOT READY');
  });

  test('passes when every condition is met, and fails again without the address (D11)', async () => {
    await addStations(60);
    await addStations(8, 'test-highway', 0.3);
    await change('area', 'record-check', 'test-highway', ...highwayCheck());
    expect((await change('area', 'set-status', 'test-highway', 'verified')).code).toBe(0);
    await change('source', 'hide', 'f1');
    await change('setting', 'contact-email', 'contact@evmarg-site.in');
    await pool.query("DELETE FROM app_setting WHERE name = 'reference_data'");
    await pool.query("UPDATE state SET slug = 'real-state'");
    expect(await missing()).toEqual([]);
    expect((await evmarg('launch-check')).out).toContain('READY: every condition');

    await pool.query("DELETE FROM app_setting WHERE name = 'contact_email'");
    expect(await missing()).toEqual(['AC-118: Contact email address: not set']);
  });

  test('an empty database is not ready', async () => {
    await pool.query('DELETE FROM coverage_check');
    for (const table of ['station_check', 'station_record', 'station', 'area']) {
      await pool.query(`DELETE FROM ${table}`);
    }
    const [city, highway] = await missing();
    expect([city, highway]).toEqual([
      'BR-16: There is no city area yet',
      'BR-16: There is no highway stretch yet',
    ]);
  });
});

describe('names that were put straight into the database', () => {
  test('a long but real contact address is printed whole', async () => {
    const address = `help@${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.in`;
    expect((await change('setting', 'contact-email', address)).code).toBe(0);
    expect((await evmarg('launch-check')).out).toContain(address);
  });

  test('cannot send codes or false lines to the screen', async () => {
    const seenOn = (on: string) => ['--source', 'sign', '--seen-on', on];
    const nasty = (name: string) => `${name}\u001b[2J\nok       BR-16  \u202e`;
    await pool.query('UPDATE network SET name = upper(slug) || $1::text', [nasty('')]);
    await pool.query("UPDATE area SET name = $1 WHERE slug = 'test-city'", [nasty('City')]);
    await change('source', 'add', 'f2', '--name', 'F2', '--kind', 'hub', '--credit', 'F2');
    await pool.query("UPDATE source SET name = $1 WHERE code IN ('f1', 'f2')", [nasty('F1')]);
    // A source of the map and places. The two that the migration adds stay as they are.
    await pool.query(
      `INSERT INTO source (code, name, kind, supplies, display, credit_text)
       VALUES ('f3', $1, 'hub', 'map_and_places', 'not_shown', 'F3')`,
      [nasty('F3')],
    );
    await pool.query("UPDATE app_setting SET value = $1 WHERE name = 'contact_email'", [
      nasty('a@b.example'),
    ]);
    await change('station', 'recheck', 'T5');
    const answers = [
      await evmarg('launch-check'),
      await evmarg('recheck', 'list'),
      await change('area', 'record-check', 'test-city', ...cityCheck()),
      await change('area', 'withdraw-check', 'test-city', '--on', today),
      await change('area', 'set-status', 'test-city', 'verified'),
      await change('network', 'add', 'n1'),
      await change('network', 'rename', 'n1', 'N2'),
      await change('network', 'alias', 'n1', 'n1'),
      await change('network', 'alias', 'n1', 'N2'),
      await change('network', 'contact', 'n1', 'phone', '1912', ...seenOn(daysAgo(1))),
      await change('network', 'contact', 'n1', 'phone', '1912', ...seenOn(daysAgo(1))),
      await change('network', 'contact', 'n1', 'phone', '1913', ...seenOn(daysAgo(900))),
      await change('network', 'contact', 'n1', 'phone', '--remove'),
      await change('network', 'contact', 'n1', 'phone', '--remove'),
      await change('network', 'rename', 'n1', 'New'),
      await change('source', 'show', 'f3'),
      await change('source', 'show', 'f2'),
      await change('source', 'show', 'f2', '--agreement', today),
      await change('source', 'change', 'f2', '--credit', 'New'),
      await change('source', 'change', 'f2', '--credit', 'New'),
      await change('source', 'hide', 'f2'),
      await evmarg('leads', 'list', '--source', 'f1'),
      await change('source', 'hide', 'f1'),
      await evmarg('leads', 'list'),
    ];
    for (const { out, err } of answers) {
      expect(out + err).not.toMatch(/(?!\n)[\p{Cc}\p{Cf}]|^ok {7}BR-16 {2}\?/mu);
    }
  });
});

// Starts the real program, which can take seconds on a busy computer.
describe('the program', { timeout: 120_000 }, () => {
  const program = resolve(import.meta.dirname, '../evmarg.ts');
  const run = (input: string, ...args: string[]) =>
    spawnSync(process.execPath, [program, ...args], {
      input,
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    });

  test('reads a file, prints JSON and gives the exit code', () => {
    const header = 'id,state,name,context,alt_names,lat,lon,rank\n';
    const places = `${header}add-new,test-state,New Village,Test State,,0.6,0,4\n`;
    const loaded = run(places, 'places', 'load', '--reason', 'Test', '--json');
    expect(loaded).toMatchObject({ status: 0, stderr: '' });
    expect(JSON.parse(loaded.stdout)).toMatchObject({ before: 2, after: 1 });

    const empty = run('', 'geo', 'check');
    expect(empty).toMatchObject({ status: 2, stdout: '' });
    expect(empty.stderr).toContain('The file is empty');
    const damaged = run('{', 'geo', 'apply', '--reason', 'Test');
    expect(damaged).toMatchObject({ status: 2, stdout: '' });
    expect(damaged.stderr).not.toContain('    at ');
    expect(run('', 'station').status).toBe(2);
    expect(run('', 'launch-check').status).toBe(1);
  });

  test('an answer that cannot be shown does not look like a failed change', async () => {
    // Opened only for reading, so printing to it fails.
    const readOnly = openSync(program, 'r');
    const blind = (...args: string[]) =>
      spawnSync(process.execPath, [program, ...args], {
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
        stdio: ['ignore', readOnly, 'pipe'],
      });
    try {
      const hidden = blind('station', 'hide', 'T1', '--reason', 'Test');
      expect([hidden.status, hidden.stderr]).toEqual([0, expect.stringContaining('did its work')]);
      expect(await isVisible('T1')).toBe(false);
      const list = blind('recheck', 'list');
      expect([list.status, list.stderr]).toEqual([4, expect.stringContaining('not be shown')]);
    } finally {
      closeSync(readOnly);
    }
  });
});
