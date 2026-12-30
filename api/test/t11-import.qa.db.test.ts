// QA for T11: the station import, tested from the requirements. Everything in it is invented.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { saveArea, saveState, setAreaStatus } from '../src/db/changes.ts';
import { createPool, inTransaction } from '../src/db/pool.ts';
import { heldStations } from '../src/db/records.ts';
import { resetReference } from '../src/db/reference.ts';
import type { Boundary } from '../src/domain/areas.ts';
import { dateInIndia } from '../src/domain/dates.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { columns, type Column } from '../src/import/columns.ts';
import { reportText } from '../src/import/report.ts';
import { applyImport, checkImport } from '../src/import/run.ts';
import { csvFile, row, today, type Row } from '../src/import/testing.ts';
import { BadFile } from '../src/import/text.ts';

const pool = createPool(testDatabaseUrl());
const by = { staffId: 1, reason: 'QA' };

beforeEach(() => resetReference(pool, today));
afterAll(() => pool.end());

const check = (bytes: Buffer, day = today) =>
  checkImport(pool, { source: 'own', bytes, today: day });
const checkRows = (...rows: Row[]) => check(csvFile(rows));
/** BR-18: a changed fact of a station that we hold needs a later review. t21-facts tests the rule. */
const again: Row = { reviewed_on: today };
const applyBytes = (bytes: Buffer, planCode: string, day = today) =>
  applyImport(pool, by, { source: 'own', bytes, planCode, today: day });
async function apply(...rows: Row[]) {
  const bytes = csvFile(rows);
  const { planCode, report } = await check(bytes);
  if (planCode === null) throw new Error(report.refusals.join(' '));
  return applyBytes(bytes, planCode);
}
const stations = () => heldStations(pool, 'own');
const station = async (id: string) => (await stations()).find((held) => held.id === id);
const visible = async (id: string, day = today) =>
  (
    await pool.query(
      `SELECT 1 FROM station s WHERE public_id = $2
         AND s.id IN (SELECT v.station_id FROM visible_station($1::date) v)`,
      [day, id],
    )
  ).rowCount === 1;
const runs = async () =>
  (await pool.query('SELECT outcome, report FROM import_run ORDER BY id')).rows as {
    outcome: string;
    report: unknown;
  }[];
/** Valid rows far from each other and from every reference station, in Test City. */
const many = (count: number, changes: Row = {}): Row[] =>
  Array.from({ length: count }, (_, i) =>
    row({
      station_id: `Q${i + 1}`,
      latitude: (0.1 + (i % 100) * 0.0006).toFixed(4),
      longitude: (0.04 - Math.floor(i / 100) * 0.0006).toFixed(4),
      ...changes,
    }),
  );

describe('AC-81, AC-82, BR-7, BR-18: what is not published', () => {
  const required: Column[] = [
    'state',
    'area',
    'name',
    'address',
    'pin_code',
    'latitude',
    'longitude',
    'accuracy_m',
    'network',
    'connector_1_type',
    'connector_1_quantity',
    'connector_1_power_kw',
    'charging_points',
    'status',
    'access',
    'how_checked',
    'checked_on',
    'collector',
    'reviewer',
    'reviewed_on',
    'source',
    'licence',
    'evidence_ref',
  ];
  test.each(required)('without %s the row is rejected and the field is named', async (column) => {
    const { report } = await checkRows(row({ [column]: '' }), row({ station_id: 'D2' }));
    expect(report.rejected).toHaveLength(1);
    expect(report.rejected[0]).toMatchObject({ id: 'D1' });
    expect(report.rejected[0]!.reasons.join('\n')).toMatch(
      new RegExp(`^${column} is missing`, 'm'),
    );
    expect(report.added.map(({ id }) => id)).toEqual(['D2']);
  });

  // Section 8.4: "Each connector type, its number and power": "Power, or 'not known'".
  test.each([2, 6])('D1: connector %i needs its power, or "not known"', async (n) => {
    const second = { [`connector_${n}_type`]: 'Type 2', [`connector_${n}_quantity`]: '1' };
    const power = `connector_${n}_power_kw`;
    const { report } = await checkRows(
      row(second),
      row({ ...second, station_id: 'D2', latitude: '0.12', [power]: 'not known' }),
      row({ ...second, station_id: 'D3', latitude: '0.13', [power]: '7.4' }),
    );
    expect(report.rejected.map(({ id }) => id)).toEqual(['D1']);
    expect(report.rejected[0]!.reasons).toEqual([expect.stringContaining(`${power} is missing`)]);
    expect(report.added.map(({ id }) => id)).toEqual(['D2', 'D3']);
  });

  test.each<[string, Row]>([
    ['V1 no reviewer', { reviewer: '' }],
    ['V2 one person', { reviewer: 'TEST-C1' }],
    ['V3 no date', { checked_on: '' }],
    ['V4 by phone', { how_checked: 'By phone' }],
    ['V7 in no area', { latitude: '0.6000' }],
    ['V15 no direction', { latitude: '0.3000', area: 'Test Highway', road: 'NH-T' }],
    ['the wrong area', { area: 'Test Highway' }],
    ['the wrong state', { state: 'Gujarat' }],
    ['power 0', { connector_1_power_kw: '0' }],
    ['power below 0', { connector_1_power_kw: '-5' }],
    ['power 1000.01', { connector_1_power_kw: '1000.01' }],
    ['power with a unit', { connector_1_power_kw: '50 kW' }],
    ['accuracy 20.1', { accuracy_m: '20.1' }],
    ['latitude 91', { latitude: '91' }],
    ['latitude NaN', { latitude: 'NaN' }],
    ['latitude as 1e-1', { latitude: '1e-1' }],
    ['latitude with a comma', { latitude: '0,1000' }],
    ['quantity 0', { connector_1_quantity: '0' }],
    ['quantity 1.5', { connector_1_quantity: '1.5' }],
    ['tomorrow', { checked_on: '2026-12-24', reviewed_on: '2026-12-24' }],
    ['reviewed tomorrow', { reviewed_on: '2026-12-24' }],
    ['30 February', { checked_on: '2026-02-30' }],
    ['day first', { checked_on: '20-12-2026' }],
    ['with slashes', { checked_on: '2026/12/20' }],
    ['one digit', { checked_on: '2026-1-2' }],
    ['with a time', { checked_on: '2026-12-20 10:00' }],
    ['infinity', { checked_on: 'infinity' }],
    ['checked before 2020', { checked_on: '1999-01-01', reviewed_on: '1999-01-01' }],
    ['reviewed before', { reviewed_on: '2026-12-19' }],
    ['price seen tomorrow', { price: 'Rs 1', price_seen_on: '2026-12-24' }],
    ['a formula in name', { name: '=HYPERLINK("http://site.example","x")' }],
    ['a formula in address', { address: '@SUM(1)' }],
    ['a control character', { name: 'Gate\u001b[31m' }],
    ['a turned direction', { name: 'Gate \u202eabc' }],
    ['an unknown person', { collector: 'TEST-C9' }],
  ])('%s: rejected, nothing of it saved, the other row saved', async (_, changes) => {
    const report = await apply(row(changes), row({ station_id: 'D2', latitude: '0.1200' }));
    expect(report.rejected.map(({ id }) => id)).toEqual(['D1']);
    expect(await station('D1')).toBeUndefined();
    expect(await visible('D2')).toBe(true);
  });

  test.each<[string, Row]>([
    ['power 1000', { connector_1_power_kw: '1000' }],
    ['power 0.0000000001', { connector_1_power_kw: '0.0000000001' }],
    ['power 3.3', { connector_1_power_kw: '3.3' }],
    ['V5 power not known', { connector_1_power_kw: 'not known' }],
    ['accuracy 20', { accuracy_m: '20' }],
    ['checked and reviewed today', { checked_on: today, reviewed_on: today }],
    ['20 decimals', { latitude: '0.12345678901234567890' }],
    ['the longest texts', { name: '\u{1f50c}'.repeat(150), address: 'a'.repeat(300) }],
    ['Gujarati', { name: '\u0a85\u0aae\u0aa6\u0abe\u0ab5\u0abe\u0aa6 1' }],
    ['a network with odd letters', { network: '\u0130 \u1e9e \u03a3\u03a3 \ua7dc \u1c89' }],
    ['a network without Latin letters', { network: '\u0a85\u0aae\u0aa6' }],
    ['the longest network', { network: 'a-'.repeat(40) }],
    [
      'two equal connectors',
      { connector_2_type: 'CCS2', connector_2_quantity: '2', connector_2_power_kw: '60' },
    ],
    ['the lowest edge of the area', { latitude: '-0.0500', longitude: '-0.0500' }],
    // BR-7 since requirements 1.2: the earliest day. T48's tests hold the days before it.
    ['the oldest check', { checked_on: '2020-01-01', reviewed_on: '2020-01-01' }],
    ['the oldest price', { price: 'Rs 1', price_seen_on: '2020-01-01' }],
  ])('%s: accepted, saved, and the same file again changes nothing', async (_, changes) => {
    // A row that the check accepts but the database refuses would stop every other row.
    expect((await apply(row(changes))).counts).toMatchObject({ added: 1, rejected: 0 });
    const before = await stations();
    expect((await apply(row(changes))).counts).toMatchObject({
      unchanged: 1,
      added: 0,
      changed: 0,
    });
    expect(await stations()).toEqual(before);
  });

  test('every rejected row is listed, without its words, and earlier versions stay', async () => {
    await apply(row());
    const before = await station('D1');
    const secret = 'Zzsecret';
    const cells = Object.fromEntries(columns.map((column) => [column, `=${secret}`])) as Row;
    const report = await apply(
      { ...cells, station_id: 'D1' },
      cells,
      row({ station_id: 'D3', latitude: '0.13' }),
    );
    expect(report.rejected).toMatchObject([
      { row: 2, id: 'D1', earlierVersionStays: true },
      { row: 3, id: null, earlierVersionStays: false },
    ]);
    expect(JSON.stringify(await runs())).not.toContain(secret);
    expect(await station('D1')).toEqual(before);
    expect(await station('D3')).toBeDefined();
  });
});

