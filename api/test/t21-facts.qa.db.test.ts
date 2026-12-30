// QA for T21: changed facts need a later review (BR-18, AC-32, V16, V17), and the findings of the T11
// review. Written from the requirements. Everything in it is invented.
import { spawnSync } from 'node:child_process';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { mapSpelling } from '../src/db/changes.ts';
import { getStation } from '../src/db/lists.ts';
import { createPool, inTransaction } from '../src/db/pool.ts';
import { heldStations } from '../src/db/records.ts';
import { resetReference } from '../src/db/reference.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { columns, type Column } from '../src/import/columns.ts';
import { requireMaintainer } from '../src/import/maintainer.ts';
import { readStationFile } from '../src/import/read-csv.ts';
import { reportText } from '../src/import/report.ts';
import { applyImport, checkImport } from '../src/import/run.ts';
import { csvFile, row, today, type Row } from '../src/import/testing.ts';

const pool = createPool(testDatabaseUrl());
const by = { staffId: 1, reason: 'QA' };

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

const checkRows = (...rows: Row[]) =>
  checkImport(pool, { source: 'own', bytes: csvFile(rows), today });
/** For a file in which every row is rejected: there is nothing to apply then. */
const refused = async (...rows: Row[]) => {
  const { planCode, report } = await checkRows(...rows);
  expect(planCode).toBeNull();
  expect(report.refusals).toEqual(['No row of the file can be used.']);
  return report;
};
async function apply(...rows: Row[]) {
  const bytes = csvFile(rows);
  const { planCode, report } = await checkImport(pool, { source: 'own', bytes, today });
  if (planCode === null) throw new Error(report.refusals.join(' '));
  const done = await applyImport(pool, by, { source: 'own', bytes, planCode, today });
  // AC-32: "The trial run gives the same result".
  const times = { kind: 0, outcome: 0, startedAt: 0, finishedAt: 0 };
  expect({ ...done, ...times }).toEqual({ ...report, ...times });
  return done;
}
const station = async (id: string) =>
  (await heldStations(pool, 'own')).find((held) => held.id === id);

/** Every column is filled in. Checked 20 December, reviewed 21 December. Today is 23 December. */
const full = row({
  road: 'NH-T',
  direction: 'towards',
  towards: 'Test Town',
  operator: 'Operator A',
  connector_2_type: 'Odd plug',
  connector_2_quantity: '1',
  connector_2_power_kw: '7.4',
  opening_hours: '24 hours',
  price: 'Rs 10',
  price_seen_on: '2026-12-20',
  printed_number: 'P-1',
  vehicles_served: 'Cars',
  how_checked: 'By the operator',
  source: 'Operator permission',
  permission_ref: 'permission-1',
  finding_note: 'Basement 2',
});

