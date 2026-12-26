// QA, T25: an area cannot be verified on a day that has not come yet, and a reference load that cannot
// get its locks says so and loses nothing. Expected values come from AC-108, BR-21, "Days are calendar
// days in India" and findings m1 and m3 of the T18 review, not from the code.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import type { PoolClient } from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { reassignStations, saveArea, saveState, setAreaStatus } from '../src/db/changes.ts';
import { createPool, inTransaction, takeLock } from '../src/db/pool.ts';
import { heldStations, saveStation } from '../src/db/records.ts';
import { addReference, loadReference, resetReference } from '../src/db/reference.ts';
import { DataProblem } from '../src/domain/problems.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { applyImport, checkImport } from '../src/import/run.ts';
import { csvFile, row } from '../src/import/testing.ts';

const pool = createPool(testDatabaseUrl());
const today = '2026-12-24';
const by = { staffId: 1, reason: 'QA T25' };
const busy = 'Another change is still running. Nothing was changed. Try again later.';
const advisory = "SELECT pg_advisory_xact_lock(hashtext('evmarg maintainer change'))";

beforeEach(() => resetReference(pool, today));
afterEach(() => vi.useRealTimers());
afterAll(() => pool.end());

const change = <T>(work: (client: PoolClient) => Promise<T>) => inTransaction(pool, work);
const caught = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => 'no error',
    (error: unknown) => error,
  );

/** Every row of every table with the transaction that wrote it, and every ID counter. */
async function everything(): Promise<Record<string, unknown>> {
  const { rows: tables } = await pool.query<{ name: string }>(
    `SELECT quote_ident(relname) AS name FROM pg_class
     WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`,
  );
  const all: Record<string, unknown> = {};
  for (const { name } of tables) {
    const { rows } = await pool.query(
      `SELECT t.xmin::text || ' ' || t::text AS line FROM ${name} t ORDER BY 1`,
    );
    all[name] = rows.map(({ line }: { line: string }) => line);
  }
  const { rows: counters } = await pool.query<{ name: string }>(
    `SELECT quote_ident(relname) AS name FROM pg_class
     WHERE relnamespace = 'public'::regnamespace AND relkind = 'S' ORDER BY 1`,
  );
  for (const { name } of counters) {
    all[name] = (await pool.query(`SELECT last_value, is_called FROM ${name}`)).rows;
  }
  return all;
}

const areaRow = async (slug: string) =>
  (await pool.query(`SELECT status, verified_on AS "verifiedOn" FROM area WHERE slug = $1`, [slug]))
    .rows[0];

/** Another program with plain SQL, in a transaction that stays open while work runs. */
async function beside<T>(
  statements: string[],
  work: (other: PoolClient) => Promise<T>,
): Promise<T> {
  const other = await pool.connect();
  try {
    await other.query('BEGIN');
    for (const sql of statements) await other.query(sql);
    return await work(other);
  } finally {
    await other.query('ROLLBACK').catch(() => undefined);
    other.release();
  }
}