describe('AC-71: the trial run', () => {
  const dump = async () => {
    const { rows } = await pool.query<{ name: string }>(
      `SELECT format('%I', tablename) AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`,
    );
    const all = [];
    for (const { name } of rows) {
      all.push(name, (await pool.query(`SELECT t.*, t.xmin FROM ${name} t ORDER BY t::text`)).rows);
    }
    all.push((await pool.query('SELECT sequencename, last_value FROM pg_sequences')).rows);
    return JSON.stringify(all);
  };

  test('no table and no counter changes, for a good, a refused and a damaged file', async () => {
    const before = await dump();
    await checkRows(row({ network: 'New Net', separate_from: 'T1' }), row({ station_id: 'D2' }));
    await checkRows(row({ reviewer: '' }));
    await expect(check(Buffer.from('x'))).rejects.toThrow();
    expect(await dump()).toBe(before);
  });

  test('the import does what the trial run said', async () => {
    const bytes = csvFile([row({ network: 'New Net' }), row({ station_id: 'D2', status: 'x' })]);
    const { report, planCode } = await check(bytes);
    const done = await applyBytes(bytes, planCode!);
    const plain = { kind: 0, outcome: 0, startedAt: 0, finishedAt: 0 };
    expect({ ...done, ...plain }).toEqual({ ...report, ...plain });
  });

  // "A trial run lists every planned change".
  test('D2: a decision about two stations that we hold is in the trial report', async () => {
    const rows = [row(), row({ station_id: 'D2', latitude: '0.12' })];
    await apply(...rows);
    const { report, planCode } = await checkRows({ ...rows[0], separate_from: 'D2' }, rows[1]!);
    const saved = 'SELECT 1 FROM duplicate_decision';
    await applyBytes(csvFile([{ ...rows[0], separate_from: 'D2' }, rows[1]!]), planCode!);
    expect((await pool.query(saved)).rowCount).toBe(1);
    expect(reportText(report, planCode)).toContain('D1 and D2: separate stations');
  });
});

describe('AC-30: the same file twice', () => {
  test('no table of stations grows, with connectors, a new network and a decision', async () => {
    const sizes = async () =>
      (
        await pool.query(`SELECT (SELECT count(*) FROM station) AS a,
          (SELECT count(*) FROM station_record) AS b, (SELECT count(*) FROM connector) AS c,
          (SELECT count(*) FROM station_check) AS d, (SELECT count(*) FROM network) AS e,
          (SELECT count(*) FROM network_alias) AS f,
          (SELECT count(*) FROM duplicate_decision) AS g`)
      ).rows;
    const rows = [
      row({
        network: 'New Net',
        connector_2_type: 'Odd plug',
        connector_2_quantity: '1',
        connector_2_power_kw: 'not known',
      }),
      row({ station_id: 'D2', network: 'NEW NET', separate_from: 'D1' }),
      row({ station_id: 'D3', latitude: '0.12', finding_note: 'x'.repeat(121) }),
    ];
    expect((await apply(...rows)).counts).toMatchObject({ added: 3 });
    const before = await sizes();
    expect((await apply(...rows)).counts).toMatchObject({ added: 0, changed: 0, unchanged: 3 });
    expect(await sizes()).toEqual(before);
    // Small letters and another order of the rows are the same stations.
    const other = rows.map((cells) => ({ ...cells, station_id: cells.station_id!.toLowerCase() }));
    expect((await apply(...other.reverse())).counts).toMatchObject({ added: 0, unchanged: 3 });
    expect(await sizes()).toEqual(before);
  });

  test('the plan code of an import that was applied cannot be used again', async () => {
    const bytes = csvFile([row()]);
    const { planCode } = await check(bytes);
    await applyBytes(bytes, planCode!);
    await expect(applyBytes(bytes, planCode!)).rejects.toThrow('plan code does not fit');
  });
});

