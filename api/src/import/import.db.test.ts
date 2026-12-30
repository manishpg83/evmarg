import { spawn, spawnSync } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { mapSpelling, saveArea } from '../db/changes.ts';
import { getStation } from '../db/lists.ts';
import { createPool, inTransaction } from '../db/pool.ts';
import * as records from '../db/records.ts';
import { resetReference } from '../db/reference.ts';
import { dateInIndia } from '../domain/dates.ts';
import { testDatabaseUrl } from '../env.ts';
import {
  asCommandError,
  checkReason,
  requireMaintainer,
  signedInAccount,
  withDatabase,
} from './maintainer.ts';
import { columns, type Column } from './columns.ts';
import { reportText } from './report.ts';
import { applyImport, checkImport, ImportRefused } from './run.ts';
import { csvFile, row, today, type Row } from './testing.ts';
import { BadFile, BadInput } from './text.ts';

const pool = createPool(testDatabaseUrl());
const by = { staffId: 1, reason: 'Test' };

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

const own = async (id: string) =>
  (await records.heldStations(pool, 'own')).find((station) => station.id === id);

/**
 * A reference station as a row of the sheet, so that importing it changes nothing. With changes it was
 * reviewed again today, because a changed fact needs that (BR-18).
 */
async function sheetRow(id: string, changes: Row = {}): Promise<Row> {
  const held = (await own(id))!;
  const connectors = held.connectors.map(({ type, quantity, powerKw }, index) => ({
    [`connector_${index + 1}_type`]: type,
    [`connector_${index + 1}_quantity`]: String(quantity),
    [`connector_${index + 1}_power_kw`]: String(powerKw ?? 'not known'),
  }));
  return row({
    station_id: id,
    area: held.area,
    name: held.name,
    address: held.address!,
    latitude: String(held.lat),
    longitude: String(held.lon),
    road: held.roadName ?? '',
    direction: held.direction ?? '',
    towards: held.towards ?? '',
    network: held.networkAsSupplied!,
    ...(Object.assign({}, ...connectors) as Row),
    charging_points: String(held.chargingPoints ?? 1),
    status: held.status,
    checked_on: held.confirmedOn!,
    reviewed_on: Object.keys(changes).length > 0 ? today : held.check!.reviewedOn,
    finding_note: held.findingNote ?? '',
    ...changes,
  });
}

const check = (rows: Row[], source = 'own') =>
  checkImport(pool, { source, bytes: csvFile(rows), today });

async function apply(rows: Row[], source = 'own') {
  const { planCode } = await check(rows, source);
  return applyImport(pool, by, { source, bytes: csvFile(rows), planCode: planCode!, today });
}

const tables = [
  'station',
  'station_record',
  'connector',
  'station_check',
  'network',
  'network_alias',
  'duplicate_decision',
  'import_run',
  'audit_log',
  'staff',
  'source',
  'area',
];
/** Every row of every table an import could touch, with the counters of the IDs. */
async function everything(): Promise<string> {
  const parts: unknown[] = [];
  for (const table of tables) {
    parts.push((await pool.query(`SELECT t.*, t.xmin FROM ${table} t ORDER BY t::text`)).rows);
  }
  parts.push((await pool.query('SELECT sequencename, last_value FROM pg_sequences')).rows);
  return JSON.stringify(parts);
}
const lastRun = async () =>
  (await pool.query('SELECT * FROM import_run ORDER BY id DESC LIMIT 1')).rows[0]!;
const audit = async (entity: string, id: string) =>
  (
    await pool.query(
      `SELECT staff_id AS "staffId", reason, field, old_value AS "oldValue", new_value AS "newValue"
       FROM audit_log WHERE entity = $1 AND entity_id = $2 AND reason = 'Test' ORDER BY id`,
      [entity, id],
    )
  ).rows;

describe('trial run (AC-71)', () => {
  test('lists every change and saves nothing at all', async () => {
    const rows = [
      row({ network: 'New Net', connector_1_type: 'Round plug' }),
      await sheetRow('T1', { name: 'New name' }),
      await sheetRow('T2', { status: 'Removed' }),
      row({ station_id: 'D2', reviewer: '' }),
    ];
    const before = await everything();
    const { report, planCode } = await check(rows);
    expect(await everything()).toBe(before);
    expect(planCode).toMatch(/^[0-9a-f]{16}$/);
    expect(report.counts).toMatchObject({ added: 1, changed: 1, removed: 1, rejected: 1 });
    const text = reportText(report, planCode);
    expect(text).toContain('TRIAL RUN. Nothing was changed.');
    expect(text).toContain('name: "Test station T1" -> "New name"');
    expect(text).toContain('status: "operational" -> "removed"');
    expect(text).toContain('"New Net" in D1');
    expect(text).toContain('"Round plug" in D1');
    expect(text).toContain('Row 5, D2\n      reviewer is missing');
    expect(text.trimEnd().endsWith(`Plan code: ${planCode}`)).toBe(true);
  });

  test('the plan code is the same for the same file, and another one for another file', async () => {
    const first = await check([row()]);
    expect((await check([row()])).planCode).toBe(first.planCode);
    expect((await check([row({ name: 'Other' })])).planCode).not.toBe(first.planCode);
  });
});