/** Field of section 8.4, column that the maintainer must be pointed to, and the change. */
const facts: [string, Column | 'connectors', Row][] = [
  ['name', 'name', { name: 'Test station D1b' }],
  ['name, only a capital', 'name', { name: 'Test Station D1' }],
  ['address', 'address', { address: 'Plot D2, Test Road, Test City' }],
  ['PIN code', 'pin_code', { pin_code: '000009' }],
  ['latitude', 'latitude', { latitude: '0.1000001' }],
  ['longitude', 'longitude', { longitude: '-0.0000001' }],
  ['road', 'road', { road: 'NH-9' }],
  ['road taken away', 'road', { road: '' }],
  ['direction', 'direction', { direction: 'not known', towards: '' }],
  ['towards', 'towards', { towards: 'Test City' }],
  ['network', 'network', { network: 'N2' }],
  ['network that is new', 'network', { network: 'Brand New Net' }],
  ['network no longer known', 'network', { network: 'Network not known' }],
  ['operator', 'operator', { operator: 'Operator B' }],
  ['operator taken away', 'operator', { operator: '' }],
  ['connector type', 'connectors', { connector_1_type: 'CHAdeMO' }],
  ['connector number', 'connectors', { connector_1_quantity: '1' }],
  ['connector power', 'connectors', { connector_1_power_kw: '60.1' }],
  ['connector power not known', 'connectors', { connector_1_power_kw: 'not known' }],
  ['name of an odd connector', 'connectors', { connector_2_type: 'Strange plug' }],
  [
    'one connector more',
    'connectors',
    { connector_3_type: 'Type 2', connector_3_quantity: '1', connector_3_power_kw: '22' },
  ],
  [
    'one connector less',
    'connectors',
    { connector_2_type: '', connector_2_quantity: '', connector_2_power_kw: '' },
  ],
  ['charging points', 'charging_points', { charging_points: '1' }],
  ['status', 'status', { status: 'Out of service' }],
  ['access', 'access', { access: 'Paid entry' }],
  ['opening hours', 'opening_hours', { opening_hours: '9 to 5' }],
  ['price', 'price', { price: 'Rs 11' }],
  ['price date', 'price_seen_on', { price_seen_on: '2026-12-19' }],
  ['price taken away', 'price', { price: '', price_seen_on: '' }],
  ['printed number', 'printed_number', { printed_number: 'P-2' }],
  ['vehicles', 'vehicles_served', { vehicles_served: 'Two- and three-wheelers only' }],
  ['how checked', 'how_checked', { how_checked: 'In person', source: 'Own check' }],
  ['date checked, later', 'checked_on', { checked_on: '2026-12-21' }],
  ['date checked, earlier', 'checked_on', { checked_on: '2026-12-19' }],
  ['licence', 'licence', { licence: 'permission-1' }],
  ['permission', 'permission_ref', { permission_ref: 'permission-2' }],
  ['evidence', 'evidence_ref', { evidence_ref: 'test-evidence-2' }],
  ['finding note', 'finding_note', { finding_note: 'Basement 3' }],
  ['finding note taken away', 'finding_note', { finding_note: '' }],
  ['finding note that is left out', 'finding_note', { finding_note: 'x'.repeat(121) }],
];

/** Changes that need no new review: architecture, section 6, and BR-18. */
const free: [string, Row][] = [
  ['state and area as codes', { state: 'test-state', area: 'test-city' }],
  ['accuracy', { accuracy_m: '3' }],
  ['collector', { collector: 'TEST-M1' }],
  ['reviewer', { reviewer: 'TEST-M1' }],
  ['a later review alone', { reviewed_on: today }],
  ['network in other letters', { network: 'n1' }],
  ['network with odd spaces', { network: '  N1 ' }],
  ['connector type in other letters', { connector_1_type: 'ccs-2' }],
  ['power as 60.0', { connector_1_power_kw: '60.0' }],
  ['latitude with more zeros', { latitude: '0.100000' }],
  ['PIN code with a space', { pin_code: '000 000' }],
  ['two spaces in the name', { name: 'Test  station D1 ' }],
  [
    'another order of the connectors, with an empty place',
    {
      ...{ connector_1_type: 'Odd plug', connector_1_quantity: '1', connector_1_power_kw: '7.4' },
      ...{ connector_2_type: '', connector_2_quantity: '', connector_2_power_kw: '' },
      ...{ connector_5_type: 'CCS2', connector_5_quantity: '2', connector_5_power_kw: '60' },
    },
  ],
];

const reasonFor = (column: string, heldReview = '2026-12-21') =>
  `reviewed_on must be later than ${heldReview}, the review that we hold, because this changed: ${column}`;