describe('AC-31: the report', () => {
  test('source, times and all five numbers, returned, stored and printed', async () => {
    const rows = many(5);
    await apply(...rows);
    const near = { station_id: 'D2', latitude: '0.1201' };
    const from = Date.now();
    const report = await apply(
      { ...rows[0], ...again, name: 'Other name' },
      { ...rows[1], ...again, name: 'Other name' },
      { ...rows[2], ...again, status: 'Removed' },
      rows[3]!,
      row({ station_id: 'D1', latitude: '0.12' }),
      row(near),
      row({ station_id: 'D3', latitude: '0.13' }),
      row({ station_id: 'D4', reviewer: '' }),
      row({ station_id: 'D5', latitude: '0.6' }),
    );
    // D1 and D2 are 11 m apart, both new, so they are flagged and wait.
    expect(report.counts).toEqual({
      rows: 9,
      added: 1,
      changed: 2,
      removed: 1,
      unchanged: 1,
      rejected: 2,
      possibleDuplicates: 2,
    });
    expect(report.heldBack.toSorted()).toEqual(['D1', 'D2']);
    expect(report.source).toBe('own');
    const [start, end] = [Date.parse(report.startedAt), Date.parse(report.finishedAt)];
    expect(from <= start && start < end && end <= Date.now()).toBe(true);
    const { rows: stored } = await pool.query(
      `SELECT src.code, r.started_at, r.finished_at, r.report FROM import_run r
       JOIN source src ON src.id = r.source_id ORDER BY r.id DESC LIMIT 1`,
    );
    expect(stored[0]).toEqual({
      code: 'own',
      started_at: new Date(start),
      finished_at: new Date(end),
      report,
    });
    for (const line of [
      'Source: own',
      `Started: ${report.startedAt}`,
      `Finished: ${report.finishedAt}`,
      'Added: 1',
      'Changed: 2',
      'Removed: 1',
      'Rejected: 2',
      'Possible duplicates: 2',
    ]) {
      expect(reportText(report).split('\n')).toContain(line);
    }
  });
});

describe('AC-32: one bad row does not stop the others', () => {
  test.each<[string, Row]>([
    ['checked_on', { checked_on: '0000-12-20' }],
    ['checked_on and reviewed_on', { checked_on: '0000-12-20', reviewed_on: '0000-12-21' }],
    ['price_seen_on', { price: 'Rs 1', price_seen_on: '0000-01-01' }],
  ])('D6: year 0000 in %s: rejected, and the other row is saved', async (_, changes) => {
    const report = await apply(row(changes), row({ station_id: 'D2', latitude: '0.12' }));
    expect(report.rejected.map(({ id }) => id)).toEqual(['D1']);
    expect(await station('D2')).toBeDefined();
  });

  test('an early year that PostgreSQL knows does not stop the other row', async () => {
    const changes = { checked_on: '0001-01-01', reviewed_on: '0026-12-21' };
    await apply(row(changes), row({ station_id: 'D2', latitude: '0.12' }));
    expect(await visible('D2')).toBe(true);
    expect(await visible('D1')).toBe(false);
  });

  test('300 rows with odd texts: what the trial run accepts, the import saves', async () => {
    // A fixed start, so that a failure can be repeated.
    let seed = 20261225;
    const next = (below: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return Math.floor((seed / 0x80000000) * below);
    };
    const pieces = [
      ...['\u00df', '\u0130', '\u01c5', '\ufb03', '\u00bd', '\u2460', '\u0ae7', '\u0a85'],
      ...['\u200d', '\u200c', '\u{1f50c}', '\u0301', '\u3164', 'a', 'Z', '9', ' ', '-', '.'],
      ...["'", '"', ',', ';', '\\', '%', '$1', '{}', '/', '&', '(', '\u00a0', '\n'],
    ];
    const odd = () =>
      Array.from({ length: 1 + next(8) }, () => pieces[next(pieces.length)]).join('');
    const rows = many(300).map((cells) => ({
      ...cells,
      name: odd(),
      address: odd(),
      network: odd(),
      operator: odd(),
      connector_1_type: odd(),
      opening_hours: odd(),
      price: 'Rs 1',
      price_seen_on: today,
      printed_number: odd(),
      evidence_ref: odd(),
      finding_note: odd(),
    }));
    const report = await apply(...rows);
    expect(report.counts.added).toBeGreaterThan(100);
    expect((await apply(...rows)).counts).toMatchObject({
      added: 0,
      changed: 0,
      unchanged: report.counts.added,
    });
  });
});

describe('AC-81: a cell that only looks filled in', () => {
  test.each<Column>(['name', 'address', 'evidence_ref', 'network', 'connector_1_type'])(
    'D10: %s with only the empty Braille character is missing',
    async (column) => {
      for (const cell of ['\u2800', ' \u2800\u2800 \u200d']) {
        const { report } = await checkRows(row({ [column]: cell }));
        expect(report.rejected[0]?.reasons.join()).toContain(`${column} is missing`);
      }
    },
  );
  test('D10: inside a name it becomes one space', async () => {
    await apply(row({ name: 'Gate\u2800\u2800 1' }));
    expect((await station('D1'))!.name).toBe('Gate 1');
  });
  test.each<Column>(['name', 'address'])(
    'D5: %s with only an invisible joiner is missing',
    async (column) => {
      expect((await checkRows(row({ [column]: '\u200d' }))).report.rejected).toHaveLength(1);
    },
  );
  test.each<Column>(['name', 'address', 'evidence_ref', 'network'])(
    '%s with only spaces is missing',
    async (column) => {
      const { report } = await checkRows(row({ [column]: ' \u00a0\t\n' }));
      expect(report.rejected[0]?.reasons).toEqual([`${column} is missing`]);
    },
  );
});

describe('AC-116: a note that was published before', () => {
  test('is taken away when the new one breaks the rule, and the report says so', async () => {
    await apply(row({ finding_note: 'Basement 2' }));
    const report = await apply(row({ ...again, finding_note: 'Call the guard on 00000 00000' }));
    expect(report.notesLeftOut).toEqual([{ id: 'D1', reason: expect.any(String) }]);
    expect(reportText(report)).toMatch(/D1: the note has 7 or more digits/);
    expect((await station('D1'))!.findingNote).toBeNull();
    expect(await visible('D1')).toBe(true);
  });
});