describe('applying', () => {
  test('a day that does not exist rejects its own row only (AC-32)', async () => {
    const report = await apply([
      row({ checked_on: '0000-12-20' }),
      row({ station_id: 'D2', latitude: '0.12' }),
    ]);
    expect(report.rejected.map(({ id }) => id)).toEqual(['D1']);
    expect(await own('D2')).toBeDefined();
  });

  test('a date before 2020-01-01 rejects its own row only, in the trial run too (AC-32)', async () => {
    const rows = [
      row({ checked_on: '2019-12-31' }),
      row({ station_id: 'D2', latitude: '0.12', price: 'Rs 1', price_seen_on: '2019-12-31' }),
      row({
        station_id: 'D3',
        latitude: '0.14',
        checked_on: '2020-01-01',
        reviewed_on: '2020-01-01',
        price: 'Rs 1',
        price_seen_on: '2020-01-01',
      }),
    ];
    const rejected = [
      { id: 'D1', reasons: [expect.stringContaining('checked_on is before 2020-01-01')] },
      { id: 'D2', reasons: [expect.stringContaining('price_seen_on is before 2020-01-01')] },
    ];
    const trial = (await check(rows)).report;
    expect(trial).toMatchObject({ rejected, counts: { added: 1, rejected: 2 } });
    expect(await apply(rows)).toMatchObject({ rejected, counts: { added: 1, rejected: 2 } });
    expect(await own('D1')).toBeUndefined();
    expect(await own('D2')).toBeUndefined();
    expect(await own('D3')).toMatchObject({ confirmedOn: '2020-01-01', priceSeenOn: '2020-01-01' });
  });

  test('a row without power keeps the earlier version (AC-81)', async () => {
    const before = await own('T1');
    const report = await apply([await sheetRow('T1', { connector_1_power_kw: '' }), row()]);
    expect(report.rejected).toEqual([
      {
        row: 2,
        id: 'T1',
        reasons: [expect.stringContaining('connector_1_power_kw is missing')],
        earlierVersionStays: true,
      },
    ]);
    expect(await own('T1')).toEqual(before);
  });

  test('adds, changes and removes, and the driver sees it', async () => {
    const report = await apply([
      row({ finding_note: 'Gate 2' }),
      await sheetRow('T1', { status: 'Removed' }),
    ]);
    expect(report.counts).toMatchObject({ added: 1, removed: 1 });
    expect(await getStation(pool, today, 'D1')).toMatchObject({ findingNote: 'Gate 2' });
    await expect(getStation(pool, today, 'T1')).rejects.toThrow('station_not_listed');
  });

  test('the same file twice adds and changes nothing (AC-30)', async () => {
    const rows = [row({ network: 'New Net' }), await sheetRow('T1', { name: 'New name' })];
    await apply(rows);
    const stations = await records.heldStations(pool, 'own');
    const again = await apply(rows);
    expect(again.counts).toMatchObject({ added: 0, changed: 0, removed: 0, unchanged: 2 });
    expect(await records.heldStations(pool, 'own')).toEqual(stations);
  });

  test('the report is stored with source, times and numbers (AC-31)', async () => {
    const report = await apply([row(), row({ station_id: 'D2', price: 'Rs 1' })]);
    const run = await lastRun();
    expect(run).toMatchObject({ outcome: 'applied', report });
    expect(run.report).toMatchObject({
      source: 'own',
      counts: { added: 1, changed: 0, removed: 0, rejected: 1, possibleDuplicates: 0 },
    });
    expect(run.finished_at.toISOString()).toBe(report.finishedAt);
    expect(run.started_at <= run.finished_at).toBe(true);
    expect(await audit('import', 'own')).toEqual([
      { ...by, field: 'applied', oldValue: null, newValue: `import run ${run.id}` },
    ]);
  });

  test('a rejected row keeps the earlier version, and the others are imported (AC-32)', async () => {
    const before = await own('T1');
    const report = await apply([
      await sheetRow('T1', { name: 'New name', latitude: '0.6' }),
      row({ station_id: '???' }),
      row(),
    ]);
    expect(report.rejected).toEqual([
      {
        row: 2,
        id: 'T1',
        reasons: ['latitude and longitude are in no area that we hold'],
        earlierVersionStays: true,
      },
      { row: 3, id: null, reasons: [expect.any(String)], earlierVersionStays: false },
    ]);
    expect(await own('T1')).toEqual(before);
    expect(await own('D1')).toBeDefined();
  });

  test('who, when, old value, new value and reason are kept (AC-35)', async () => {
    await apply([await sheetRow('T1', { name: 'New name' }), row()]);
    expect(await audit('station', 'T1')).toContainEqual({
      ...by,
      field: 'name',
      oldValue: 'Test station T1',
      newValue: 'New name',
    });
    expect(await audit('station', 'D1')).toMatchObject([{ staffId: 1, field: 'added' }]);
  });

  test('a station missing from the file stays and is listed (AC-86, V14)', async () => {
    const report = await apply([row(), { station_id: 'T2' }, { station_id: 'D9' }]);
    expect(report.missing).toEqual(['T1', 'T10', 'T2', 'T3', 'T5', 'T6', 'T7', 'T8', 'T9']);
    expect(report.notFilledIn).toEqual(['T2', 'D9']);
    expect((await getStation(pool, today, 'T1')).id).toBe('T1');
    expect((await own('T2'))!.status).toBe('operational');
  });

  test('a note that breaks the rules is left out, the station is published (AC-116)', async () => {
    const report = await apply([
      row({ finding_note: 'Call the guard on 00000 00000' }),
      await sheetRow('T1', { finding_note: 'x'.repeat(121) }),
    ]);
    expect(report.notesLeftOut.map(({ id }) => id)).toEqual(['D1', 'T1']);
    expect((await getStation(pool, today, 'D1')).findingNote).toBeNull();
    expect((await own('T1'))!.findingNote).toBeNull();
    expect(JSON.stringify((await lastRun()).report)).not.toContain('00000 0');
  });

  test('a private station is stored and not shown (V6)', async () => {
    const report = await apply([row({ access: 'Private' })]);
    expect(report.remarks).toEqual([{ id: 'D1', remark: 'is private, so drivers do not see it' }]);
    await expect(getStation(pool, today, 'D1')).rejects.toThrow('station_not_listed');
  });

  test('a hidden station stays hidden (AC-87)', async () => {
    await pool.query(
      "UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE public_id = 'T1'",
    );
    const report = await apply([await sheetRow('T1', { name: 'New name' })]);
    expect(report.remarks[0]!.remark).toContain('stays hidden');
    expect(await own('T1')).toMatchObject({ name: 'New name', hidden: true });
  });

  test('one new spelling makes one network, and a mapped one is used (BR-17)', async () => {
    const rows = [
      row({ network: 'New Net' }),
      row({ station_id: 'D2', latitude: '0.12', network: 'NEW  NET' }),
    ];
    const report = await apply(rows);
    expect(report.newNetworks).toEqual([{ spelling: 'New Net', ids: ['D1', 'D2'] }]);
    expect([(await own('D1'))!.network, (await own('D2'))!.network]).toEqual([
      'new-net',
      'new-net',
    ]);
    await inTransaction(pool, (client) => mapSpelling(client, by, 'New Net', 'n1'));
    expect((await apply(rows)).counts.unchanged).toBe(2);
    expect((await own('D1'))!.network).toBe('n1');
  });

  test('one ID or one pair in thousands of rows gives a short report', async () => {
    const { report } = await check(Array.from({ length: 5_000 }, () => row()));
    expect(report.rejected).toHaveLength(5_000);
    expect(report.rejected[0]!.reasons).toEqual([
      'station_id is used in several rows: 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 and 4990 more',
    ]);
    const pair = Array.from({ length: 2_000 }, (_, i) =>
      i % 2 ? row({ separate_from: 'D2' }) : row({ station_id: 'D2', duplicate_of: 'D1' }),
    );
    const both = (await check(pair)).report;
    expect(both.rejected).toHaveLength(2_000);
    expect(both.rejected.every(({ reasons }) => reasons.length === 2)).toBe(true);

    // One ID in many rows, marked both ways with many others.
    const ids = Array.from({ length: 1_000 }, (_, i) => `P${i}`);
    const many = (
      await check([
        row({ separate_from: ids.join() }),
        ...ids.map(() => row()),
        ...ids.map((id) => row({ station_id: id, duplicate_of: 'D1' })),
      ])
    ).report;
    expect(many.rejected).toHaveLength(2_001);
    expect(many.rejected.every(({ reasons }) => reasons.length <= 2)).toBe(true);
    expect(many.rejected.at(-1)!.reasons).toEqual([
      'D1 and P999 are marked both as duplicates and as separate',
    ]);
  });

  // It took 37 s when each row walked the whole chain.
  test('a chain of 10,000 duplicates is quick, and only a circle is rejected', async () => {
    const chain = Array.from({ length: 10_000 }, (_, i) =>
      row({ station_id: `P${i}`, duplicate_of: `P${i + 1}` }),
    );
    // The last three go round, and the others lead to them.
    chain[9_999]!.duplicate_of = 'P9997';
    const started = performance.now();
    const { report } = await check(chain);
    expect(performance.now() - started).toBeLessThan(20_000);
    expect(report.rejected.map(({ id }) => id)).toEqual(['P9997', 'P9998', 'P9999']);
    expect(report.leftOutAsDuplicate).toHaveLength(9_997);
  });

  test('a row without a usable ID does not reject the row that it names', async () => {
    const { report } = await check([
      row({ station_id: '???', separate_from: 'D2' }),
      row({ station_id: 'D2' }),
    ]);
    expect(report.rejected.map(({ row: n }) => n)).toEqual([2]);
    expect(report.added.map(({ id }) => id)).toEqual(['D2']);
  });

  test('two rows with one ID, or an ID of another source, are rejected', async () => {
    const { report, planCode } = await check([
      row(),
      row({ name: 'Again' }),
      row({ station_id: 'T4' }),
    ]);
    expect(report.rejected.map(({ row: n }) => n)).toEqual([2, 3, 4]);
    expect(report.rejected[0]!.reasons).toEqual(['station_id is used in several rows: 2, 3']);
    expect(report.rejected[2]!.reasons).toEqual(['station_id is already used by another source']);
    expect(report.refusals).toEqual(['No row of the file can be used.']);
    expect(planCode).toBeNull();
  });

  test('an outside source stays a lead and keeps no person', async () => {
    const outside = { source: 'F1', licence: 'Test Licence', finding_note: 'Call me' };
    await apply([row(outside)], 'f1');
    const [d1] = await records.heldStations(pool, 'f1', 'D1');
    expect(d1).toMatchObject({ check: null, findingNote: null });
  });

  test('the example file is accepted on the reference data', async () => {
    const path = resolve(import.meta.dirname, '../../../data/templates/stations-example.csv');
    const { report } = await checkImport(pool, { source: 'own', bytes: readFileSync(path), today });
    expect(report.rejected).toEqual([]);
    expect(report.added.map(({ id }) => id)).toEqual(['TEST-0001', 'TEST-0002', 'TEST-0003']);
    expect(report.notFilledIn).toEqual(['TEST-0004']);
  });
});