describe('BR-18, AC-32: every station fact', () => {
  test('the lists here name every column', () => {
    const named = new Set([...facts, ...free].flatMap((entry) => Object.keys(entry.at(-1)!)));
    const missing = columns.filter((column) => !named.has(column));
    // The ID says which station it is. The others are not facts, and have tests of their own.
    expect(missing.filter((column) => !/^connector_[346]_/.test(column))).toEqual([
      'station_id',
      'duplicate_of',
      'separate_from',
    ]);
  });

  test.each(facts)(
    '%s: rejected with the same review date, the other row saved, accepted a day later',
    async (_, column, changes) => {
      await apply(full);
      const before = await station('D1');
      const report = await apply(
        { ...full, ...changes },
        row({ station_id: 'D2', latitude: '0.12' }),
      );
      expect(report.counts).toMatchObject({ added: 1, changed: 0, removed: 0, rejected: 1 });
      expect(report.rejected).toEqual([
        { row: 2, id: 'D1', earlierVersionStays: true, reasons: [expect.any(String)] },
      ]);
      const [reason] = report.rejected[0]!.reasons;
      expect(reason).toContain('reviewed_on must be later than 2026-12-21');
      expect(reason!.split('changed: ')[1]!.split(', ')).toContain(column);
      expect(await station('D1')).toEqual(before);
      expect(await station('D2')).toBeDefined();

      const later = await apply({ ...full, ...changes, reviewed_on: '2026-12-22' });
      expect(later.counts).toMatchObject({ changed: 1, rejected: 0 });
      const after = await station('D1');
      expect(after).not.toEqual(before);
      expect(after!.check!.reviewedOn).toBe('2026-12-22');
    },
  );

  test('one fact changed: the reason names that one only, and no value from the row', async () => {
    await apply(full);
    const one = await refused({ ...full, name: 'Zzsecret', connector_1_power_kw: '61' });
    expect(one.rejected[0]!.reasons).toEqual([reasonFor('name, connectors')]);
    expect(reportText(one)).toContain('D1');
    expect(JSON.stringify(one)).not.toContain('Zzsecret');
  });

  test('status Removed needs it too, and then the station goes', async () => {
    await apply(row());
    const report = await refused(row({ status: 'Removed' }));
    expect(report.counts).toMatchObject({ removed: 0, rejected: 1 });
    expect((await station('D1'))!.status).toBe('operational');
    const done = await apply(row({ status: 'Removed', reviewed_on: today }));
    expect(done.counts).toMatchObject({ removed: 1, rejected: 0 });
  });

  test('a removed station that comes back needs a later review too', async () => {
    await apply(row());
    await apply(row({ status: 'Removed', reviewed_on: '2026-12-22' }));
    expect((await refused(row({ reviewed_on: '2026-12-22' }))).rejected[0]!.reasons).toEqual([
      reasonFor('status', '2026-12-22'),
    ]);
    expect((await apply(row({ reviewed_on: today }))).counts).toMatchObject({
      changed: 1,
      rejected: 0,
    });
  });
});

describe('BR-18: what is no change', () => {
  test.each(free)('%s: not rejected with the same review date', async (_, changes) => {
    await apply(full);
    const { counts, rejected } = await apply({ ...full, ...changes });
    expect(rejected).toEqual([]);
    expect(counts.changed + counts.unchanged).toBe(1);
  });

  test('duplicate_of and separate_from of a published station', async () => {
    await apply(row(), row({ station_id: 'D2', latitude: '0.12' }));
    const report = await apply(row({ separate_from: 'D2' }));
    expect(report.rejected).toEqual([]);
    expect(report.decisions).toHaveLength(1);
    expect((await apply(row({ duplicate_of: 'D2' }))).rejected).toEqual([]);
  });

  test('the area of the station changes on the map: the same row is accepted', async () => {
    await apply(row());
    await pool.query(
      `UPDATE station SET area_id = (SELECT id FROM area WHERE slug = 'test-town')
       WHERE public_id = 'D1'`,
    );
    const { counts, rejected } = await apply(row());
    expect([rejected, counts.changed]).toEqual([[], 1]);
    expect((await station('D1'))!.area).toBe('test-city');
  });

  test('BR-17: a spelling that a maintainer mapped is the same network, before and after', async () => {
    await apply(row({ network: 'New Net' }));
    await inTransaction(pool, (client) => mapSpelling(client, by, 'New Net', 'n1'));
    // The old cell means the new network now, and the usual name of that network does as well.
    for (const network of ['New Net', 'NEW  NET', 'N1']) {
      expect([network, (await apply(row({ network }))).rejected]).toEqual([network, []]);
    }
    expect((await station('D1'))!.network).toBe('n1');
  });

  test('two equal connectors in another order, and the same file twice', async () => {
    const two = {
      ...{ connector_2_type: 'CCS2', connector_2_quantity: '1', connector_2_power_kw: '30' },
      ...{ connector_3_type: 'CCS2', connector_3_quantity: '2', connector_3_power_kw: '60' },
    };
    await apply(row(two));
    expect((await apply(row(two))).counts).toMatchObject({ unchanged: 1, rejected: 0 });
    const turned = row({
      ...{ connector_1_quantity: '1', connector_1_power_kw: '30' },
      ...{ connector_2_type: 'CCS2', connector_2_quantity: '2', connector_2_power_kw: '60' },
      ...{ connector_3_type: 'CCS2', connector_3_quantity: '2', connector_3_power_kw: '60' },
    });
    expect((await apply(turned)).counts).toMatchObject({ unchanged: 1, rejected: 0 });
  });

  test('a note that is left out, for a station that has none: unchanged and still reported', async () => {
    await apply(row({ finding_note: 'x'.repeat(121) }));
    for (const finding_note of ['x'.repeat(121), 'Call 98765 43210', 'a@b.example', '']) {
      const { counts, notesLeftOut } = await apply(row({ finding_note }));
      expect(counts).toMatchObject({ unchanged: 1, rejected: 0, changed: 0 });
      expect(notesLeftOut).toHaveLength(finding_note === '' ? 0 : 1);
    }
    // A note that may be shown is a new fact.
    const good = await refused(row({ finding_note: 'Gate 2' }));
    expect(good.rejected[0]!.reasons).toEqual([reasonFor('finding_note')]);
  });
});