describe('AC-80: the sheet', () => {
  type Call = { tab: string; name: string; range: number[]; args: unknown[] };
  const calls: Call[] = [];
  const settings: string[] = [];
  const lettersOf = (column: number): string =>
    column === 0
      ? ''
      : lettersOf(Math.floor((column - 1) / 26)) + String.fromCharCode(65 + ((column - 1) % 26));
  const columnOf = (letters: string): number =>
    [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
  /** Stands in for Google Sheets and writes down which cells each call is for. */
  function build() {
    const names = new Set<string>();
    const sheet = (tab: string) => {
      const size = [1000, 26];
      const noted = (range: number[]) =>
        new Proxy(
          { range, tab, getA1Notation: () => `${lettersOf(range[1]!)}${range[0]}` },
          {
            get: (target, name: string) =>
              name in target
                ? target[name as 'tab']
                : (...args: unknown[]) => {
                    calls.push({ tab, name, range, args });
                    return protection;
                  },
          },
        );
      const protection = {
        setDescription: () => protection,
        getEditors: () => [],
        removeEditors: () => protection,
        canDomainEdit: () => false,
      };
      return {
        // By numbers, or a whole column from row 2 down such as "AS2:AS", noted with 0 rows.
        getRange: (r: number | string, c = 1, rows = 1, cols = 1) => {
          if (typeof r === 'number') return noted([r, c, rows, cols]);
          const [, letters, end] = /^([A-Z]+)2:([A-Z]+)$/.exec(r)!;
          expect(end).toBe(letters);
          return noted([2, columnOf(letters!), 0, 1]);
        },
        protect: () => (calls.push({ tab, name: 'protect', range: [], args: [] }), protection),
        setFrozenRows: () => undefined,
        getMaxRows: () => size[0],
        getMaxColumns: () => size[1],
        insertRowsAfter: (_: number, n: number) => (size[0]! += n),
        deleteRows: (_: number, n: number) => (size[0]! -= n),
        insertColumnsAfter: (_: number, n: number) => (size[1]! += n),
        deleteColumns: (_: number, n: number) => (size[1]! -= n),
      };
    };
    const newDataValidation = () => {
      const rule: Record<string, unknown[]> = {};
      const self: object = new Proxy(
        {},
        {
          get:
            (_, name: string) =>
            (...args: unknown[]) =>
              name === 'build' ? rule : ((rule[name] = args), self),
        },
      );
      return self;
    };
    const SpreadsheetApp = {
      getActiveSpreadsheet: () => ({
        setSpreadsheetLocale: (locale: string) => settings.push(locale),
        setSpreadsheetTimeZone: (zone: string) => settings.push(zone),
        getSheetByName: (name: string) => (names.has(name) ? {} : null),
        insertSheet: (name: string) => (names.add(name), sheet(name)),
      }),
      newDataValidation,
    };
    const file = resolve(import.meta.dirname, '../../data/templates/set-up-sheet.gs');
    const context: Record<string, unknown> = { SpreadsheetApp };
    runInNewContext(`${readFileSync(file, 'utf8')}\nsetUpSheet();`, context);
    return JSON.parse(JSON.stringify(context.LISTS)) as Record<string, string[]>;
  }
  const lists = build();
  const header = (tab: string) =>
    (calls.find((c) => c.tab === tab && c.name === 'setValues')!.args[0] as string[][])[0]!;

  test('it has every field of section 8.4', () => {
    expect(header('Stations')).toEqual(columns);
    expect(header('Network contacts')).toEqual(
      expect.arrayContaining(['network', 'phone', 'website', 'seen_where', 'seen_on']),
    );
  });

  test.each([
    ['area', 'area'],
    ['network', 'network'],
    ...[1, 2, 3, 4, 5, 6].map((n) => [`connector_${n}_type`, 'connector_type']),
    ['status', 'status'],
    ['access', 'access'],
    ['direction', 'direction'],
    ['how_checked', 'how_checked'],
  ])('%s takes only the listed values, in every row from 2 to 1,000', (column, list) => {
    const at = header('Stations').indexOf(column!) + 1;
    const rules = calls.filter(
      (c) => c.tab === 'Stations' && c.name === 'setDataValidation' && c.range[1] === at,
    );
    expect(rules).toHaveLength(1);
    expect(rules[0]!.range).toEqual([2, at, 999, 1]);
    const rule = rules[0]!.args[0] as { [name: string]: [{ range: number[]; tab: string }] };
    expect(rule.setAllowInvalid).toEqual([false]);
    const source = rule.requireValueInRange![0];
    expect(source.tab).toBe('Lists');
    expect(source.range).toEqual([2, Object.keys(lists).indexOf(list!) + 1, 999, 1]);
  });

  test('N5: only the reviewer columns are protected, to the end, and dates are Indian', () => {
    const at = calls
      .filter((c) => c.tab === 'Stations' && c.name === 'protect' && c.range[0] === 2)
      .map((c) => [header('Stations')[c.range[1]! - 1], c.range[2]]);
    expect(at.sort()).toEqual([
      ['duplicate_of', 0],
      ['reviewed_on', 0],
      ['reviewer', 0],
      ['separate_from', 0],
    ]);
    expect(settings).toEqual(['en_IN', 'Asia/Kolkata']);
  });

  test('the import takes every listed value of the fixed choices', async () => {
    const operator = { permission_ref: 'x', source: 'Operator permission' };
    const rows: Row[] = [
      ...lists.connector_type!.map((connector_1_type) => ({ connector_1_type })),
      ...lists.status!.map((status) => ({ status })),
      ...lists.access!.map((access) => ({ access })),
      ...lists.vehicles_served!.map((vehicles_served) => ({ vehicles_served })),
      ...lists.direction!.map((direction) => ({
        direction,
        towards: direction === 'towards' ? 'Test City' : '',
      })),
      ...lists.network!.map((network) => ({ network })),
      ...lists.how_checked!.map((how_checked) => ({
        how_checked,
        ...(how_checked === 'In person' ? {} : operator),
      })),
    ];
    const places = many(rows.length);
    const { report } = await checkRows(...rows.map((cells, i) => ({ ...places[i], ...cells })));
    expect(report.rejected).toEqual([]);
    expect(report.otherConnectorTypes).toEqual([]);
    expect(report.counts.added).toBe(rows.length);
  });
});

describe('BR-9 and AC-86', () => {
  const removed = (rows: Row[], count: number) =>
    rows.map((cells, i) => (i < count ? { ...cells, ...again, status: 'Removed' } : cells));

  test('20% is applied and one more station is refused, with nothing saved', async () => {
    const rows = many(12); // With 8 reference stations that are not removed: 20.
    await apply(...rows);
    const before = await stations();
    const bytes = csvFile([...removed(rows, 5), row({ latitude: '0.02' })]);
    expect((await check(bytes)).planCode).toBeNull();
    await expect(applyBytes(bytes, 'x')).rejects.toThrow('more than 20%');
    expect(await stations()).toEqual(before);
    expect((await runs()).at(-1)).toMatchObject({ outcome: 'refused' });
    expect((await apply(...removed(rows, 4))).counts).toMatchObject({ removed: 4 });
    expect(await visible('Q1')).toBe(false);
    expect(await visible('Q5')).toBe(true);
  });

  test('with 4 stations held not one can be removed, with 5 one can', async () => {
    await pool.query("UPDATE station_record SET status = 'removed' WHERE source_id = 1");
    const rows = many(5);
    await apply(...rows.slice(0, 4));
    const first = { ...rows[0], ...again, status: 'Removed' };
    expect((await checkRows(first)).report.refusals).toEqual([
      expect.stringContaining('more than 20%'),
    ]);
    await apply(rows[4]!);
    expect((await checkRows(first)).report).toMatchObject({ refusals: [], counts: { removed: 1 } });
  });

  test('a file with one station removes none of the others', async () => {
    const before = await stations();
    const report = await apply(row());
    expect(report.missing).toEqual(before.map(({ id }) => id));
    expect((await stations()).filter(({ id }) => id !== 'D1')).toEqual(before);
  });
});

describe('AC-78: possible duplicates', () => {
  const metre = 1 / 111_194.93; // Degrees of latitude, with the radius of BR-1.
  const at = (metres: number) => (0.1 + metres * metre).toFixed(9);

  test('49.9 m is flagged and waits, 50.1 m is not', async () => {
    await apply(row());
    const near = row({ station_id: 'D2', latitude: at(49.9) });
    expect((await checkRows(near)).report).toMatchObject({ heldBack: ['D2'], added: [] });
    const far = row({ station_id: 'D2', latitude: at(50.1) });
    expect((await checkRows(far)).report).toMatchObject({ heldBack: [], possibleDuplicates: [] });
  });

  test('sideways, and with another spelling of one network, it is flagged too', async () => {
    await apply(row({ network: 'New Net' }));
    const near = row({ station_id: 'D2', longitude: '0.0004', network: ' new  NET ' });
    expect((await checkRows(near)).report.heldBack).toEqual(['D2']);
  });

  test('a decision for one of two neighbours is not enough', async () => {
    await apply(row());
    const second = row({ station_id: 'D2', latitude: at(40), separate_from: 'D1' });
    await apply(second);
    const third = row({ station_id: 'D3', latitude: at(20), separate_from: 'D1' });
    expect((await checkRows(third)).report.heldBack).toEqual(['D3']);
    third.separate_from = 'D1, D2';
    expect((await apply(third)).counts).toMatchObject({ added: 1, possibleDuplicates: 0 });
  });

  test('a published station that moves next to another stays visible and is flagged', async () => {
    const rows = [row(), row({ station_id: 'D2', latitude: '0.12' })];
    await apply(...rows);
    const report = await apply(rows[0]!, { ...rows[1], ...again, latitude: at(10) });
    expect(report.counts).toMatchObject({ possibleDuplicates: 2, changed: 1 });
    expect(await visible('D1')).toBe(true);
    expect(await visible('D2')).toBe(true);
  });
});

describe('AC-116: finding notes', () => {
  test.each([
    ['x'.repeat(120), true],
    ['x'.repeat(121), false],
    ['Pay 123456 here', true],
    ['Call 1234567', false],
    ['Call 123 45-67', false],
    ['Call 12\n34\u00a0567', false],
    ['Call \u0ae7\u0ae8\u0ae9\u0aea\u0aeb\u0aec\u0aed', false],
    ['Call 98765 \u2013 43210', false],
    ['Call 98765\u280043210', false],
    ['Call 9\u28008\u28007\u28006\u28005\u28004\u28003', false],
    ['Write guard@site.example', false],
    ['Write guard\uff20site.example', false],
    ['', true],
  ])('%j kept: %s', async (note, kept) => {
    const report = await apply(row({ finding_note: note }));
    expect((await station('D1'))!.findingNote).toBe(kept && note ? note : null);
    expect(await visible('D1')).toBe(true);
    expect(report.notesLeftOut).toEqual(kept ? [] : [{ id: 'D1', reason: expect.any(String) }]);
  });

  // The joiner cannot be seen, so a driver reads ten digits in a row.
  test('D5: an invisible joiner between the digits does not let a number through', async () => {
    await apply(row({ finding_note: 'Call 98765\u200d43210' }));
    expect((await station('D1'))!.findingNote).toBeNull();
  });
});

describe('AC-35: history', () => {
  test('every field of a change has who, when, old, new and reason', async () => {
    await apply(row());
    const change = {
      name: 'Name 2',
      address: 'Address 2',
      access: 'Private',
      charging_points: '3',
    };
    await apply(row({ ...change, ...again, connector_1_power_kw: '30' }));
    const { rows } = await pool.query(
      `SELECT field, old_value, new_value, staff_id, reason, at > now() - interval '5 min' AS recent
       FROM audit_log WHERE entity = 'station' AND entity_id = 'D1' AND field <> 'added' ORDER BY 1`,
    );
    const rest = { staff_id: 1, reason: 'QA', recent: true };
    expect(rows).toEqual([
      { field: 'access', old_value: 'open', new_value: 'private', ...rest },
      { field: 'address', old_value: row().address, new_value: 'Address 2', ...rest },
      { field: 'chargingPoints', old_value: '2', new_value: '3', ...rest },
      {
        field: 'check',
        old_value: 'in_person 2026-12-20, reviewed 2026-12-21, evidence test-evidence',
        new_value: `in_person 2026-12-20, reviewed ${today}, evidence test-evidence`,
        ...rest,
      },
      { field: 'connectors', old_value: 'CCS2 60 kW x2', new_value: 'CCS2 30 kW x2', ...rest },
      { field: 'name', old_value: row().name, new_value: 'Name 2', ...rest },
    ]);
  });
});

describe('staff codes in the stored report', () => {
  test('a code in its own column, or in station_id, is not kept', async () => {
    await apply(row(), row({ station_id: 'TEST-C1' }), row({ station_id: 'D2', reviewer: '' }));
    await apply(row({ collector: 'TEST-R1', reviewer: 'TEST-C1' }));
    expect(JSON.stringify(await runs())).not.toMatch(/TEST-[CRM]\d/);
  });

  test.each<Column>(['network', 'connector_1_type', 'name', 'operator'])(
    'D3: a code typed into %s is not kept',
    async (column) => {
      await apply(row());
      const before = await station('D1');
      // The second row is valid, so that the import is applied and its report is stored.
      const report = await apply(
        row({ [column]: 'TEST-C1' }),
        row({ station_id: 'D2', latitude: '0.12' }),
      );
      expect(report.rejected).toMatchObject([{ id: 'D1', earlierVersionStays: true }]);
      expect(report.rejected[0]!.reasons.join()).toContain(`${column} is a staff code`);
      expect(await station('D1')).toEqual(before);
      expect(await station('D2')).toBeDefined();
      const stored = await runs();
      expect(stored.at(-1)).toMatchObject({ outcome: 'applied', report });
      expect(JSON.stringify(stored)).not.toContain('TEST-C1');
    },
  );
});

describe('the file', () => {
  const good = csvFile([row(), row({ station_id: 'D2', latitude: '0.12' })]);
  const text = good.toString();

  test.each<[string, Buffer]>([
    ['LF', Buffer.from(text.replaceAll('\r\n', '\n'))],
    ['CR', Buffer.from(text.replaceAll('\r\n', '\r'))],
    ['a byte order mark', Buffer.from(`\ufeff${text}`)],
    ['no line end at the end', Buffer.from(text.trimEnd())],
    ['every cell quoted', Buffer.from(text.replace(/^.*$/gm, (l) => l && quoted(l)))],
  ])('%s: both stations are read', async (_, bytes) => {
    expect((await check(bytes)).report.counts).toMatchObject({ rows: 2, added: 2, rejected: 0 });
  });

  test.each<[string, Buffer]>([
    ['empty', Buffer.alloc(0)],
    ['UTF-16', Buffer.from(`\ufeff${text}`, 'utf16le')],
    ['UTF-16 without a mark', Buffer.from(text, 'utf16le')],
    ['Latin-1', Buffer.from(text.replace('Test station D1', 'Caf\u00e9'), 'latin1')],
    ['cut off in a letter', Buffer.concat([good, Buffer.from([0xe0, 0xaa])])],
    ['an open quotation mark', Buffer.from(text.replace('Test station D1', '"Test'))],
    ['a mark inside a cell', Buffer.from(text.replace('Test station D1', 'a "b" c'))],
    ['semicolons', Buffer.from(text.replaceAll(',', ';'))],
    ['a cell too many', Buffer.from(text.replace('Test station D1', 'Test,D1'))],
    ['no column names', Buffer.from(text.slice(text.indexOf('\n') + 1))],
    ['a column name in capitals', Buffer.from(text.replace('station_id', 'STATION_ID'))],
    ['a column twice', Buffer.from(text.replace('operator,', 'name,'))],
    ['only column names', csvFile([])],
  ])('%s: refused as damaged, no station changes, and it is on record', async (_, bytes) => {
    const before = await stations();
    await expect(check(bytes)).rejects.toBeInstanceOf(BadFile);
    await expect(applyBytes(bytes, 'x')).rejects.toBeInstanceOf(BadFile);
    expect(await stations()).toEqual(before);
    expect((await runs()).at(-1)).toMatchObject({ outcome: 'failed' });
  });

  test('cut off anywhere in the last row, no wrong value is taken', async () => {
    const start = text.lastIndexOf('D2,');
    const whole = (await check(good)).report.added.length;
    for (let end = start; end < text.trimEnd().length; end += 1) {
      const result = await check(Buffer.from(text.slice(0, end))).catch(() => null);
      // Refused, or the last row is not there at all, or only empty cells at its end are lost.
      if (result === null) continue;
      const { added, rejected } = result.report;
      expect([end, rejected]).toEqual([end, []]);
      expect(end === start ? 1 : whole).toBe(added.length);
    }
  });

  test('10,001 rows are refused, 10,000 are read', async () => {
    const ids = (count: number) =>
      csvFile([row(), ...Array.from({ length: count - 1 }, (_, i) => ({ station_id: `P${i}` }))]);
    await expect(check(ids(10_001))).rejects.toThrow('more than 10000 rows');
    expect((await check(ids(10_000))).report.notFilledIn).toHaveLength(9_999);
  });

  test('one ID in 1,000 rows gives a report that can be read', { timeout: 120_000 }, async () => {
    const { report } = await check(csvFile(Array.from({ length: 1_000 }, () => row())));
    expect(report.rejected).toHaveLength(1_000);
    console.log(`QA size of the report: ${JSON.stringify(report).length}`);
  });
  test('D4: one ID in 10,000 rows gives a report', { timeout: 120_000 }, async () => {
    const { report } = await check(csvFile(Array.from({ length: 10_000 }, () => row())));
    expect(report.rejected).toHaveLength(10_000);
    // Not larger than the file may be.
    expect(JSON.stringify(report).length).toBeLessThan(5 * 1024 * 1024);
    expect(reportText(report)).toContain('Rejected: 10000');
  });
  // Each row has 20 empty required cells. The number of lines is too much for one function call.
  test('D8: 6,000 incomplete rows give a report as text', { timeout: 120_000 }, async () => {
    const rows = Array.from({ length: 6_000 }, (_, i) => ({ station_id: `P${i}`, name: 'x' }));
    const { report } = await checkRows(row(), ...rows);
    expect(report.rejected).toHaveLength(6_000);
    const lines = reportText(report).split('\n');
    expect(lines).toContain('Rejected: 6000');
    // Every row, and every reason of every row.
    expect(lines.filter((line) => /^ {2}Row \d+, P\d+/.test(line))).toHaveLength(6_000);
    expect(lines.filter((line) => line.startsWith('      '))).toHaveLength(
      report.rejected.reduce((sum, { reasons }) => sum + reasons.length, 0),
    );
  });

  test('N6: two marks in thousands of rows give a short report', { timeout: 120_000 }, async () => {
    const ids = Array.from({ length: 3_000 }, (_, i) => `P${i}`);
    const { report } = await checkRows(
      row({ separate_from: ids.join(', ') }),
      ...Array.from({ length: 2_999 }, () => row()),
      ...ids.map((station_id) => row({ station_id, duplicate_of: 'D1' })),
    );
    expect(report.rejected).toHaveLength(6_000);
    expect(JSON.stringify(report).length).toBeLessThan(5 * 1024 * 1024);
    // Each of the others is still told why.
    for (const { id, reasons } of report.rejected) {
      if (id !== 'D1')
        expect(reasons.join()).toContain('marked both as duplicates and as separate');
    }
  });
});

describe('duplicate_of', () => {
  test(
    'D9: a chain of 10,000 rows is not much slower than plain rows',
    { timeout: 300_000 },
    async () => {
      const plain = many(10_000);
      const chain = plain.map((cells, i) => ({
        ...cells,
        duplicate_of: i + 1 < plain.length ? `Q${i + 2}` : '',
      }));
      const time = async (rows: Row[]) => {
        const from = performance.now();
        const { report } = await checkRows(...rows);
        expect(report.rejected).toEqual([]);
        return performance.now() - from;
      };
      const [without, withChain] = [await time(plain), await time(chain)];
      console.log(`QA plain ${Math.round(without)} ms, chain ${Math.round(withChain)} ms`);
      // Both on the same computer, so that a busy one does not decide.
      expect(withChain).toBeLessThan(3 * without + 2_000);
    },
  );

  test(
    'in 150 random files exactly the rows on a circle are rejected',
    { timeout: 120_000 },
    async () => {
      let seed = 77;
      const next = (below: number) => {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
        return Math.floor((seed / 0x80000000) * below);
      };
      let circles = 0;
      let leading = 0;
      for (let round = 0; round < 150; round += 1) {
        const size = 3 + next(9);
        // Not to itself: that is a problem of the row alone.
        const to = Array.from({ length: size }, (_, i) =>
          next(6) === 0 ? null : (i + 1 + next(size - 1)) % size,
        );
        // On a circle: following the marks from this row leads back to it.
        const onCircle = to.map((_, start) => {
          let at: number | null = start;
          for (let step = 0; step < size; step += 1) {
            at = at === null ? null : to[at]!;
            if (at === start) return true;
          }
          return false;
        });
        const rows = many(size).map((cells, i) => ({
          ...cells,
          duplicate_of: to[i] === null ? '' : `Q${to[i]! + 1}`,
        }));
        const { report } = await checkRows(...rows);
        const expected = onCircle.flatMap((on, i) => (on ? [`Q${i + 1}`] : []));
        expect([round, report.rejected.map(({ id }) => id)]).toEqual([round, expected]);
        circles += expected.length;
        if (expected.length > 0) leading += to.filter((t, i) => t !== null && !onCircle[i]).length;
      }
      expect(circles).toBeGreaterThan(50);
      expect(leading).toBeGreaterThan(50);
    },
  );
});

describe('something changes between the trial run and the import', () => {
  const bytes = csvFile([row()]);
  const box = (north: number): Boundary => ({
    type: 'Polygon',
    coordinates: [
      [
        [-0.05, -0.05],
        [0.05, -0.05],
        [0.05, north],
        [-0.05, north],
        [-0.05, -0.05],
      ],
    ],
  });

  test.each<[string, () => Promise<unknown>]>([
    [
      'the boundary',
      () =>
        inTransaction(pool, (client) =>
          saveArea(client, by, {
            slug: 'test-city',
            name: 'Test City',
            state: 'test-state',
            type: 'city',
            boundary: box(0.24),
            roadLine: null,
            reference: { name: 'City centre', lat: 0, lon: 0 },
          }),
        ),
    ],
    [
      'the status of an area',
      () => inTransaction(pool, (c) => setAreaStatus(c, by, 'test-city', 'partly_covered')),
    ],
    ['another import', () => apply(row({ station_id: 'D7', latitude: '0.15' }))],
    ['a new spelling', () => pool.query("INSERT INTO network_alias VALUES ('nnn', 1)")],
    ['a person who left', () => pool.query('UPDATE staff SET disabled_at = now() WHERE id = 2')],
    [
      'a hidden station',
      () => pool.query("UPDATE station SET hidden_at = now(), hidden_reason = 'x' WHERE id = 1"),
    ],
  ])('%s: refused', async (_, change) => {
    const { planCode } = await check(bytes);
    await change();
    await expect(applyBytes(bytes, planCode!)).rejects.toThrow('plan code does not fit');
    expect(await station('D1')).toBeUndefined();
    expect((await runs()).at(-1)).toMatchObject({ outcome: 'refused' });
  });

  test('a changed byte in the file: refused', async () => {
    const { planCode } = await check(bytes);
    const other = Buffer.from(bytes.toString().replace('Plot D1', 'Plot D2'));
    await expect(applyBytes(other, planCode!)).rejects.toThrow('plan code does not fit');
  });

  test('two applies at once: one is saved, the other refused, and both are on record', async () => {
    const { planCode } = await check(bytes);
    const before = (await runs()).length;
    // Three connections are opened first. On a busy computer a new one can take more than the 5 s
    // that createPool allows. That import then never starts, so it is rightly not on record.
    await Promise.all([1, 2, 3].map(() => pool.query('SELECT pg_sleep(0.2)')));
    const results = await Promise.allSettled([1, 2, 3].map(() => applyBytes(bytes, planCode!)));
    expect(results.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
      'rejected',
    ]);
    // Any other reason, such as a time limit, must be seen here and not as a missing record.
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(String(result.reason)).toContain('The plan code does not fit');
      }
    }
    const outcomes = (await runs()).slice(before).map(({ outcome }) => outcome);
    expect(outcomes.sort()).toEqual(['applied', 'refused', 'refused']);
    const { rows } = await pool.query("SELECT 1 FROM audit_log WHERE entity_id = 'D1'");
    expect(rows).toHaveLength(1);
  });
});