const someoneWaits = () =>
  vi.waitFor(
    async () => {
      // Only this database: another program on the same server may wait too.
      const { rows } = await pool.query(
        `SELECT 1 FROM pg_locks WHERE NOT granted
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      );
      expect(rows).not.toEqual([]);
    },
    { timeout: 10_000, interval: 50 },
  );

function expectBusy(error: unknown): void {
  expect(error).toBeInstanceOf(DataProblem);
  expect((error as Error).message).toBe(busy);
}

describe('the verified date of an area (AC-108, BR-21)', () => {
  test.each(['2026-12-25', '2026-12-31', '2027-01-01', '2028-02-29', '2099-01-01', '9999-12-31'])(
    '%s is after today: refused, and nothing is written or logged',
    async (date) => {
      for (const slug of ['test-town', 'test-city']) {
        const before = await everything();
        const error = await caught(
          change((c) => setAreaStatus(c, by, slug, 'verified', date, today)),
        );
        expect(error).toBeInstanceOf(DataProblem);
        expect((error as Error).message).toMatch(/future/);
        expect(await everything()).toEqual(before);
      }
    },
  );

  test('a caller that goes on after the refusal has still written nothing', async () => {
    const before = await everything();
    await change(async (c) => {
      await expect(
        setAreaStatus(c, by, 'test-city', 'verified', '2026-12-25', today),
      ).rejects.toThrow('future');
    });
    expect(await everything()).toEqual(before);
  });

  test('today and earlier days are accepted, logged once, and can be entered again', async () => {
    const verify = (date: string) =>
      change((c) => setAreaStatus(c, by, 'test-town', 'verified', date, today));
    await verify(today);
    expect(await areaRow('test-town')).toEqual({ status: 'verified', verifiedOn: today });
    await verify(today);
    await verify('2026-12-23');
    const { rows } = await pool.query(
      `SELECT field, old_value AS old, new_value AS new FROM audit_log
       WHERE entity = 'area' AND entity_id = 'test-town' AND reason = 'QA T25' ORDER BY id`,
    );
    expect(rows).toEqual([
      { field: 'status', old: 'not_covered', new: 'verified' },
      { field: 'verifiedOn', old: null, new: today },
      { field: 'verifiedOn', old: today, new: '2026-12-23' },
    ]);
  });

  test('the other rules stay: no date for another status, a date for "verified", a real date', async () => {
    const before = await everything();
    const set = (status: 'verified' | 'partly_covered' | 'not_covered', date: string | null) =>
      change((c) => setAreaStatus(c, by, 'test-city', status, date, today));
    await expect(set('verified', null)).rejects.toThrow('needs the date');
    await expect(set('partly_covered', '2026-12-25')).rejects.toThrow('needs the date');
    await expect(set('not_covered', '2026-12-25')).rejects.toThrow('needs the date');
    for (const text of ['2026-12-32', 'tomorrow', 'infinity', '25-12-2026', ' 2026-12-25', '']) {
      await expect(set('verified', text), text).rejects.toBeInstanceOf(DataProblem);
    }
    expect(await everything()).toEqual(before);
    await set('not_covered', null);
    expect(await areaRow('test-city')).toEqual({ status: 'not_covered', verifiedOn: null });
  });

  // Midnight in India is 18:30 UTC.
  test.each([
    ['one moment before midnight', '2026-12-24T18:29:59.999Z', '2026-12-24', '2026-12-25'],
    ['midnight', '2026-12-24T18:30:00.000Z', '2026-12-25', '2026-12-26'],
    ['before midnight in UTC', '2026-12-24T23:59:59.999Z', '2026-12-25', '2026-12-26'],
    ['after midnight in UTC', '2026-12-25T00:00:00.000Z', '2026-12-25', '2026-12-26'],
    ['the last moment of a year', '2026-12-31T18:29:59.999Z', '2026-12-31', '2027-01-01'],
    ['a new year', '2026-12-31T18:30:00.000Z', '2027-01-01', '2027-01-02'],
    ['the evening before a leap day', '2028-02-28T18:29:59.999Z', '2028-02-28', '2028-02-29'],
    ['a leap day', '2028-02-28T18:30:00.000Z', '2028-02-29', '2028-03-01'],
  ])('a caller that gives no day, %s', async (_name, moment, day, next) => {
    vi.useFakeTimers({ now: new Date(moment), toFake: ['Date'] });
    const verify = (date: string) =>
      change((c) => setAreaStatus(c, by, 'test-town', 'verified', date));
    const before = await everything();
    await expect(verify(next)).rejects.toThrow('future');
    expect(await everything()).toEqual(before);
    await verify(day);
    expect(await areaRow('test-town')).toEqual({ status: 'verified', verifiedOn: day });
  });

  test('with the real clock, a later day is refused and today in India accepted', async () => {
    const inIndia = (days: number) =>
      new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
    const verify = (date: string) =>
      change((c) => setAreaStatus(c, by, 'test-town', 'verified', date));
    // Two days, so that midnight during this test cannot change the result.
    await expect(verify(inIndia(2))).rejects.toThrow('future');
    await verify(inIndia(0));
  });

  test('changes at the same moment: only those with a day that has come are saved', async () => {
    const dates = [today, '2026-12-25', today, '2026-12-26'];
    const results = await Promise.allSettled(
      dates.map((date) =>
        change((c) => setAreaStatus(c, by, 'test-town', 'verified', date, today)),
      ),
    );
    expect(results.map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'rejected',
    ]);
    expect(await areaRow('test-town')).toEqual({ status: 'verified', verifiedOn: today });
  });

  test('the reference load works at midnight in India, and for any day it is given', async () => {
    for (const moment of ['2026-12-24T18:29:59.999Z', '2026-12-24T18:30:00.000Z']) {
      vi.useFakeTimers({ now: new Date(moment), toFake: ['Date'] });
      await loadReference(pool);
      vi.useRealTimers();
    }
    for (const day of ['2024-02-29', '2031-01-01']) await loadReference(pool, day);
    expect((await areaRow('test-city')).status).toBe('verified');
  });
});

describe('a reference load that cannot get its locks (m3)', () => {
  const insertStaff = "INSERT INTO staff (code, name) VALUES ('REAL', 'Someone')";
  const loads = {
    loadReference: () => loadReference(pool, today),
    'addReference growth': () => addReference(pool, 'growth', today),
  };

  // The other program's INSERT moves the staff counter at once, even when it is undone later. So each
  // test looks at the data after that INSERT.
  test.each(Object.entries(loads))(
    '%s after the lock time limit: the clear message, and nothing is lost',
    async (_name, load) => {
      await beside([insertStaff], async () => {
        const before = await everything();
        expectBusy(await caught(load()));
        expect(await everything()).toEqual(before);
      });
      await load();
    },
    90_000,
  );

  test('a load that reaches the query time limit first gives the same message', async () => {
    const quick = createPool(testDatabaseUrl(), { queryLimitMs: 1_000 });
    try {
      await beside([insertStaff], async () => {
        const before = await everything();
        expectBusy(await caught(loadReference(quick, today)));
        expectBusy(await caught(addReference(quick, 'growth', today)));
        expect(await everything()).toEqual(before);
      });
    } finally {
      await quick.end();
    }
  });

  test('the command db:seed:reference prints one line and ends with code 1', async () => {
    await beside([insertStaff], async () => {
      const before = await everything();
      const run = await new Promise<{ code: number | null; text: string }>((done, fail) => {
        const child = spawn(
          process.execPath,
          [resolve(import.meta.dirname, '../src/db/seed-reference.ts')],
          { env: { ...process.env, DATABASE_URL: testDatabaseUrl() } },
        );
        let text = '';
        child.stdout.on('data', (part) => (text += String(part)));
        child.stderr.on('data', (part) => (text += String(part)));
        child.on('error', fail);
        child.on('close', (code) => done({ code, text }));
      });
      expect(run).toEqual({ code: 1, text: `${busy} Nothing was loaded.\n` });
      expect(await everything()).toEqual(before);
    });
  }, 90_000);

  test.each(Object.entries(loads))(
    '%s stopped by a deadlock: the clear message, and both sides lose nothing',
    async (_name, load) => {
      await beside([insertStaff, "SET LOCAL deadlock_timeout = '25s'"], async (other) => {
        const before = await everything();
        const loading = caught(load());
        await someoneWaits();
        // The load holds the tables that come before staff, and waits for staff.
        await other.query("INSERT INTO daily_total VALUES ('2026-12-24', 'search', 'all', 1)");
        expectBusy(await loading);
        expect(await everything()).toEqual(before);
        await other.query('COMMIT');
        const after = await everything();
        expect(after.staff).toHaveLength((before.staff as string[]).length + 1);
        expect(after.daily_total).toHaveLength((before.daily_total as string[]).length + 1);
        expect({ ...after, staff: 0, daily_total: 0 }).toEqual({
          ...before,
          staff: 0,
          daily_total: 0,
        });
      });
      // The row of the other program is real data, so the next load refuses it by name.
      await expect(load()).rejects.toThrow(/daily_total.*staff/);
    },
    90_000,
  );

  test('when PostgreSQL stops the other side of the deadlock, the load goes on', async () => {
    const setUp = [insertStaff, "SET LOCAL deadlock_timeout = '10ms'"];
    await beside(setUp, async (other) => {
      const slow = createPool(testDatabaseUrl());
      slow.on('connect', (client) => void client.query("SET deadlock_timeout = '25s'"));
      try {
        const loading = caught(loadReference(slow, today));
        await someoneWaits();
        const error = await caught(other.query('LOCK TABLE station IN ROW EXCLUSIVE MODE'));
        expect(error).toMatchObject({ code: '40P01' });
        await other.query('ROLLBACK');
        expect(await loading).toBe('no error');
      } finally {
        await slow.end();
      }
    });
    expect((await heldStations(pool, 'own')).length).toBeGreaterThan(0);
  }, 90_000);

  // This does not stop LOCK TABLE, so the load waits later, when it deletes the rows.
  const rowLock = "SELECT 1 FROM station WHERE public_id = 'T1' FOR UPDATE";

  test('plain SQL that holds one row: the load stops, and nothing is lost', async () => {
    await beside([rowLock], async () => {
      const before = await everything();
      expect(await caught(loadReference(pool, today))).toBeInstanceOf(Error);
      expect(await everything()).toEqual(before);
    });
    await loadReference(pool, today);
  }, 90_000);

  // Open, minor: finding Q1 in .agency/reports/T25-r1-qa.md.
  test.fails(
    'plain SQL that holds one row: the clear message',
    async () => {
      await beside([rowLock], async () => expectBusy(await caught(loadReference(pool, today))));
    },
    90_000,
  );
});

describe('takeLock hides nothing else, and other changes report the same as before', () => {
  test.each([
    ['a table that does not exist', 'LOCK TABLE nowhere IN SHARE MODE', '42P01'],
    ['a mistake in the SQL', 'LOCK TABEL staff', '42601'],
    ['a failed calculation', 'SELECT 1 / 0', '22012'],
    ['a stopped connection', 'SELECT pg_terminate_backend(pg_backend_pid())', '57P01'],
    ['a failed rule', "INSERT INTO staff (code, name) VALUES ('TEST-M1', 'x')", '23505'],
  ])('%s keeps its own error', async (_name, sql, code) => {
    const own = createPool(testDatabaseUrl());
    own.on('connect', (client) => client.on('error', () => undefined));
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const error = await caught(inTransaction(own, (c) => takeLock(c, sql)));
      expect(error).not.toBeInstanceOf(DataProblem);
      expect(error).toMatchObject({ code });
      expect(await inTransaction(own, () => Promise.resolve('works'))).toBe('works');
    } finally {
      said.mockRestore();
      await own.end();
    }
  });

  test('a database that does not answer is not called "still running"', async () => {
    const nobody = createPool('postgresql://postgres@127.0.0.1:1/x_test');
    const error = await caught(loadReference(nobody, today));
    expect(error).not.toBeInstanceOf(DataProblem);
    expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    await nobody.end();
  });

  test('a time limit or a lock limit in the work itself keeps its own code', async () => {
    const quick = createPool(testDatabaseUrl(), { queryLimitMs: 500 });
    const slow = await caught(inTransaction(quick, (c) => c.query('SELECT pg_sleep(5)')));
    await quick.end();
    expect(slow).not.toBeInstanceOf(DataProblem);
    expect(slow).toMatchObject({ code: '57014' });
    const locked = await beside(["SELECT 1 FROM area WHERE slug = 'test-town' FOR UPDATE"], () =>
      caught(
        inTransaction(pool, (c) => setAreaStatus(c, by, 'test-town', 'verified', today, today), {
          lockWaitMs: 200,
        }),
      ),
    );
    expect(locked).not.toBeInstanceOf(DataProblem);
    expect(locked).toMatchObject({ code: '55P03' });
  });

  test('area, state and station changes beside another change give the same message', async () => {
    const [t1] = await heldStations(pool, 'own');
    const box = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [5, 5],
          [6, 5],
          [6, 6],
          [5, 6],
          [5, 5],
        ],
      ],
    };
    const works: ((c: PoolClient) => Promise<unknown>)[] = [
      (c) => setAreaStatus(c, by, 'test-town', 'verified', today, today),
      (c) => reassignStations(c, by),
      (c) => saveState(c, by, { slug: 'new-state', name: 'New', boundary: box }),
      (c) =>
        saveArea(c, by, {
          slug: 'new-area',
          state: 'test-state',
          name: 'New',
          type: 'city',
          roadLine: null,
          reference: { name: 'x', lat: 5, lon: 5 },
          boundary: box,
        }),
      (c) => saveStation(c, by, 'own', { ...t1!, name: 'Other name' }, t1, today),
    ];
    const before = await everything();
    await beside([advisory], async () => {
      for (const work of works) {
        expectBusy(await caught(inTransaction(pool, work, { lockWaitMs: 200 })));
      }
    });
    expect(await everything()).toEqual(before);
  });

  test('an import beside another change is refused with the same message, and then works', async () => {
    const input = { source: 'own', bytes: csvFile([row()]), today };
    const { report, planCode } = await checkImport(pool, input);
    expect(report.refusals).toEqual([]);
    const before = await everything();
    await beside([advisory], async () =>
      expectBusy(await caught(applyImport(pool, by, { ...input, planCode: planCode! }))),
    );
    expect(await everything()).toEqual(before);
    const applied = await applyImport(pool, by, { ...input, planCode: planCode! });
    expect(applied.outcome).toBe('applied');
  }, 90_000);
});