describe('changed facts need a later review (BR-18, AC-32)', () => {
  const full = row({
    road: 'NH-T',
    direction: 'towards',
    towards: 'Test City',
    operator: 'Operator 1',
    connector_2_type: 'Round plug',
    connector_2_quantity: '1',
    connector_2_power_kw: '7',
    opening_hours: '6 am to 11 pm',
    price: 'Rs 18',
    price_seen_on: '2026-12-19',
    printed_number: 'A1',
    vehicles_served: 'Cars',
    how_checked: 'By the operator',
    source: 'Operator permission',
    permission_ref: 'P1',
    finding_note: 'Gate 2',
  });
  const second = { quantity: 'connector_2_quantity', power: 'connector_2_power_kw' } as const;
  const later = { reviewed_on: '2026-12-22' };

  // What the reason names, and the change.
  const compared: [string, Row][] = [
    ['name', { name: 'New name' }],
    ['address', { address: 'Plot 9, Test Road' }],
    ['pin_code', { pin_code: '000001' }],
    ['latitude', { latitude: '0.1001' }],
    ['longitude', { longitude: '0.0001' }],
    ['road', { road: 'NH-U' }],
    ['direction, towards', { direction: 'both', towards: '' }],
    ['towards', { towards: 'Test Town' }],
    ['network', { network: 'N2' }],
    ['network', { network: 'New Net' }],
    ['network', { network: 'Network not known' }],
    ['operator', { operator: 'Operator 2' }],
    ['operator', { operator: '' }],
    ['connectors', { connector_1_type: 'Type 2' }],
    ['connectors', { connector_1_quantity: '3' }],
    ['connectors', { connector_1_power_kw: '50' }],
    ['connectors', { connector_1_power_kw: 'not known' }],
    ['connectors', { connector_2_type: 'Square plug' }],
    ['connectors', { connector_2_type: '', [second.quantity]: '', [second.power]: '' }],
    ['charging_points', { charging_points: '3' }],
    ['status', { status: 'Out of service' }],
    ['status', { status: 'Removed' }],
    ['access', { access: 'Customers only' }],
    ['opening_hours', { opening_hours: '24 hours' }],
    ['price', { price: 'Rs 20' }],
    ['price_seen_on', { price_seen_on: '2026-12-20' }],
    ['printed_number', { printed_number: 'A2' }],
    ['vehicles_served', { vehicles_served: 'Two- and three-wheelers only' }],
    ['how_checked', { how_checked: 'In person', source: 'Own check' }],
    ['checked_on', { checked_on: '2026-12-21' }],
    ['licence', { licence: 'Permission P1' }],
    ['permission_ref', { permission_ref: 'P2' }],
    ['evidence_ref', { evidence_ref: 'other-evidence' }],
    ['finding_note', { finding_note: 'Gate 3' }],
    ['finding_note', { finding_note: '' }],
    // The import leaves this one out, so the station would lose its note.
    ['finding_note', { finding_note: 'Call 98765 43210' }],
    ['name, status', { name: 'New name', status: 'Unknown' }],
  ];
  const free: Row[] = [
    { state: 'test-state' },
    { area: 'test-city' },
    { accuracy_m: '12' },
    { network: ' n1 ' },
    { collector: 'TEST-M1' },
    { reviewer: 'TEST-M1' },
    { reviewed_on: '2026-12-20' },
    later,
    { duplicate_of: 'T1' },
    { separate_from: 'T1' },
    // Another order of the connectors.
    {
      connector_1_type: 'Round plug',
      connector_1_quantity: '1',
      connector_1_power_kw: '7',
      connector_2_type: 'CCS2',
      connector_2_quantity: '2',
      connector_2_power_kw: '60',
    },
  ];

  test('every column is tried below', () => {
    const tried = new Set(
      [...compared.map(([, changes]) => changes), ...free].flatMap(Object.keys),
    );
    const others = (column: Column) => column === 'station_id' || /^connector_[3-6]/.test(column);
    expect(columns.filter((column) => !tried.has(column) && !others(column))).toEqual([]);
  });

  test('each changed fact is rejected, and accepted with a later review', async () => {
    await apply([full]);
    for (const [names, changes] of compared) {
      const { report } = await check([{ ...full, ...changes }]);
      expect([names, report.rejected]).toEqual([
        names,
        [
          {
            row: 2,
            id: 'D1',
            reasons: [
              'reviewed_on must be later than 2026-12-21, the review that we hold, because ' +
                `this changed: ${names}`,
            ],
            earlierVersionStays: true,
          },
        ],
      ]);
      const { counts } = (await check([{ ...full, ...changes, ...later }])).report;
      expect([changes, counts.rejected, counts.changed + counts.removed]).toEqual([changes, 0, 1]);
    }
  });

  test('what is no station fact can change without a new review', async () => {
    await apply([full]);
    for (const changes of free) {
      const { report } = await check([{ ...full, ...changes }]);
      expect([changes, report.rejected]).toEqual([changes, []]);
    }
    // The boundaries decide the area, not the reviewer.
    await pool.query(
      `UPDATE station SET area_id = (SELECT id FROM area WHERE slug = 'test-town')
       WHERE public_id = 'D1'`,
    );
    const { report } = await check([full]);
    expect(report.rejected).toEqual([]);
    expect(report.changed.map(({ changes }) => changes.map(({ field }) => field))).toEqual([
      ['area'],
    ]);
  });

  test('a note that is left out is no change for a station without a note', async () => {
    await apply([row()]);
    const { report } = await check([row({ finding_note: 'Call 98765 43210' })]);
    expect(report).toMatchObject({ rejected: [], counts: { unchanged: 1 } });
  });

  test('V16 and V17: the other row is imported, and a later review publishes it', async () => {
    const power = { connector_1_power_kw: '60' };
    const held = (await own('T1'))!;
    const reviewed = held.check!.reviewedOn;
    const t1 = await sheetRow('T1', { ...power, reviewed_on: reviewed });
    const rejected = [
      { id: 'T1', reasons: [expect.stringContaining('connectors')], earlierVersionStays: true },
    ];
    const expected = { rejected, counts: { added: 1, changed: 0, rejected: 1 } };
    expect((await check([t1, row()])).report).toMatchObject(expected);
    expect(await apply([t1, row()])).toMatchObject(expected);
    expect(await own('T1')).toEqual(held);
    expect(await own('D1')).toBeDefined();

    const report = await apply([await sheetRow('T1', power)]);
    expect(report.counts).toMatchObject({ changed: 1, rejected: 0 });
    const ccs2 = (await getStation(pool, today, 'T1')).connectors.find((c) => c.code === 'CCS2');
    expect(ccs2!.powerKw).toBe(60);
  });

  test('an outside source has no review, so its facts can change', async () => {
    const outside = { source: 'F1', licence: 'Test Licence' };
    await apply([row(outside)], 'f1');
    const report = await apply([row({ ...outside, name: 'New name' })], 'f1');
    expect(report.counts).toMatchObject({ changed: 1, rejected: 0 });
  });
});