describe('BR-18: the review date', () => {
  test.each([
    ['2026-12-20', 0],
    ['2026-12-21', 0],
    ['2026-12-22', 1],
    [today, 1],
  ])('held 2026-12-21, now %s: %i changed', async (reviewed_on, changed) => {
    await apply(row());
    const { counts } = await apply(
      row({ name: 'Other', reviewed_on }),
      row({ station_id: 'D2', latitude: '0.12' }),
    );
    expect(counts).toMatchObject({ changed, rejected: 1 - changed });
    expect((await station('D1'))!.name).toBe(changed ? 'Other' : row().name);
  });

  test('reviewed today and corrected today: refused, tomorrow accepted, a future date refused', async () => {
    await apply(row({ reviewed_on: today }));
    const second = row({ name: 'Second correction', reviewed_on: today });
    expect((await refused(second)).rejected[0]!.reasons).toEqual([reasonFor('name', today)]);
    const next = { ...second, reviewed_on: '2026-12-24' };
    expect((await refused(next)).rejected[0]!.reasons.join()).toContain('in the future');
    const bytes = csvFile([next]);
    const tomorrow = await checkImport(pool, { source: 'own', bytes, today: '2026-12-24' });
    expect(tomorrow.report.counts).toMatchObject({ changed: 1, rejected: 0 });
  });

  test('a new visit with a later review changes the date checked', async () => {
    await apply(row());
    const visit = { checked_on: today, reviewed_on: today, connector_1_power_kw: '120' };
    expect((await apply(row(visit))).counts).toMatchObject({ changed: 1, rejected: 0 });
    expect((await station('D1'))!.confirmedOn).toBe(today);
  });

  test('a new station needs nothing to compare, also with an old review', async () => {
    const old = { checked_on: '2026-01-05', reviewed_on: '2026-01-05' };
    expect((await apply(row(old))).counts).toMatchObject({ added: 1, rejected: 0 });
  });

  test('a hidden station follows the same rule, and stays hidden', async () => {
    await apply(row());
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE public_id = 'D1'",
    );
    expect((await refused(row({ name: 'Other' }))).counts).toMatchObject({ rejected: 1 });
    await apply(row({ name: 'Other', reviewed_on: today }));
    expect(await station('D1')).toMatchObject({ name: 'Other', hidden: true });
  });

  // Known gap in the approved rule, which goes to the owner. This records what happens today.
  test('the known gap: an unchanged row with an earlier review lowers the date we hold', async () => {
    await apply(row({ reviewed_on: today }));
    expect((await apply(row({ reviewed_on: '2026-12-20' }))).counts).toMatchObject({
      changed: 1,
      rejected: 0,
    });
    expect((await station('D1'))!.check!.reviewedOn).toBe('2026-12-20');
    // So a change with the review date that was refused before is now accepted.
    const change = await apply(row({ name: 'Not reviewed again', reviewed_on: '2026-12-21' }));
    expect(change.counts).toMatchObject({ changed: 1, rejected: 0 });
  });
});