describe('the command', () => {
  const account = userInfo().username;
  const now = dateInIndia();
  const program = resolve(import.meta.dirname, '../src/evmarg.ts');
  const env = { ...process.env, DATABASE_URL: testDatabaseUrl() };
  const dated = { checked_on: now, reviewed_on: now };
  const evmarg = (input: Buffer, ...args: string[]) =>
    spawnSync(process.execPath, [program, 'import', ...args], { input, encoding: 'utf8', env });
  const applying = ['apply', '--source', 'own', '--reason', 'QA', '--plan'];

  test('a known person who is not a maintainer: refused, nothing changed, logged (FC-11)', async () => {
    await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-C1'", [account]);
    const before = await stations();
    const result = evmarg(csvFile([row(dated)]), ...applying, 'x');
    expect(result).toMatchObject({ status: 3, stdout: '' });
    expect(await stations()).toEqual(before);
    const { rows } = await pool.query("SELECT field FROM audit_log WHERE entity = 'import'");
    expect(rows).toEqual([{ field: 'refused' }]);
  });

  test(
    'D6: year 0000 through the command: the good row is saved',
    { timeout: 90_000 },
    async () => {
      await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
      const bytes = csvFile([
        row({ ...dated, price: 'Rs 1', price_seen_on: '0000-01-01' }),
        row({ ...dated, station_id: 'D2', latitude: '0.12' }),
      ]);
      const trial = evmarg(bytes, 'check', '--source', 'own');
      const plan = /Plan code: (\S+)/.exec(trial.stdout)![1]!;
      const result = evmarg(bytes, ...applying, plan);
      expect([result.stderr, result.status]).toEqual(['', 0]);
    },
  );

  /** Runs the command while nobody reads its output. */
  const unread = async (input: Buffer, ...args: string[]) => {
    const child = spawn(process.execPath, [program, 'import', ...args], { env });
    child.stdout.destroy();
    let stderr = '';
    child.stderr.on('data', (data: Buffer) => (stderr += data.toString()));
    const status = new Promise<number | null>((done) => child.on('close', done));
    child.stdin.end(input);
    return { status: await status, stderr };
  };

  test(
    'D8: 9,999 incomplete rows through the command: report, saved, exit code 0',
    { timeout: 180_000 },
    async () => {
      await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
      const rows = Array.from({ length: 9_999 }, (_, i) => ({ station_id: `P${i}`, name: 'x' }));
      const bytes = csvFile([row(dated), ...rows]);
      const run = (...args: string[]) =>
        spawnSync(process.execPath, [program, 'import', ...args], {
          input: bytes,
          encoding: 'utf8',
          env,
          maxBuffer: 64 * 1024 * 1024,
        });
      const trial = run('check', '--source', 'own');
      expect([trial.stderr, trial.status]).toEqual(['', 0]);
      expect(trial.stdout).toContain('Row 10001, P9998');
      const plan = /Plan code: (\S+)\n$/.exec(trial.stdout)![1]!;
      const done = run(...applying, plan);
      expect([done.stderr, done.status]).toEqual(['', 0]);
      expect(done.stdout).toMatch(/^IMPORT APPLIED\.\n/);
      expect(done.stdout).toContain('Rejected: 9999');
      expect(await station('D1')).toBeDefined();
      expect((await runs()).at(-1)).toMatchObject({ outcome: 'applied' });
    },
  );

  test(
    'N1: when the report cannot be shown, only an applied import says that it was applied',
    { timeout: 90_000 },
    async () => {
      await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
      const bytes = csvFile([row(dated)]);
      const refused = await unread(bytes, ...applying, 'x');
      expect(refused.status).toBe(1);
      expect(refused.stderr).not.toContain('was applied');
      expect(await station('D1')).toBeUndefined();
      const { stdout } = evmarg(bytes, 'check', '--source', 'own');
      const done = await unread(bytes, ...applying, /Plan code: (\S+)/.exec(stdout)![1]!);
      expect(done.status).toBe(0);
      expect(done.stderr).toContain(
        'The import was applied, but its report could not be shown completely',
      );
      expect(await station('D1')).toBeDefined();
    },
  );

  describe('T28, R4: the output fails, but not because the reader stopped', () => {
    /** The output is a file that is open only for reading, so writing to it fails. */
    const unwritable = (input: Buffer, ...args: string[]) => {
      const stdout = openSync(program, 'r');
      try {
        return spawnSync(process.execPath, [program, 'import', ...args], {
          input,
          encoding: 'utf8',
          env,
          stdio: ['pipe', stdout, 'pipe'],
        });
      } finally {
        closeSync(stdout);
      }
    };
    const cutOff = /^The report could not be shown completely \(E[A-Z]+\)\. Nothing was changed\./;
    beforeEach(() => pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]));

    test.each([[[]], [['--json']]])('trial run %j: a message and 4', async (more) => {
      const before = await stations();
      const result = unwritable(csvFile([row(dated)]), 'check', '--source', 'own', ...more);
      expect(result.stderr).toMatch(cutOff);
      expect(result.stderr).not.toContain('was applied');
      expect(result.status).toBe(4);
      expect(await stations()).toEqual(before);
    });

    test('a refused trial run and a refused import keep 1', { timeout: 90_000 }, async () => {
      const noneUsable = csvFile([row({ ...dated, name: '' })]);
      const trial = unwritable(noneUsable, 'check', '--source', 'own');
      expect(trial.stderr).toMatch(new RegExp(cutOff, 'm'));
      expect(trial.stderr).toContain('Refused by a rule');
      expect(trial.status).toBe(1);
      const wrongCode = unwritable(csvFile([row(dated)]), ...applying, 'x');
      expect(wrongCode.stderr).toMatch(new RegExp(cutOff, 'm'));
      expect(wrongCode.stderr).toContain('Refused by a rule');
      expect(wrongCode.status).toBe(1);
      expect(await station('D1')).toBeUndefined();
    });

    test('an applied import: 0, and where the report is (R3)', { timeout: 90_000 }, async () => {
      const bytes = csvFile([row(dated)]);
      const { stdout } = evmarg(bytes, 'check', '--source', 'own');
      const done = unwritable(bytes, ...applying, /Plan code: (\S+)/.exec(stdout)![1]!);
      expect(done.stderr).toBe(
        'The import was applied, but its report could not be shown completely. The database keeps ' +
          'the whole report, in the table import_run. Do not apply the file again.\n',
      );
      expect(done.status).toBe(0);
      expect(await station('D1')).toBeDefined();
      // The message is true: the whole report is there.
      expect((await runs()).at(-1)).toMatchObject({
        outcome: 'applied',
        report: { added: [expect.objectContaining({ id: 'D1' })] },
      });
    });

    test('the reader stops early (EPIPE): no message, 0', { timeout: 90_000 }, async () => {
      const rows = Array.from({ length: 5_000 }, (_, i) => ({ station_id: `P${i}`, name: 'x' }));
      const child = spawn(process.execPath, [program, 'import', 'check', '--source', 'own'], {
        env,
      });
      let stderr = '';
      child.stderr.on('data', (data: Buffer) => (stderr += data.toString()));
      // Like "| head": reads the beginning, then closes.
      child.stdout.once('data', () => child.stdout.destroy());
      const status = new Promise((done) => child.on('close', done));
      child.stdin.end(csvFile([row(dated), ...rows]));
      expect([await status, stderr]).toEqual([0, '']);
    });
  });

  test(
    'N1: when the last step of saving fails, nothing is saved and it does not say applied',
    { timeout: 90_000 },
    async () => {
      await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
      const bytes = csvFile([row(dated)]);
      const { stdout } = evmarg(bytes, 'check', '--source', 'own');
      const plan = /Plan code: (\S+)/.exec(stdout)![1]!;
      await pool.query(`CREATE FUNCTION qa_fail() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'qa'; END $$`);
      try {
        await pool.query(`CREATE CONSTRAINT TRIGGER qa_fail AFTER INSERT ON station
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION qa_fail()`);
        const result = evmarg(bytes, ...applying, plan);
        expect(result.status).toBe(4);
        expect(result.stdout + result.stderr).not.toMatch(/was applied|IMPORT APPLIED/);
        expect(await station('D1')).toBeUndefined();
        expect((await runs()).at(-1)).toMatchObject({ outcome: 'failed' });
      } finally {
        await pool.query('DROP FUNCTION qa_fail() CASCADE');
      }
    },
  );

  test('a file above 5 MB: exit code 2, nothing changed', { timeout: 60_000 }, async () => {
    await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
    const before = [await stations(), await runs()];
    const big = Buffer.concat([csvFile([row(dated)]), Buffer.alloc(5 * 1024 * 1024, 'a')]);
    const result = evmarg(big, ...applying, 'x');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('larger than 5 MB');
    expect([await stations(), await runs()]).toEqual(before);
  });

  test(
    'killed half way: nothing is saved, and the next import works',
    { timeout: 120_000 },
    async () => {
      await pool.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
      const bytes = csvFile(many(1_500, dated));
      const plan = /Plan code: (\S+)/.exec(evmarg(bytes, 'check', '--source', 'own').stdout)![1]!;
      const before = await stations();
      const child = spawn(process.execPath, [program, 'import', ...applying, plan], { env });
      const ended = new Promise((done) => child.on('exit', done));
      child.stdin.end(bytes);
      // Wait until it has written some stations: its transaction then holds locks on the table.
      const writing = `SELECT 1 FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
      WHERE c.relname = 'connector' AND l.mode = 'RowExclusiveLock'`;
      for (let i = 0; i < 1_200 && !(await pool.query(writing)).rowCount; i += 1) {
        await new Promise((next) => setTimeout(next, 25));
      }
      expect((await pool.query(writing)).rowCount).toBeGreaterThan(0);
      child.kill('SIGKILL');
      await ended;
      expect(await stations()).toEqual(before);
      const again = evmarg(bytes, ...applying, plan, '--json');
      expect(again.status).toBe(0);
      expect(JSON.parse(again.stdout)).toMatchObject({ counts: { added: 1_500 } });
    },
  );
});