describe('possible duplicates (AC-78)', () => {
  // T1 is at 0.0100 with network N1. This is about 33 m away.
  const near = row({ latitude: '0.0103' });

  test('a new one waits, and the published one stays', async () => {
    const report = await apply([near, await sheetRow('T1', { name: 'New name' })]);
    expect(report.possibleDuplicates).toEqual([
      { ids: ['D1', 'T1'], metres: 33, sameNetwork: true },
    ]);
    expect(report.counts).toMatchObject({ added: 0, changed: 1, possibleDuplicates: 2 });
    expect(report.heldBack).toEqual(['D1']);
    expect(await own('D1')).toBeUndefined();
    expect((await getStation(pool, today, 'T1')).name).toBe('New name');
  });

  test('two new ones both wait', async () => {
    const { report } = await check([row(), row({ station_id: 'D2' })]);
    expect(report.heldBack).toEqual(['D1', 'D2']);
  });

  test('marked as separate, it is added and never flagged again', async () => {
    const rows = [{ ...near, separate_from: 't1' }];
    expect((await apply(rows)).counts).toMatchObject({ added: 1, possibleDuplicates: 0 });
    expect(await audit('station', 'D1')).toContainEqual({
      ...by,
      field: 'duplicate decision with T1',
      oldValue: null,
      newValue: 'separate',
    });
    const lines = (await audit('station', 'D1')).length;
    expect((await apply(rows)).counts).toMatchObject({ unchanged: 1, possibleDuplicates: 0 });
    expect((await apply([near])).possibleDuplicates).toEqual([]);
    expect(await audit('station', 'D1')).toHaveLength(lines);
  });

  test('the trial run lists every decision that will be saved, and no other (AC-71)', async () => {
    const rows = [row(), row({ station_id: 'D2', latitude: '0.12' })];
    await apply(rows);
    const stored = async () =>
      (await pool.query('SELECT decision FROM duplicate_decision')).rows.map((r) => r.decision);

    const separate = [{ ...rows[0], separate_from: 'D2' }, rows[1]!];
    const trial = await check(separate);
    const saved = [{ ids: ['D1', 'D2'], decision: 'separate', before: null }];
    expect(trial.report).toMatchObject({ decisions: saved, counts: { changed: 0, unchanged: 2 } });
    expect(reportText(trial.report)).toContain('D1 and D2: separate stations');
    expect(await stored()).toEqual([]);
    expect((await apply(separate)).decisions).toEqual(saved);
    expect((await lastRun()).report.decisions).toEqual(saved);
    expect(await stored()).toEqual(['separate']);
    expect((await check(separate)).report.decisions).toEqual([]);

    const { report } = await check([rows[0]!, { ...rows[1], duplicate_of: 'D1' }]);
    expect(report.decisions).toEqual([
      { ids: ['D2', 'D1'], decision: 'duplicate', before: 'separate' },
    ]);
    expect(reportText(report)).toContain('D2 is a duplicate of D1 (until now: separate stations)');

    // D3 is left out, so there are no two stations to keep a decision about.
    const left = await check([row({ station_id: 'D3', latitude: '0.13', duplicate_of: 'D1' })]);
    expect(left.report).toMatchObject({ decisions: [], leftOutAsDuplicate: [{ id: 'D3' }] });
  });

  test('marked as a duplicate, a new one is left out and a published one stays', async () => {
    const left = await apply([{ ...near, duplicate_of: 'T1' }]);
    expect(left.leftOutAsDuplicate).toEqual([{ id: 'D1', of: 'T1' }]);
    expect(await own('D1')).toBeUndefined();

    const report = await apply([near, await sheetRow('T1', { duplicate_of: 'D1' })]);
    expect(report.counts).toMatchObject({ added: 1, possibleDuplicates: 0 });
    expect(report.remarks[0]!.remark).toContain('until its status is Removed');
    expect((await own('T1'))!.status).toBe('operational');
  });

  test('a duplicate of a station that is not there either is pointed out', async () => {
    const at = (n: number) => ({ station_id: `D${n}`, latitude: `0.1${n}` });
    const { report } = await check([
      row({ ...at(1), duplicate_of: 'D2' }),
      row({ ...at(2), reviewer: '' }),
      row({ ...at(3), duplicate_of: 'D1' }),
      row({ ...at(4), duplicate_of: 'D5' }),
      row(at(5)),
      row({ ...at(6), duplicate_of: 'T1' }),
      // T6 is removed. D8 and D9 wait for a decision.
      row({ ...at(7), duplicate_of: 'T6' }),
      row(at(8)),
      row({ ...at(8), station_id: 'D9' }),
      row({ ...at(6), station_id: 'D10', duplicate_of: 'D8' }),
    ]);
    expect(report.leftOutAsDuplicate).toEqual([
      { id: 'D1', of: 'D2', nothingLeft: true },
      { id: 'D3', of: 'D1', nothingLeft: true },
      { id: 'D4', of: 'D5' },
      { id: 'D6', of: 'T1' },
      { id: 'D7', of: 'T6', nothingLeft: true },
      { id: 'D10', of: 'D8', nothingLeft: true },
    ]);
    const text = reportText(report);
    expect(text).toContain('D1, a duplicate of D2. PLEASE LOOK');
    expect(text).toContain('D4, a duplicate of D5\n');
  });

  test('an unknown network is flagged and not held back, another network is not flagged', async () => {
    const unknown = await check([{ ...near, network: 'Network not known' }]);
    expect(unknown.report).toMatchObject({
      heldBack: [],
      counts: { added: 1, possibleDuplicates: 2 },
    });
    const other = await check([{ ...near, network: 'N2' }]);
    expect(other.report.possibleDuplicates).toEqual([]);
  });

  test('marks that make no sense are rejected', async () => {
    const { report } = await check([
      row({ duplicate_of: 'D2' }),
      row({ station_id: 'D2', duplicate_of: 'D1' }),
      row({ station_id: 'D3', latitude: '0.12', separate_from: 'D77' }),
      row({ station_id: 'D4', latitude: '0.13', separate_from: 'D5' }),
      row({ station_id: 'D5', latitude: '0.13', duplicate_of: 'D4' }),
    ]);
    const reasons = report.rejected.map(({ id, reasons: [first] }) => `${id} ${first}`);
    expect(reasons[0]).toContain('D1 duplicate_of goes round in a circle');
    expect(reasons[1]).toContain('D2 duplicate_of goes round in a circle');
    expect(reasons[2]).toContain('D3 separate_from names a station that is not in the file');
    expect(reasons[3]).toContain('D4 D4 and D5 are marked both');
    expect(reasons[4]).toContain('D5 D4 and D5 are marked both');
  });
});