describe('BR-18: the rest of the import', () => {
  test('V16 and V17, as a driver sees them', async () => {
    const held = (await station('T1'))!;
    const connectors = Object.fromEntries(
      held.connectors.flatMap(({ type, quantity, powerKw }, i) => [
        [`connector_${i + 1}_type`, type],
        [`connector_${i + 1}_quantity`, String(quantity ?? 1)],
        [`connector_${i + 1}_power_kw`, type === 'CCS2' ? '60' : String(powerKw ?? 'not known')],
      ]),
    ) as Row;
    const t1 = row({
      ...connectors,
      station_id: 'T1',
      name: held.name,
      address: held.address!,
      pin_code: held.pinCode!,
      latitude: String(held.lat),
      longitude: String(held.lon),
      network: 'N1',
      charging_points: String(held.chargingPoints),
      checked_on: held.confirmedOn!,
      reviewed_on: held.check!.reviewedOn,
      finding_note: held.findingNote ?? '',
    });
    const power = async () =>
      (await getStation(pool, today, 'T1')).connectors.find(({ code }) => code === 'CCS2')!.powerKw;
    expect(await power()).toBe(50);
    const report = await apply(t1, row());
    expect(report.rejected).toMatchObject([{ id: 'T1', earlierVersionStays: true }]);
    expect(report.rejected[0]!.reasons.join()).toMatch(/changed: .*connectors/);
    expect(report.added.map(({ id }) => id)).toEqual(['D1']);
    expect(await power()).toBe(50);
    expect((await getStation(pool, today, 'D1')).name).toBe(row().name);
    await apply({ ...t1, reviewed_on: today });
    expect(await power()).toBe(60);
  });

  test('every kind of row in one file: only the unreviewed ones are left out', async () => {
    const at = (n: number, changes: Row = {}) =>
      row({ station_id: `D${n}`, latitude: `0.1${n}`, ...changes });
    await apply(at(1), at(2), at(3), at(4), at(5));
    const report = await apply(
      at(1, { price: 'Rs 5', price_seen_on: '2026-12-20' }),
      at(2, { name: 'Two', reviewed_on: today }),
      at(3),
      at(4, { status: 'Removed' }),
      at(5, { status: 'Removed', reviewed_on: today }),
      at(6),
      at(7, { reviewer: '' }),
    );
    expect(report.rejected.map(({ id }) => id)).toEqual(['D1', 'D4', 'D7']);
    expect(report.counts).toMatchObject({ added: 1, changed: 1, removed: 1, unchanged: 1 });
    expect((await station('D4'))!.status).toBe('operational');
    expect((await station('D5'))!.status).toBe('removed');
    // A rejected row is in the file, so it is not a missing station (V14).
    expect(report.missing).not.toContain('D1');
  });

  test('BR-9 counts only the removals that would be applied', async () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      row({ station_id: `D${i + 1}`, latitude: `0.1${i + 1}` }),
    );
    await apply(...rows);
    // Five of thirteen would be refused, but none of them was reviewed again.
    const removed = rows.map((cells) => ({ ...cells, status: 'Removed' }));
    expect(await refused(...removed)).toMatchObject({
      counts: { removed: 0, rejected: 5 },
    });
    const reviewed = removed.map((cells) => ({ ...cells, reviewed_on: today }));
    expect((await checkRows(...reviewed)).report.refusals).toHaveLength(1);
  });

  test('a decision in a rejected row is not saved', async () => {
    await apply(row(), row({ station_id: 'D2', latitude: '0.12' }));
    const report = await apply(
      row({ name: 'Other', separate_from: 'D2' }),
      row({ station_id: 'D3', latitude: '0.13' }),
    );
    expect([report.counts.rejected, report.decisions]).toEqual([1, []]);
    expect((await pool.query('SELECT 1 FROM duplicate_decision')).rowCount).toBe(0);
  });

  test('a rejected change leaves no line in the history and makes no network', async () => {
    await apply(row());
    const count = async (table: string) => (await pool.query(`SELECT 1 FROM ${table}`)).rowCount;
    const networks = await count('network');
    await apply(row({ network: 'Brand New Net' }), row({ station_id: 'D2', latitude: '0.12' }));
    expect(await count('network')).toBe(networks);
    const { rows } = await pool.query("SELECT field FROM audit_log WHERE entity_id = 'D1'");
    expect(rows).toEqual([{ field: 'added' }]);
  });

  test('the same refused row again gives the same answer, and each report is stored', async () => {
    await apply(row());
    const file = [row({ name: 'Other' }), row({ station_id: 'D2', latitude: '0.12' })];
    expect((await apply(...file)).counts).toMatchObject({ added: 1, rejected: 1 });
    expect((await apply(...file)).counts).toMatchObject({ added: 0, unchanged: 1, rejected: 1 });
    const { rows } = await pool.query('SELECT report FROM import_run ORDER BY id DESC LIMIT 2');
    for (const { report } of rows) {
      expect(report.rejected).toEqual([
        { row: 2, id: 'D1', earlierVersionStays: true, reasons: [reasonFor('name')] },
      ]);
    }
    expect((await station('D1'))!.name).toBe(row().name);
  });

  test('another import raises the held review after the trial run: the plan is refused', async () => {
    await apply(row());
    const bytes = csvFile([row({ name: 'Other', reviewed_on: '2026-12-22' })]);
    const { planCode, report } = await checkImport(pool, { source: 'own', bytes, today });
    expect(report.counts).toMatchObject({ changed: 1, rejected: 0 });
    await apply(row({ reviewed_on: today }));
    const late = applyImport(pool, by, { source: 'own', bytes, planCode: planCode!, today });
    await expect(late).rejects.toThrow();
    expect(await station('D1')).toMatchObject({
      name: row().name,
      check: { reviewedOn: today },
    });
  });

  test('an outside source has no review, so its facts can change', async () => {
    const outside = { source: 'F1', licence: 'Test Licence' };
    for (const name of ['First', 'Second']) {
      const bytes = csvFile([row({ ...outside, name })]);
      const { planCode } = await checkImport(pool, { source: 'f1', bytes, today });
      const input = { source: 'f1', bytes, planCode: planCode!, today };
      expect((await applyImport(pool, by, input)).counts.rejected).toBe(0);
    }
    const held = (await heldStations(pool, 'f1')).find(({ id }) => id === 'D1');
    expect(held!.name).toBe('Second');
  });

  test('the command: V16 in the trial run and in the import', { timeout: 120_000 }, async () => {
    await apply(row());
    await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [userInfo().username]);
    const input = csvFile([
      row({ connector_1_power_kw: '50' }),
      row({ station_id: 'D2', latitude: '0.12' }),
    ]);
    const program = resolve(import.meta.dirname, '../src/evmarg.ts');
    const evmarg = (...args: string[]) =>
      spawnSync(process.execPath, [program, 'import', ...args, '--source', 'own'], {
        input,
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
      });
    const trial = evmarg('check');
    expect([trial.stderr, trial.status]).toEqual(['', 0]);
    const plan = /Plan code: (\S+)/.exec(trial.stdout)![1]!;
    const applied = evmarg('apply', '--reason', 'QA', '--plan', plan);
    expect([applied.stderr, applied.status]).toEqual(['', 0]);
    for (const { stdout } of [trial, applied]) {
      expect(stdout).toMatch(/Row 2, D1\r?\n\s+reviewed_on must be later than 2026-12-21/);
    }
    expect((await station('D1'))!.connectors).toMatchObject([{ powerKw: 60 }]);
    expect(await station('D2')).toBeDefined();
  });
});

