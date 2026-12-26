// The files of data/templates/ hold the same names as the program and the database.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { choices, columns, networkNotKnown } from './columns.ts';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

interface Rule {
  list?: number;
  /** The rows of the Lists tab that it offers. */
  listRows?: string;
  date?: true;
  allowInvalid: boolean;
}

const letters = (column: number): string =>
  column > 26
    ? letters(Math.floor((column - 1) / 26)) + letters(((column - 1) % 26) + 1)
    : String.fromCharCode(64 + column);

/** A Google Sheet that only writes down what the script does to it. */
function fakeSheet() {
  type Tab = {
    values: Map<string, unknown>;
    rules: Record<number, Rule>;
    dates: number[];
    protectedColumns: number[];
    /** First and last row of each protected range, rule and format, by what it is. */
    rows: Record<string, Set<string>>;
    size: [number, number];
  };
  const tabs: Record<string, Tab> = {};
  const protection = (tab: Tab, column: number) => {
    tab.protectedColumns.push(column);
    const self = {
      setDescription: () => self,
      getEditors: () => ['someone'],
      removeEditors: () => self,
      canDomainEdit: () => true,
      setDomainEdit: () => self,
    };
    return self;
  };
  /** Takes (row, column, rows) or a column from row 2 down, such as "AS2:AS". */
  const place = (tab: Tab, at: number | string, column = 1, height = 1) => {
    if (typeof at === 'number') return { r: at, c: column, last: String(at + height - 1) };
    const [, from, to] = /^([A-Z]+)2:([A-Z]+)$/.exec(at)!;
    expect(from).toBe(to);
    const c = Array.from({ length: tab.size[1] }, (_, i) => letters(i + 1)).indexOf(to!) + 1;
    expect(c).toBeGreaterThan(0);
    return { r: 2, c, last: 'end' };
  };
  const range = (tab: Tab, ...at: [number | string, number?, number?]) => {
    const { r, c, last } = place(tab, ...at);
    const note = (what: string) => (tab.rows[what] ??= new Set()).add(`${r} to ${last}`);
    return {
      column: c,
      rows: `${r} to ${last}`,
      getA1Notation: () => `${letters(c)}${r}`,
      setValue: (value: unknown) => tab.values.set(`${r},${c}`, value),
      setValues: ([line]: unknown[][]) =>
        line!.forEach((value, i) => tab.values.set(`${r},${c + i}`, value)),
      setNumberFormat: (format: string) => {
        note(format);
        if (format === 'yyyy-mm-dd') tab.dates.push(c);
      },
      setDataValidation: (rule: Rule) => {
        note('rule');
        tab.rules[c] = rule;
      },
      protect: () => {
        note(r === 1 ? 'names' : 'protected');
        return protection(tab, r === 1 ? 0 : c);
      },
    };
  };
  const sheet = (tab: Tab) => ({
    getRange: (...at: [number | string, number?, number?]) => range(tab, ...at),
    protect: () => protection(tab, -1),
    setFrozenRows: () => undefined,
    getMaxRows: () => tab.size[0],
    getMaxColumns: () => tab.size[1],
    insertRowsAfter: (_: number, n: number) => (tab.size[0] += n),
    deleteRows: (_: number, n: number) => (tab.size[0] -= n),
    insertColumnsAfter: (_: number, n: number) => (tab.size[1] += n),
    deleteColumns: (_: number, n: number) => (tab.size[1] -= n),
  });
  const settings: Record<string, string> = {};
  const app = {
    getActiveSpreadsheet: () => ({
      setSpreadsheetLocale: (locale: string) => (settings.locale = locale),
      setSpreadsheetTimeZone: (zone: string) => (settings.timeZone = zone),
      getSheetByName: (name: string) => tabs[name] ?? null,
      insertSheet: (name: string) =>
        sheet(
          (tabs[name] = {
            values: new Map(),
            rules: {},
            dates: [],
            protectedColumns: [],
            rows: {},
            size: [1000, 26],
          }),
        ),
    }),
    newDataValidation: () => {
      const rule: Rule = { allowInvalid: true };
      const self = {
        setAllowInvalid: (allow: boolean) => ((rule.allowInvalid = allow), self),
        requireValueInRange: ({ column, rows }: { column: number; rows: string }) => {
          rule.list = column;
          rule.listRows = rows;
          return self;
        },
        requireDate: () => ((rule.date = true), self),
        build: () => rule,
      };
      return self;
    },
  };
  return { app, tabs, settings };
}

const { app, tabs, settings } = fakeSheet();
const context: Record<string, unknown> & { LISTS?: Record<string, string[]> } = {
  SpreadsheetApp: app,
};
const script = read('data/templates/set-up-sheet.gs');
runInNewContext(`${script}\nsetUpSheet();`, context);
const lists = JSON.parse(JSON.stringify(context.LISTS)) as Record<string, string[]>;
const firstRow = (path: string) => read(path).split('\n')[0]!.split(',');