describe('refused imports', () => {
  test('more than 20% removed: nothing is applied, and it is on record (BR-9)', async () => {
    // Eight stations are held that are not removed yet. Two of them are 25%.
    const rows = [
      row(),
      await sheetRow('T1', { status: 'Removed' }),
      await sheetRow('T2', { status: 'Removed' }),
    ];
    const trial = await check(rows);
    expect(trial.planCode).toBeNull();
    expect(trial.report.refusals[0]).toContain('2 of the 8 stations');

    const before = await records.heldStations(pool, 'own');
    const attempt = applyImport(pool, by, {
      source: 'own',
      bytes: csvFile(rows),
      planCode: 'x',
      today,
    });
    await expect(attempt).rejects.toBeInstanceOf(ImportRefused);
    expect(await records.heldStations(pool, 'own')).toEqual(before);
    const run = await lastRun();
    expect(run).toMatchObject({ outcome: 'refused', report: { counts: { removed: 2 } } });
    expect(await audit('import', 'own')).toEqual([
      { ...by, field: 'refused', oldValue: null, newValue: `import run ${run.id}` },
    ]);
  });

  test('exactly 20% is allowed', async () => {
    await apply([row(), row({ station_id: 'D2', latitude: '0.12' })]);
    const rows = [
      await sheetRow('T1', { status: 'Removed' }),
      await sheetRow('T2', { status: 'Removed' }),
    ];
    expect((await check(rows)).report).toMatchObject({ refusals: [], counts: { removed: 2 } });
  });

  test.each<[string, () => Promise<unknown>]>([
    [
      'a station',
      async () => {
        const t2 = (await own('T2'))!;
        const next = { ...t2, name: 'Changed meanwhile' };
        await inTransaction(pool, (c) => records.saveStation(c, by, 'own', next, t2, today));
      },
    ],
    ['the staff list', () => pool.query("INSERT INTO staff (code, name) VALUES ('X', 'Test X')")],
    [
      'an area',
      () =>
        inTransaction(pool, (client) =>
          saveArea(client, by, {
            slug: 'test-new',
            name: 'Test New',
            state: 'test-state',
            type: 'city',
            boundary: {
              type: 'Polygon',
              coordinates: [
                [
                  [0.2, 0],
                  [0.3, 0],
                  [0.3, 0.1],
                  [0.2, 0],
                ],
              ],
            },
            roadLine: null,
            reference: { name: 'Centre', lat: 0, lon: 0.25 },
          }),
        ),
    ],
  ])('the plan code does not fit after a change of %s', async (_, change) => {
    const { planCode } = await check([row()]);
    await change();
    const input = { source: 'own', bytes: csvFile([row()]), planCode: planCode!, today };
    await expect(applyImport(pool, by, input)).rejects.toThrow('The plan code does not fit');
    expect(await own('D1')).toBeUndefined();
    expect((await lastRun()).outcome).toBe('refused');
  });

  test('the plan code does not fit another file', async () => {
    const { planCode } = await check([row()]);
    const input = { source: 'own', bytes: csvFile([row({ name: 'Other' })]), today };
    await expect(applyImport(pool, by, { ...input, planCode: planCode! })).rejects.toThrow(
      'The plan code does not fit',
    );
  });

  test('a damaged file changes no station, and its words are not kept (FC-8)', async () => {
    const before = await records.heldStations(pool, 'own');
    const input = { source: 'own', bytes: csvFile([row()], ['name', 'TEST-C1']), planCode: 'x' };
    await expect(applyImport(pool, by, input)).rejects.toBeInstanceOf(BadFile);
    expect(await records.heldStations(pool, 'own')).toEqual(before);
    const run = await lastRun();
    expect(run.outcome).toBe('failed');
    expect(JSON.stringify(run.report)).not.toContain('TEST-C1');
  });

  test('a failure half way undoes everything, and no staff code is kept', async () => {
    const rows = [row({ network: 'New Net' }), row({ station_id: 'D2', latitude: '0.12' })];
    const { planCode } = await check(rows);
    await pool.query(`
      CREATE FUNCTION test_failure() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'There is no person with code "TEST-C1".'; END $$;
      CREATE TRIGGER test_failure BEFORE INSERT ON station_record FOR EACH ROW
        WHEN (NEW.source_ref = 'D2') EXECUTE FUNCTION test_failure()`);
    try {
      const input = { source: 'own', bytes: csvFile(rows), planCode: planCode!, today };
      await expect(applyImport(pool, by, input)).rejects.toThrow('no person');
    } finally {
      await pool.query('DROP FUNCTION test_failure() CASCADE');
    }
    expect(await own('D1')).toBeUndefined();
    expect((await pool.query("SELECT 1 FROM network WHERE slug = 'new-net'")).rowCount).toBe(0);
    const run = await lastRun();
    expect(run.outcome).toBe('failed');
    const log = await pool.query("SELECT new_value FROM audit_log WHERE entity = 'import'");
    expect(JSON.stringify([run.report, log.rows])).not.toContain('TEST-C1');
  });

  test('no stored report names a person', async () => {
    await apply([
      await sheetRow('T1', { collector: 'TEST-R1', reviewer: 'TEST-C1' }),
      row({ reviewer: 'TEST-C1' }),
      row({ station_id: 'D2', reviewer: 'Asha' }),
      row({ station_id: 'TEST-R1' }),
      row({ station_id: 'D3', network: 'TEST-C1' }),
      row({ station_id: 'D4', connector_1_type: 'test-r1' }),
    ]);
    expect(JSON.stringify((await lastRun()).report)).not.toMatch(/TEST-[CR]1|Asha/i);
  });

  test('a source that does not exist or holds no stations is bad input', async () => {
    const runs = (await lastRun()).id;
    for (const source of ['nothing', 'openstreetmap']) {
      await expect(check([row()], source)).rejects.toBeInstanceOf(BadInput);
      const input = { source, bytes: csvFile([row()]), planCode: 'x', today };
      await expect(applyImport(pool, by, input)).rejects.toBeInstanceOf(BadInput);
    }
    expect((await lastRun()).id).toBe(runs);
  });
});

