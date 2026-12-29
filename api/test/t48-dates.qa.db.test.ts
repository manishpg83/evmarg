// QA for T48: no check date or price date before 2020-01-01 in our own list (BR-7, AC-32, V18 to
// V20). Everything in it is invented.
import { spawnSync } from 'node:child_process';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { heldStations } from '../src/db/records.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { reportText } from '../src/import/report.ts';
import { applyImport, checkImport } from '../src/import/run.ts';
import { csvFile, row, today, type Row } from '../src/import/testing.ts';

const pool = createPool(testDatabaseUrl());
const by = { staffId: 1, reason: 'QA' };

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

/** The trial run, then the import of the same file. */
async function both(rows: Row[], source = 'own') {
  const bytes = csvFile(rows);
  const { planCode, report: trial } = await checkImport(pool, { source, bytes, today });
  if (planCode === null) throw new Error(trial.refusals.join(' '));
  return { trial, done: await applyImport(pool, by, { source, bytes, planCode, today }) };
}
const held = async (id: string, source = 'own') =>
  (await heldStations(pool, source)).find((station) => station.id === id);
const visible = async (id: string) =>
  (
    await pool.query(
      `SELECT 1 FROM station s WHERE public_id = $2
         AND s.id IN (SELECT v.station_id FROM visible_station($1::date) v)`,
      [today, id],
    )
  ).rowCount === 1;

const good = row({ station_id: 'D2', latitude: '0.1200' });
const checked = (day: string): Row => ({ checked_on: day });
const priced = (day: string): Row => ({ price: 'Rs 18 per kWh', price_seen_on: day });