test('the sheet and both files have exactly the columns of the import', () => {
  const made = columns.map((_, index) => tabs.Stations!.values.get(`1,${index + 1}`));
  expect(made).toEqual(columns);
  expect(tabs.Stations!.size[1]).toBe(columns.length);
  expect(firstRow('data/templates/stations.csv')).toEqual(columns);
  expect(firstRow('data/templates/stations-example.csv')).toEqual(columns);
});

test('the lists hold what the import accepts (AC-80)', () => {
  expect(lists).toMatchObject(
    Object.fromEntries(Object.entries(choices).map(([name, list]) => [name, Object.keys(list)])),
  );
  expect(lists.network).toEqual([networkNotKnown]);
  const migration = read('api/migrations/3_sources_networks_connectors.sql');
  const rows = migration.split('INSERT INTO connector_type')[1]!.split(';')[0]!;
  const labels = [...rows.matchAll(/^ {2}\('[A-Z0-9_]+', '([^']+)'/gm)].map(([, label]) => label);
  expect(lists.connector_type).toEqual(labels);
});

// The other way round is not asked: the boundary of the city area is still missing in that file.
test('every area of data/geo can be chosen', () => {
  const { features } = JSON.parse(read('data/geo/areas.geojson')) as {
    features: { properties: { kind: string; name: string } }[];
  };
  const areas = features.filter(({ properties }) => properties.kind === 'area');
  expect(areas.length).toBeGreaterThan(0);
  for (const { properties } of areas) expect(lists.area).toContain(properties.name);
});

test('fixed-choice columns accept only their list, and dates only dates (AC-80)', () => {
  const { rules, dates, protectedColumns } = tabs.Stations!;
  const listNames = Object.keys(lists);
  const limited = Object.fromEntries(
    Object.entries(rules).map(([column, { list, date, allowInvalid }]) => {
      expect(allowInvalid).toBe(false);
      return [columns[Number(column) - 1], date ? 'date' : listNames[list! - 1]];
    }),
  );
  const same = ['state', 'area', 'direction', 'network', 'status', 'access', 'vehicles_served'];
  expect(limited).toEqual({
    ...Object.fromEntries([...same, 'how_checked', 'source'].map((name) => [name, name])),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`connector_${n}_type`, 'connector_type'])),
    collector: 'staff_code',
    reviewer: 'staff_code',
    price_seen_on: 'date',
    checked_on: 'date',
    reviewed_on: 'date',
  });
  expect(dates).toHaveLength(3);
  const names = protectedColumns.map((column) => columns[column - 1] ?? 'column names');
  expect(names.sort()).toEqual(
    ['column names', 'reviewer', 'reviewed_on', 'duplicate_of', 'separate_from'].sort(),
  );
});

test('the rules, formats and protection cover every row below the names', () => {
  for (const name of ['Stations', 'Network contacts']) {
    const { rows, rules, size } = tabs[name]!;
    expect(size[0]).toBe(1000);
    expect([...rows['@']!]).toEqual(['1 to 1000']);
    expect([...rows.rule!]).toEqual(['2 to 1000']);
    expect([...rows['yyyy-mm-dd']!]).toEqual(['2 to 1000']);
    expect([...rows.names!]).toEqual(['1 to 1']);
    const lists = Object.values(rules).flatMap(({ listRows }) => listRows ?? []);
    expect(new Set(lists)).toEqual(new Set(['2 to 1000']));
  }
  expect([...tabs.Stations!.rows.protected!]).toEqual(['2 to end']);
});

test('the sheet reads dates as they are written in India', () => {
  expect(settings).toEqual({ locale: 'en_IN', timeZone: 'Asia/Kolkata' });
});

// Google runs the first function of the file unless another one is chosen, and hides names with _.
test('only setUpSheet can be run by hand', () => {
  const [first, ...others] = [...script.matchAll(/^function (\w+)/gm)].map(([, name]) => name!);
  expect(first).toBe('setUpSheet');
  expect(others.length).toBeGreaterThan(0);
  expect(others.filter((name) => !name.endsWith('_'))).toEqual([]);
});

test('a sheet that already has the tabs is not touched, and the message says what to do', () => {
  const before = JSON.stringify(tabs);
  const again = () => runInNewContext('setUpSheet()', context);
  expect(again).toThrow(/already a tab "Stations".*Start again in a new, empty Google Sheet/);
  expect(JSON.stringify(tabs)).toBe(before);
});

test('the README explains every column', () => {
  const text = read('data/templates/README.md');
  const single = columns.filter((column) => !/^connector_[2-6]/.test(column));
  expect(single.filter((column) => !text.includes(`\`${column}\``))).toEqual([]);
});