describe('who runs it (FC-11)', () => {
  const changes = { entity: 'import' as const, entityId: 'own', reason: 'Test' };

  beforeEach(async () => {
    await pool.query("UPDATE staff SET os_user = 'boss' WHERE code = 'TEST-M1'");
    await pool.query("UPDATE staff SET os_user = 'visitor' WHERE code = 'TEST-C1'");
  });

  test('a maintainer may', async () => {
    expect(await requireMaintainer(pool, { command: 'x', changes }, 'boss')).toBe(1);
  });

  test('a known person who is not a maintainer is refused and logged', async () => {
    const attempt = requireMaintainer(pool, { command: 'x', changes }, 'visitor');
    await expect(attempt).rejects.toMatchObject({ code: 3 });
    expect(await audit('import', 'own')).toEqual([
      {
        staffId: 2,
        reason: 'Test',
        field: 'refused',
        oldValue: null,
        newValue: 'not a maintainer',
      },
    ]);
  });

  test('somebody is refused for the true reason, also when the audit log cannot be written', async () => {
    const busy = {
      query: pool.query.bind(pool),
      connect: () => Promise.reject(new Error('Another change is still running')),
    } as unknown as typeof pool;
    const attempt = requireMaintainer(busy, { command: 'x', changes }, 'visitor');
    await expect(attempt).rejects.toMatchObject({ code: 3 });
  });

  test('a maintainer who left, an unknown account and no account are refused', async () => {
    await pool.query("UPDATE staff SET disabled_at = now() WHERE code = 'TEST-M1'");
    for (const account of ['boss', 'stranger', null]) {
      const attempt = requireMaintainer(pool, { command: 'x', changes: null }, account);
      await expect(attempt).rejects.toMatchObject({ code: 3 });
    }
    expect(await audit('import', 'own')).toEqual([]);
  });

  test('SUDO_USER counts only for the account that sudo runs the command as', () => {
    expect(signedInAccount('evmarg_command', 'boss')).toBe('boss');
    expect(signedInAccount('evmarg_command', undefined)).toBeNull();
    expect(signedInAccount('visitor', 'boss')).toBe('visitor');
  });

  test('errors become exit codes, and the reason is checked', () => {
    expect(asCommandError(new BadFile('x'))).toMatchObject({ code: 2 });
    expect(asCommandError(new ImportRefused({ refusals: ['x'] } as never))).toMatchObject({
      code: 1,
    });
    expect(asCommandError(new Error('x'))).toMatchObject({ code: 4 });
    expect(checkReason(' Weekly  import ')).toBe('Weekly import');
    expect(() => checkReason(' ')).toThrow(BadInput);
    expect(() => checkReason('a\u001bb')).toThrow(BadInput);
  });
});