describe('BR-7, AC-32: a date before 2020-01-01', () => {
  test.each<[string, string, Row]>([
    ['V18 checked the day before', 'checked_on', checked('2019-12-31')],
    ['V20 price seen the day before', 'price_seen_on', priced('2019-12-31')],
    [
      'checked and reviewed in 1999',
      'checked_on',
      { ...checked('1999-01-01'), reviewed_on: '1999-01-01' },
    ],
    ['price seen in 1999', 'price_seen_on', priced('1999-06-15')],
    ['checked in year 1', 'checked_on', checked('0001-01-01')],
    ['price seen in year 202', 'price_seen_on', priced('0202-06-15')],
  ])('%s: only this row is rejected, in both runs', async (_, column, changes) => {
    const { trial, done } = await both([row(changes), good]);
    for (const report of [trial, done]) {
      expect(report.rejected).toEqual([
        {
          row: 2,
          id: 'D1',
          reasons: [expect.stringMatching(new RegExp(`^${column} is before 2020-01-01`))],
          earlierVersionStays: false,
        },
      ]);
      expect(report.counts).toMatchObject({ rows: 2, added: 1, rejected: 1 });
      expect(report.added.map(({ id }) => id)).toEqual(['D2']);
      const lines = reportText(report).split('\n');
      const at = lines.indexOf('  Row 2, D1');
      expect(at).toBeGreaterThan(0);
      expect(lines[at + 1]).toContain(`${column} is before 2020-01-01`);
    }
    expect(await held('D1')).toBeUndefined();
    expect(await visible('D2')).toBe(true);
    const { rows } = await pool.query('SELECT outcome, report FROM import_run ORDER BY id DESC');
    expect(rows[0]).toMatchObject({ outcome: 'applied', report: { rejected: done.rejected } });
  });

  test('V19: checked on 2020-01-01 is accepted, and not visible', async () => {
    const { trial, done } = await both([row(checked('2020-01-01')), good]);
    expect(trial.rejected).toEqual([]);
    expect(done.counts).toMatchObject({ added: 2, rejected: 0 });
    expect(await held('D1')).toMatchObject({ confirmedOn: '2020-01-01' });
    expect(await visible('D1')).toBe(false);
    expect(await visible('D2')).toBe(true);
  });

  test('V20: a price seen on 2020-01-01 is published', async () => {
    const { done } = await both([row(priced('2019-12-31')), { ...good, ...priced('2020-01-01') }]);
    expect(done.rejected.map(({ id }) => id)).toEqual(['D1']);
    expect(await held('D2')).toMatchObject({ priceSeenOn: '2020-01-01' });
    expect(await visible('D2')).toBe(true);
  });

  test('both dates and another fault: each has its own reason', async () => {
    const { done } = await both([
      row({ ...checked('2019-12-31'), ...priced('2019-12-31'), pin_code: '1' }),
      good,
    ]);
    const reasons = done.rejected[0]!.reasons.join('\n');
    expect(done.rejected[0]!.reasons).toHaveLength(3);
    for (const column of ['checked_on', 'price_seen_on', 'pin_code']) {
      expect(reasons).toMatch(new RegExp(`^${column} `, 'm'));
    }
  });

  test('an earlier version stays as it was and visible, also when the file comes twice', async () => {
    await both([row(), good]);
    const before = await held('D1');
    const audits = async () =>
      (await pool.query("SELECT 1 FROM audit_log WHERE entity = 'station'")).rowCount;
    const logged = await audits();
    for (const changes of [checked('2019-12-31'), priced('2019-12-31')]) {
      for (let time = 0; time < 2; time += 1) {
        const { trial, done } = await both([row({ name: 'New name', ...changes }), good]);
        for (const report of [trial, done]) {
          expect(report.rejected).toMatchObject([{ id: 'D1', earlierVersionStays: true }]);
          expect(report.counts).toMatchObject({ unchanged: 1, changed: 0, removed: 0 });
        }
        expect(await held('D1')).toEqual(before);
      }
    }
    expect(await visible('D1')).toBe(true);
    expect(await audits()).toBe(logged);
  });

  test('a rejected row brings no network and no duplicate decision with it', async () => {
    const { done } = await both([
      row({ ...checked('2019-12-31'), network: 'Early Net', separate_from: 'D2' }),
      good,
    ]);
    expect(done.newNetworks).toEqual([]);
    expect(done.decisions).toEqual([]);
    expect((await pool.query("SELECT 1 FROM network WHERE name = 'Early Net'")).rowCount).toBe(0);
  });

  test('a file with only early rows adds nothing and lists each row', async () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      row({ station_id: `E${i}`, latitude: `0.1${i}00`, ...checked('2019-12-31') }),
    );
    const { report } = await checkImport(pool, { source: 'own', bytes: csvFile(rows), today });
    expect(report.rejected.map(({ id }) => id)).toEqual(['E0', 'E1', 'E2', 'E3', 'E4']);
    expect(report.counts).toMatchObject({ added: 0, rejected: 5 });
  });

  test('a future or unreadable date keeps its own reason', async () => {
    const { done } = await both([
      row(checked('2026-12-24')),
      row({ station_id: 'D3', latitude: '0.1300', ...checked('31-12-2019') }),
      row({ station_id: 'D4', latitude: '0.1400', ...priced('2019-02-29') }),
      good,
    ]);
    expect(done.rejected.map(({ reasons }) => reasons.join())).toEqual([
      expect.stringContaining('is in the future'),
      expect.stringContaining('YYYY-MM-DD'),
      expect.stringContaining('YYYY-MM-DD'),
    ]);
    expect(JSON.stringify(done.rejected)).not.toContain('2020-01-01');
  });

  test('an outside source has no such limit', async () => {
    const outside = { source: 'F1', licence: 'Test Licence' };
    const { done } = await both(
      [row({ ...outside, ...checked('2019-12-31'), ...priced('2019-12-31') })],
      'f1',
    );
    expect(done.counts).toMatchObject({ added: 1, rejected: 0 });
    expect(await held('D1', 'f1')).toMatchObject({
      confirmedOn: '2019-12-31',
      priceSeenOn: '2019-12-31',
    });
  });

  test('the command shows the reason and saves the other row', { timeout: 120_000 }, async () => {
    await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [userInfo().username]);
    const program = resolve(import.meta.dirname, '../src/evmarg.ts');
    const evmarg = (...args: string[]) =>
      spawnSync(process.execPath, [program, 'import', ...args, '--source', 'own'], {
        input: csvFile([row(checked('2019-12-31')), good]),
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
      });
    const reason = /Row 2, D1\r?\n\s+checked_on is before 2020-01-01/;
    const trial = evmarg('check');
    expect([trial.stderr, trial.status]).toEqual(['', 0]);
    expect(trial.stdout).toMatch(reason);
    expect(await held('D2')).toBeUndefined();
    const plan = /Plan code: (\S+)/.exec(trial.stdout)![1]!;
    const applied = evmarg('apply', '--reason', 'QA', '--plan', plan);
    expect([applied.stderr, applied.status]).toEqual(['', 0]);
    expect(applied.stdout).toMatch(reason);
    expect(await held('D1')).toBeUndefined();
    expect(await held('D2')).toBeDefined();
  });
});