describe('the findings of the T11 review', () => {
  test('m1: year 0000 and other early dates, in the trial run', async () => {
    const early = ['0000-01-01', '0026-12-20', '2019-12-31'];
    for (const price_seen_on of early) {
      const { report } = await checkRows(
        row({ price: 'Rs 1', price_seen_on }),
        row({ station_id: 'D2', latitude: '0.12' }),
      );
      expect(report.rejected.map(({ id }) => id)).toEqual(['D1']);
      expect(report.added.map(({ id }) => id)).toEqual(['D2']);
    }
  });

  test('m2: 5 MB of empty lines is refused, and 10,000 rows are still read', () => {
    const header = `${columns.join()}\r\n`;
    const started = performance.now();
    const lines = Buffer.from(header + '\r\n'.repeat(2_400_000));
    expect(() => readStationFile(lines)).toThrow('more than 10000 rows');
    console.log(`QA m2: ${Math.round(performance.now() - started)} ms`);
    // It took longer than 9 minutes before.
    expect(performance.now() - started).toBeLessThan(60_000);
    const rows = (count: number) => csvFile(Array.from({ length: count }, () => row()));
    expect(readStationFile(rows(10_000)).rows).toHaveLength(10_000);
    expect(() => readStationFile(rows(10_001))).toThrow('more than 10000 rows');
  }, 180_000);

  test('m3: 5,000 rows with one ID give a small report', async () => {
    const { report } = await checkRows(...Array.from({ length: 5_000 }, () => row()));
    expect(report.rejected).toHaveLength(5_000);
    expect(JSON.stringify(report).length).toBeLessThan(2_000_000);
  }, 120_000);

  test.each<Column>(['network', 'connector_1_type', 'operator', 'evidence_ref', 'licence'])(
    'm4: a staff code in %s is refused and not kept',
    async (column) => {
      const { report } = await checkRows(row({ [column]: 'test-c1' }));
      expect(report.rejected).toHaveLength(1);
      expect(JSON.stringify(report).toLowerCase()).not.toContain('test-c1');
    },
  );

  test.each([
    ['9876543210', true],
    ['987-654-3210', true],
    ['GJ9876543210', true],
    ['1234567', true],
    ['GJ0001', false],
    ['GJ-123456', false],
  ])('m5: station ID %s refused: %s', async (station_id, refused) => {
    const { report } = await checkRows(row({ station_id }));
    expect(report.counts).toMatchObject({ rejected: refused ? 1 : 0, added: refused ? 0 : 1 });
    expect(reportText(report).includes('phone number')).toBe(refused);
  });

  test('m7: a duplicate of a station that is not there is pointed out, others are not', async () => {
    const at = (n: number, changes: Row = {}) =>
      row({ station_id: `D${n}`, latitude: `0.1${n}`, ...changes });
    const { report, planCode } = await checkRows(
      at(1, { duplicate_of: 'D2' }),
      at(2, { reviewer: '' }),
      at(3, { duplicate_of: 'D4' }),
      { station_id: 'D4' },
      at(5, { duplicate_of: 'D6' }),
      at(6),
      at(7, { duplicate_of: 'T1' }),
    );
    const lost = report.leftOutAsDuplicate.filter(({ nothingLeft }) => nothingLeft);
    expect(lost.map(({ id }) => id)).toEqual(['D1', 'D3']);
    const lines = reportText(report, planCode).split('\n');
    const about = (id: string) => lines.find((line) => line.includes(`${id}, a duplicate of`));
    expect(about('D1')).toContain('PLEASE LOOK');
    expect(about('D5')).not.toContain('PLEASE LOOK');
    expect(about('D7')).not.toContain('PLEASE LOOK');
  });

  test('m7 with the new rule: the other one stays when its row is rejected', async () => {
    await apply(row());
    const { report } = await checkRows(
      row({ name: 'Other' }),
      row({ station_id: 'D2', latitude: '0.12', duplicate_of: 'D1' }),
    );
    expect(report.rejected.map(({ id }) => id)).toEqual(['D1']);
    expect(report.leftOutAsDuplicate).toEqual([{ id: 'D2', of: 'D1' }]);
  });

  test('m8: refused for the true reason while another change really holds the lock', async () => {
    await pool.query("UPDATE staff SET os_user = 'qa-visitor' WHERE code = 'TEST-C1'");
    let release = () => {};
    const waits = new Promise<void>((resolve) => (release = resolve));
    let started = () => {};
    const running = new Promise<void>((resolve) => (started = resolve));
    const other = inTransaction(pool, async () => {
      started();
      await waits;
    });
    await running;
    const changes = { entity: 'import', entityId: 'own', reason: 'QA' } as const;
    try {
      await expect(
        requireMaintainer(pool, { command: 'import apply', changes }, 'qa-visitor'),
      ).rejects.toMatchObject({ code: 3, message: expect.stringContaining('not a maintainer') });
    } finally {
      release();
      await other;
    }
  }, 60_000);
});