// Each test starts several programs, which can take a minute on a busy computer.
describe('evmarg import', { timeout: 120_000 }, () => {
  const account = userInfo().username;
  // The command takes the real date.
  const now = dateInIndia();
  const file = csvFile([row({ checked_on: now, reviewed_on: now })]);
  const program = resolve(import.meta.dirname, '../evmarg.ts');
  const env = { ...process.env, DATABASE_URL: testDatabaseUrl() };
  const evmarg = (input: Uint8Array, ...args: string[]) =>
    spawnSync(process.execPath, [program, 'import', ...args], { input, encoding: 'utf8', env });
  const beMaintainer = () =>
    pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);

  test('check, then apply with the plan code', async () => {
    await beMaintainer();
    const trial = evmarg(file, 'check', '--source', 'own');
    expect(trial).toMatchObject({ status: 0, stderr: '' });
    const plan = /Plan code: (\S+)\n$/.exec(trial.stdout)![1]!;
    const options = ['--source', 'own', '--plan', plan, '--reason', 'Test', '--json'];
    const applied = evmarg(file, 'apply', ...options);
    expect(applied).toMatchObject({ status: 0, stderr: '' });
    expect(JSON.parse(applied.stdout)).toMatchObject({ outcome: 'applied', counts: { added: 1 } });
    expect(await own('D1')).toBeDefined();

    const again = evmarg(file, 'apply', ...options);
    expect(again.status).toBe(1);
    expect(JSON.parse(again.stdout)).toMatchObject({ outcome: 'refused' });
  });

  test('when the report cannot be printed, the maintainer hears that it was applied', async () => {
    await beMaintainer();
    const trial = evmarg(file, 'check', '--source', 'own');
    const plan = /Plan code: (\S+)\n$/.exec(trial.stdout)![1]!;
    const options = ['apply', '--source', 'own', '--plan', plan, '--reason', 'Test'];
    const child = spawn(process.execPath, [program, 'import', ...options], { env });
    // Nobody reads the output any more, as when a pipe breaks.
    child.stdout.destroy();
    let told = '';
    child.stderr.setEncoding('utf8').on('data', (text: string) => (told += text));
    child.stdin.end(file);
    const code = await new Promise((done) => child.on('close', done));
    expect(told).toContain('The import was applied, but its report could not be shown');
    expect(told).toContain('in the table import_run');
    expect(code).toBe(0);
    expect(await own('D1')).toBeDefined();
  });

  test('a trial run says when its report is cut off, but not when the reader stops early', async () => {
    await beMaintainer();
    const args = [program, 'import', 'check', '--source', 'own'];
    // Opened only for reading, so writing the report to it fails.
    const readOnly = openSync(program, 'r');
    try {
      const cut = spawnSync(process.execPath, args, {
        input: file,
        encoding: 'utf8',
        env,
        stdio: ['pipe', readOnly, 'pipe'],
      });
      expect(cut.stderr).toMatch(/^The report could not be shown completely \(E[A-Z]+\)\. Nothing/);
      expect(cut.status).toBe(4);
    } finally {
      closeSync(readOnly);
    }

    const child = spawn(process.execPath, args, { env });
    child.stdout.destroy();
    let told = '';
    child.stderr.setEncoding('utf8').on('data', (text: string) => (told += text));
    child.stdin.end(file);
    const code = await new Promise((done) => child.on('close', done));
    expect([told, code]).toEqual(['', 0]);
  });

  test('exit codes 2 and 3', async () => {
    expect(evmarg(file, 'check', '--source', 'own').status).toBe(3);
    await beMaintainer();
    const damaged = evmarg(Buffer.from('a,b'), 'check', '--source', 'own');
    expect(damaged).toMatchObject({ status: 2, stdout: '' });
    expect(damaged.stderr).not.toContain('    at ');
    expect(evmarg(file, 'check').status).toBe(2);
    expect(evmarg(file, 'check', '--source', '../x').status).toBe(2);
    const noReason = ['--source', 'own', '--plan', 'x', '--reason', ' '];
    expect(evmarg(file, 'apply', ...noReason).status).toBe(2);
  });

  test('a database that does not answer is a system failure without a stack', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://nobody@127.0.0.1:1/none_test');
    try {
      const attempt = withDatabase((p) => p.query('SELECT 1'));
      await expect(attempt).rejects.toMatchObject({ code: 4 });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