describe('the example rows', () => {
  const example = readFileSync(
    resolve(import.meta.dirname, '../../data/templates/stations-example.csv'),
  );

  test('with real areas and staff, none can be imported', async () => {
    // As on the live site: no test state, but the areas of data/geo and codes such as C1.
    const file = resolve(import.meta.dirname, '../../data/geo/areas.geojson');
    const { features } = JSON.parse(readFileSync(file, 'utf8')) as {
      features: { geometry: Boundary; properties: Record<string, string> }[];
    };
    const area = features.find(({ properties }) => properties.kind === 'area')!;
    const live = createPool(testDatabaseUrl());
    try {
      await pool.query(`TRUNCATE station, station_record, connector, station_check, area, state,
        staff, audit_log, duplicate_decision, import_run, network, network_alias CASCADE`);
      await inTransaction(live, async (client) => {
        const who = { staffId: null, reason: 'QA' };
        const { geometry } = area;
        await saveState(client, who, { slug: 'gujarat', name: 'Gujarat', boundary: geometry });
        await saveArea(client, who, {
          slug: 'real',
          name: area.properties.name!,
          state: 'gujarat',
          type: 'city',
          boundary: geometry,
          roadLine: null,
          reference: { name: 'x', lat: 22, lon: 73 },
        });
        await client.query("INSERT INTO staff (code, name) VALUES ('C1', 'x'), ('R1', 'y')");
      });
      const { report, planCode } = await check(example);
      expect(planCode).toBeNull();
      expect(report.rejected.map(({ id }) => id)).toEqual(['TEST-0001', 'TEST-0002', 'TEST-0003']);
      const reasons = report.rejected.map((item) => item.reasons.join('; '));
      for (const reason of reasons) {
        expect(reason).toContain('in no area that we hold');
        expect(reason).toContain('collector is not a code in our staff list');
      }
    } finally {
      await live.end();
    }
  });
});

function quoted(line: string): string {
  const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.slice(0, columns.length);
  return cells
    .map((cell) => cell.replace(/,$/, ''))
    .map((cell) => (cell.startsWith('"') ? cell : `"${cell}"`))
    .join(',');
}
