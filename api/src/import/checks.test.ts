import { describe, expect, test, vi } from 'vitest';
import type { State } from '../domain/areas.ts';
import { isDate } from '../domain/dates.ts';
import { checkRow, typeKeys, type Known } from './check-row.ts';
import { columns, type Column } from './columns.ts';
import { nearPairs } from './duplicates.ts';
import { print } from './index.ts';
import { maxFileBytes, readAll, readStationFile } from './read-csv.ts';
import { emptyReport, reportText, type Report } from './report.ts';
import { csvFile, row, today, type Row } from './testing.ts';
import { csvLine, mayBePersonal, noteProblem, printable, textProblem, tidy } from './text.ts';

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
const area = (
  id: number,
  name: string,
  type: 'city' | 'highway',
  south: number,
  north: number,
) => ({
  id,
  slug: name.toLowerCase().replace(' ', '-'),
  type,
  name,
  status: 'partly_covered' as const,
  verifiedOn: null,
  boundary: box(south, north),
  reference: { name: 'Centre', lat: 0, lon: 0 },
});
const states: State[] = [
  {
    id: 1,
    slug: 'test-state',
    name: 'Test State',
    boundary: box(-2, 0.8),
    areas: [
      area(1, 'Test City', 'city', -0.05, 0.25),
      // They overlap from 0.24 to 0.25.
      area(2, 'Test Highway', 'highway', 0.24, 0.45),
    ],
  },
];
const types = [
  { code: 'CCS2', label: 'CCS2' },
  { code: 'TYPE_2', label: 'Type 2' },
  { code: 'BHARAT_DC_001', label: 'Bharat DC-001 (GB/T)' },
  { code: 'OTHER', label: 'Other' },
];
const known: Known = {
  today,
  source: { code: 'own', name: 'EVMarg station list', own: true, licenceName: null },
  states,
  connectorTypes: new Map(types.flatMap((type) => typeKeys(type).map((key) => [key, type.code]))),
  networks: new Map([['n1', 'n1']]),
  staff: new Map([
    ['TEST-C1', null],
    ['TEST-R1', null],
    ['TEST-X1', new Date('2026-12-10T00:00:00Z')],
  ]),
};
const f1: Known = {
  ...known,
  source: { code: 'f1', name: 'F1', own: false, licenceName: 'Test Licence' },
};

const check = (changes: Row = {}, against = known) => {
  const file = readStationFile(csvFile([row(changes)]));
  return checkRow(file.rows[0]!, against);
};

describe('a row of our own list', () => {
  test('a valid row gives a station', () => {
    const { problems, remarks, record } = check();
    expect({ problems, remarks }).toEqual({ problems: [], remarks: [] });
    expect(record).toMatchObject({
      id: 'D1',
      sourceRef: 'D1',
      area: 'test-city',
      lat: 0.1,
      lon: 0,
      network: 'n1',
      status: 'operational',
      access: 'open',
      confirmedOn: '2026-12-20',
      connectors: [{ type: 'CCS2', typeAsSupplied: null, powerKw: 60, quantity: 2 }],
      check: { method: 'in_person', collector: 'TEST-C1', reviewer: 'TEST-R1' },
    });
  });

  // AC-81. V1 and V3 are among them.
  test.each<Column>([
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
  ])('without %s it is rejected, and the field is named', (column) => {
    const { problems, record } = check({ [column]: ' ' });
    expect(problems).toContain(`${column} is missing`);
    expect(record).toBeNull();
  });

  test('without any connector it is rejected', () => {
    const none = { connector_1_type: '', connector_1_quantity: '', connector_1_power_kw: '' };
    expect(check(none).problems).toEqual([
      'connector_1_type is missing. A station needs at least one connector',
    ]);
  });

  test.each<[string, Row, string]>([
    ['V2 one person', { reviewer: 'TEST-C1' }, 'reviewer must be a different person'],
    ['V4 by phone', { how_checked: 'By phone' }, 'how_checked is "By phone"'],
    ['V7 in no area', { latitude: '0.6000' }, 'latitude and longitude are in no area'],
    ['another area', { area: 'Test Highway' }, 'area does not fit the position'],
    ['another state', { state: 'Gujarat' }, 'state does not fit the position'],
    ['a comma as point', { latitude: '0,1' }, 'latitude must be a number'],
    ['an exponent', { latitude: '1e-1' }, 'latitude must be a number'],
    ['beyond the pole', { latitude: '90.1' }, 'latitude must be a number'],
    ['a poor position', { accuracy_m: '21' }, 'accuracy_m is more than 20'],
    ['a blank power', { connector_1_power_kw: ' ' }, 'connector_1_power_kw is missing'],
    ['no power', { connector_1_power_kw: '0' }, 'connector_1_power_kw must be'],
    ['too much power', { connector_1_power_kw: '1000.1' }, 'connector_1_power_kw must be'],
    ['a unit', { connector_1_power_kw: '60 kW' }, 'connector_1_power_kw must be'],
    ['no connectors', { connector_1_quantity: '0' }, 'connector_1_quantity must be'],
    ['half a connector', { connector_1_quantity: '1.5' }, 'connector_1_quantity must be'],
    ['a second one without type', { connector_2_power_kw: '7' }, 'connector_2_type is missing'],
    ['an unknown status', { status: 'Working' }, 'status must be one of: Operational'],
    ['an unknown access', { access: 'Public' }, 'access must be one of: Open to all'],
    ['a check tomorrow', { checked_on: '2026-12-24' }, 'checked_on is in the future'],
    ['a review tomorrow', { reviewed_on: '2026-12-24' }, 'reviewed_on is in the future'],
    [
      'a price from tomorrow',
      { price: 'Rs 1', price_seen_on: '2026-12-24' },
      'price_seen_on is in the future',
    ],
    ['a price without a date', { price: 'Rs 1' }, 'price_seen_on is missing'],
    ['a date without a price', { price_seen_on: '2026-12-01' }, 'price is missing'],
    ['a day that does not exist', { checked_on: '2026-02-30' }, 'checked_on must be a date'],
    ['a check in the year 0000', { checked_on: '0000-12-20' }, 'checked_on must be a date'],
    [
      'a price from the year 0000',
      { price: 'Rs 1', price_seen_on: '0000-01-01' },
      'price_seen_on must be a date',
    ],
    ['day first', { checked_on: '20/12/2026' }, 'checked_on must be a date'],
    ['a review before the check', { reviewed_on: '2026-12-19' }, 'reviewed_on is before'],
    ['an unknown collector', { collector: 'Asha' }, 'collector is not a code'],
    ['a reviewer who had left', { reviewer: 'TEST-X1' }, 'reviewer had already left'],
    ['a mixed source', { source: 'Operator permission' }, 'source does not fit how_checked'],
    ['a short PIN code', { pin_code: '38001' }, 'pin_code must be 6 digits'],
    ['a formula', { name: '=1+1' }, 'name starts with ='],
    ['an error of the sheet', { address: '#REF!' }, 'address holds an error message'],
    ['a hidden character', { name: 'Test \u202edne' }, 'name has a hidden'],
    ['lost letters', { address: 'Plot \ufffd' }, 'address has a hidden'],
    ['a long name', { name: 'x'.repeat(151) }, 'name is longer than 150'],
    ['a wrong ID', { station_id: 'GJ 1' }, 'station_id must be'],
    ['a phone number as ID', { station_id: '9876543210' }, 'station_id has 7 or more digits'],
    ['one with hyphens', { station_id: 'GJ-98765-43210' }, 'station_id has 7 or more digits'],
    ['a staff code as ID', { station_id: 'TEST-C1' }, 'station_id is a staff code'],
    ['only signs as network', { network: '...' }, 'network must be a name'],
    ['a duplicate of itself', { duplicate_of: 'D1' }, 'duplicate_of names the station itself'],
    ['towards without direction', { towards: 'Test City' }, 'towards names a place'],
  ])('rejected: %s', (_, changes, problem) => {
    const { problems, record } = check(changes);
    expect(problems.join('\n')).toContain(problem);
    expect(record).toBeNull();
  });

  test('a check or price before 2020-01-01 is rejected, and that day is accepted (BR-7)', () => {
    const early = 'is before 2020-01-01, the earliest date that we accept';
    const checked = (day: string) => check({ checked_on: day, reviewed_on: '2020-01-02' });
    const priced = (day: string) => check({ price: 'Rs 1', price_seen_on: day });

    expect(checked('2019-12-31')).toMatchObject({
      problems: [`checked_on ${early}`],
      record: null,
    });
    expect(priced('2019-12-31')).toMatchObject({
      problems: [`price_seen_on ${early}`],
      record: null,
    });
    for (const day of ['2020-01-01', '2020-01-02']) {
      expect(checked(day)).toMatchObject({ problems: [], record: { confirmedOn: day } });
      expect(priced(day)).toMatchObject({ problems: [], record: { priceSeenOn: day } });
    }
    const both = { checked_on: '1999-01-01', price: 'Rs 1', price_seen_on: '1999-01-01' };
    expect(check(both).problems).toHaveLength(2);
  });

  test('no reason repeats what a cell holds', () => {
    const wrong = Object.fromEntries(columns.map((column) => [column, 'SECRET+91 98765']));
    const { problems, id } = check(wrong);
    expect(problems.length).toBeGreaterThan(15);
    expect(id).toBeNull();
    expect(JSON.stringify(problems)).not.toMatch(/SECRET|98765/);
  });

  test('on a highway it needs the road and direction (V15)', () => {
    const highway = { latitude: '0.3000', area: 'Test Highway' };
    expect(check(highway).problems).toEqual(['road is missing', 'direction is missing']);
    const towards = { ...highway, road: 'NH-T', direction: 'towards' };
    expect(check(towards).problems).toEqual(['towards is missing']);
    const { record } = check({ ...highway, road: 'NH-T', direction: 'not known' });
    expect(record).toMatchObject({ area: 'test-highway', direction: 'unknown', towards: null });
  });

  test('where areas overlap, the city wins and the sheet may name either (BR-19)', () => {
    const { record, remarks } = check({ latitude: '0.2450', area: 'Test Highway' });
    expect(record!.area).toBe('test-city');
    expect(remarks).toEqual(['area is saved as Test City, because two areas overlap here']);
  });

  test('swapped coordinates are pointed out', () => {
    expect(check({ latitude: '0.0400', longitude: '0.2000' }).problems[0]).toContain('swapped');
  });

  test('by the operator it needs the permission, and no phone accuracy (BR-18)', () => {
    const operator = {
      how_checked: 'By the operator',
      source: 'Operator permission',
      accuracy_m: '',
    };
    expect(check(operator).problems.join()).toContain('permission_ref is missing');
    const { record } = check({ ...operator, permission_ref: 'P1' });
    expect(record!.check).toMatchObject({ method: 'operator', permissionRef: 'P1' });
  });

  test('power "not known" is accepted, and a blank is not (V5, section 8.4)', () => {
    expect(check({ connector_1_power_kw: 'Not known' })).toMatchObject({
      record: { connectors: [{ powerKw: null }] },
      blankPower: [],
    });
    expect(check({ connector_1_power_kw: '1000' }).problems).toEqual([]);
    const second = { connector_2_type: 'Type 2', connector_2_quantity: '1' };
    expect(check(second).problems).toEqual([
      'connector_2_power_kw is missing. Write the number from the label, or "not known"',
    ]);
    expect(check({ ...second, connector_2_power_kw: 'not known' }).problems).toEqual([]);
  });

  // The sheet offers them only for collector and reviewer. The report is kept longer than names may be.
  test.each<Column>([
    'name',
    'address',
    'road',
    'network',
    'operator',
    'connector_1_type',
    'opening_hours',
    'price',
    'printed_number',
    'licence',
    'permission_ref',
    'evidence_ref',
  ])('a staff code in %s is rejected and not repeated', (column) => {
    for (const code of ['TEST-C1', 'test-r1', 'TEST-X1']) {
      const result = check({ price: 'Rs 1', price_seen_on: '2026-12-01', [column]: code });
      expect(result.problems.join()).toContain(`${column} is a staff code`);
      expect(JSON.stringify(result)).not.toContain(code);
    }
    expect(check({ [column]: 'Near TEST-C10' }).problems.join()).not.toContain('staff code');
  });

  test('a finding note that is only a staff code is left out', () => {
    const { record, noteLeftOut } = check({ finding_note: 'test-c1' });
    expect(record!.findingNote).toBeNull();
    expect(noteLeftOut).toContain('is a staff code');
  });

  test.each<Column>(['name', 'address', 'network', 'evidence_ref'])(
    '%s with only characters that cannot be seen is missing',
    (column) => {
      for (const cell of ['\u200d', ' \u200c ', '\u3164', '\ufe0f', '\u2800']) {
        expect(check({ [column]: cell }).problems).toContain(`${column} is missing`);
      }
    },
  );

  test('joiners between digits do not hide a number in a note', () => {
    for (const joiner of ['\u200d', '\u200c', '\u200d\u200d', '\u3164', ' \u200d-', '\u2800']) {
      const { record, noteLeftOut } = check({ finding_note: `Call 98765${joiner}43210` });
      expect(record!.findingNote).toBeNull();
      expect(noteLeftOut).toContain('7 or more digits');
    }
  });

  test('an unknown connector is saved as Other and listed (BR-3)', () => {
    const { record, otherTypes } = check({ connector_1_type: 'Round plug' });
    expect(record!.connectors[0]).toMatchObject({ type: 'OTHER', typeAsSupplied: 'Round plug' });
    expect(otherTypes).toEqual(['Round plug']);
    expect(check({ connector_1_type: 'type-2' }).record!.connectors[0]!.type).toBe('TYPE_2');
    const bharat = check({ connector_1_type: 'Bharat DC-001' });
    expect(bharat.record!.connectors[0]!.type).toBe('BHARAT_DC_001');
  });

  test('a network can be not known or new', () => {
    expect(check({ network: 'Network not known' })).toMatchObject({
      record: { network: null, networkAsSupplied: null },
      newNetwork: null,
    });
    expect(check({ network: 'New  Net' })).toMatchObject({
      record: { networkAsSupplied: 'New Net' },
      newNetwork: 'New Net',
    });
  });

  test('a person who left can still stand in an older row', () => {
    const old = { checked_on: '2026-12-01', reviewed_on: '2026-12-02', reviewer: 'TEST-X1' };
    expect(check(old).problems).toEqual([]);
  });

  test('a row with only an ID is not filled in yet', () => {
    const only = Object.fromEntries(columns.map((column) => [column, '']));
    expect(check({ ...only, station_id: 'D9' })).toMatchObject({ notFilledIn: true, problems: [] });
  });
});

describe('a row from an outside source', () => {
  const outside = { source: 'F1', licence: 'Test Licence' };

  test('it may have a long number as its ID', () => {
    expect(check({ ...outside, station_id: '12345678' }, f1).problems).toEqual([]);
  });

  test('a blank power is accepted and listed (BR-7)', () => {
    expect(check({ ...outside, connector_1_power_kw: '' }, f1)).toMatchObject({
      problems: [],
      record: { connectors: [{ powerKw: null }] },
      blankPower: ['connector_1'],
    });
  });

  test('it needs no check, and keeps no person and no note', () => {
    const { record, noteLeftOut, problems } = check({ ...outside, finding_note: 'Gate 2' }, f1);
    expect(problems).toEqual([]);
    expect(record).toMatchObject({ check: null, findingNote: null, confirmedOn: '2026-12-20' });
    expect(noteLeftOut).toContain('outside source');
  });

  test('the earliest date is only for our own list (BR-7)', () => {
    const old = { checked_on: '2019-12-31', price: 'Rs 1', price_seen_on: '2019-12-31' };
    expect(check({ ...outside, ...old }, f1)).toMatchObject({
      problems: [],
      record: { confirmedOn: '2019-12-31', priceSeenOn: '2019-12-31' },
    });
  });

  test('a row for another source, or under another licence, is rejected', () => {
    expect(check({}, f1).problems).toEqual([
      'source must be F1, because this import is for that source',
      'licence must be Test Licence. We may not use records under other terms',
    ]);
  });
});

describe('finding notes (AC-116, BR-23)', () => {
  test.each([
    ['x'.repeat(120), null], // D5
    ['\u0a97'.repeat(120), null],
    ['x'.repeat(121), 'longer than 120'], // D6
    ['Call the guard on 00000 00000', '7 or more digits'], // D7
    ['Write to guard@site.example', 'email'], // D8
    ['Write to guard @ site.example', 'email'],
    ['Write to guard\uff20site.example', 'email'],
    ['Call 98-76-543', '7 or more digits'],
    ['Call 98\u201176\u00a0543', '7 or more digits'],
    ['Call \u0ae7\u0ae8\u0ae9\u0aea\u0aeb\u0aec\u0aed', '7 or more digits'],
    ['Call 98765\u200b43', 'hidden'],
    ['Call 987654', null],
    ['Bay 12, 34, 56, 78', null],
    ['Basement 2, ask security', null],
  ])('%s', (note, expected) => {
    const problem = noteProblem(note);
    if (expected === null) expect(problem).toBeNull();
    else expect(problem).toContain(expected);
  });

  test('the station is accepted without the note, and the reason does not repeat it', () => {
    const { record, noteLeftOut } = check({ finding_note: 'Call 98765 43210' });
    expect(record!.findingNote).toBeNull();
    expect(noteLeftOut).not.toContain('98765');
  });

  test('what may be personal is pointed out', () => {
    expect(mayBePersonal('Call 98765.43210')).toBe(true);
    expect(mayBePersonal('Behind GJ 01 AB 1234')).toBe(true);
    expect(mayBePersonal('Plot 12, Sector 21, 380015')).toBe(false);
    expect(check({ opening_hours: 'Call (98765) 43210' }).remarks[0]).toContain('opening_hours');
  });
});

describe('text', () => {
  test('line breaks, tabs and spaces become one space', () => {
    expect(tidy(' a\r\n b\t\u00a0c ')).toBe('a b c');
  });

  test('a joiner stays only after a letter that can need it', () => {
    const word = '\u0a95\u0acd\u200d\u0ab7';
    expect(tidy(word)).toBe(word);
    expect(tidy('\u0915\u094d\u200c\u0937')).toBe('\u0915\u094d\u200c\u0937');
    expect(tidy('Ta\u200dta \u200c9\u200d8 \u0ae7\u200d\u0ae8')).toBe('Tata 98 \u0ae7\u0ae8');
  });

  test.each(['=1', '+1', '-1', '@a', '\uff1d1', '#N/A', 'a\u0007', 'a\u2028b', '\ufeffa'])(
    '%j is refused',
    (text) => expect(textProblem(tidy(text), 100)).not.toBeNull(),
  );

  test.each(['Gate 2 - left', '\u0a95\u0acd\u200d\u0ab7', '#2 Mall', 'Rs 18/unit'])(
    '%j is accepted',
    (text) => expect(textProblem(tidy(text), 100)).toBeNull(),
  );

  test('the screen gets no control codes', () => {
    expect(printable('a\u001b[2J')).toBe('a?[2J');
    expect(printable('abcdef', 3)).toBe('abc...');
  });

  test('a CSV line cannot run a formula', () => {
    expect(csvLine(['=1+1', ' +1', '\t=1', 'a,"b"', -1, null])).toBe(
      `'=1+1,' +1,'\t=1,"a,""b""",-1,\r\n`,
    );
  });

  test.each(['2026-12-23', '2028-02-29'])('%s is a date', (text) =>
    expect(isDate(text)).toBe(true),
  );
  test.each([
    '0000-12-20',
    '2026-02-29',
    '2026-1-1',
    '1/1/2027',
    '2026-12-23T00:00',
    'infinity',
    '٢٠٢٦-12-23',
  ])('%s is not a date', (text) => expect(isDate(text)).toBe(false));
});

describe('the file', () => {
  const read = (text: string | Uint8Array) =>
    readStationFile(typeof text === 'string' ? Buffer.from(text) : text);
  const good = csvFile([row(), row({ station_id: 'D2', address: 'Plot 2,\r\n"Test" Road' })]);

  test('a byte order mark, any line ending and any order of columns are fine', () => {
    const expected = read(good).rows;
    expect(expected.map(({ row: n, cells }) => [n, cells.station_id])).toEqual([
      [2, 'D1'],
      [3, 'D2'],
    ]);
    expect(expected[1]!.cells.address).toBe('Plot 2, "Test" Road');
    const text = good.toString();
    expect(read(`\ufeff${text}`).rows).toEqual(expected);
    expect(read(text.replaceAll('\r\n', '\n')).rows).toEqual(expected);
    expect(read(text.replaceAll('\r\n', '\r')).rows).toEqual(expected);
    expect(read(text.trimEnd()).rows).toEqual(expected);
    const mixed = [...columns].reverse();
    expect(read(csvFile([row()], mixed)).rows[0]).toEqual(expected[0]);
  });

  test('empty rows are skipped, and the row numbers stay those of the sheet', () => {
    expect(read(csvFile([{}, row(), {}])).rows.map(({ row: n }) => n)).toEqual([3]);
  });

  test.each<[string, string | Uint8Array, string]>([
    ['nothing', '', 'empty'],
    ['only column names', csvFile([]), 'no stations'],
    ['another file', 'a,b\n1,2\n', 'does not hold our column names'],
    ['semicolons', good.toString().replaceAll(',', ';'), 'does not hold our column names'],
    ['a missing column', csvFile([row()], columns.slice(1)), 'missing: "station_id"'],
    ['a column twice', csvFile([row()], [...columns, 'name']), 'twice: "name"'],
    ['an unknown column', csvFile([row()], [...columns, 'Phone']), 'not ours: "Phone"'],
    ['a row cut off', `${good.toString()}D3,Test State`, 'row 4'],
    [
      'a cut inside quotes',
      good
        .toString()
        .slice(0, -40)
        .replace(/"[^"]*$/, '"x'),
      'damaged',
    ],
    ['another encoding', Buffer.from([0x73, 0xe9, 0x2c]), 'not UTF-8'],
    ['UTF-16', Buffer.from('\ufeffstation_id', 'utf16le'), 'not UTF-8'],
    ['an Excel file', Buffer.from('PK\u0003\u0004'), 'Excel'],
    ['empty bytes', 'station_id\0', 'empty bytes'],
    ['too much', Buffer.alloc(maxFileBytes + 1, 'a'), 'larger than'],
    ['too many rows', `${columns.join()}\n${`D1${','.repeat(51)}\n`.repeat(10_001)}`, '10000 rows'],
  ])('refused: %s', (_, file, message) => {
    expect(() => read(file)).toThrow(message);
  });

  // 200,000 empty lines took 2 minutes when all of them were read.
  test('a file of empty lines is refused quickly', () => {
    const started = performance.now();
    expect(() => read(`${columns.join()}\n${'\n'.repeat(1_000_000)}`)).toThrow('10000 rows');
    expect(performance.now() - started).toBeLessThan(25_000);
  });

  test('10,000 rows are read, also when some are empty', () => {
    const rows = `D1${','.repeat(51)}\n${','.repeat(51)}\n`.repeat(5_000);
    expect(read(`${columns.join()}\n${rows}`).rows).toHaveLength(5_000);
  });

  test('a stream that is too large is not read to its end', async () => {
    let parts = 0;
    async function* endless() {
      for (;;) {
        parts += 1;
        yield Buffer.alloc(1024 * 1024);
      }
    }
    await expect(readAll(endless())).rejects.toThrow('larger than');
    expect(parts).toBe(6);
  });
});

describe('stations close to each other (AC-78)', () => {
  const at = (id: string, metres: number, network: string | null) => ({
    id,
    lat: metres / 111_194.93,
    lon: 0,
    network,
  });

  test('within 50 m of the same or an unknown network', () => {
    const pairs = nearPairs([
      at('A', 0, 'n1'),
      at('B', 49.9, 'n1'),
      at('C', 100.1, 'n1'),
      at('D', 10, 'n2'),
      at('E', 20, null),
    ]);
    expect(pairs.map(({ ids, sameNetwork }) => [ids.join(), sameNetwork])).toEqual([
      ['A,B', true],
      ['A,E', false],
      ['B,E', false],
      ['D,E', false],
    ]);
  });

  test('thousands in one place are a damaged file', () => {
    const many = Array.from({ length: 200 }, (_, i) => at(`S${i}`, 0, 'n1'));
    expect(() => nearPairs(many)).toThrow('positions look wrong');
  });
});

describe('the printed report', () => {
  const report: Report = {
    ...emptyReport({ source: 'own', kind: 'import', startedAt: '', fileSha256: '' }),
    outcome: 'applied',
  };

  test('has room for 200,000 lines', () => {
    const missing = Array.from({ length: 200_000 }, (_, i) => `P${i}`);
    expect(reportText({ ...report, missing })).toContain('\n  P199999\n');
  });

  test('a report that cannot be shown does not make a saved import look failed', () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = { ...report, missing: null } as unknown as Report;
    try {
      print(broken, null, false);
      expect(told.mock.calls.join()).toContain('The import was applied, but its report could not');
      told.mockClear();
      expect(() => print({ ...broken, outcome: 'refused' }, null, false)).toThrow('failed');
      expect(told).not.toHaveBeenCalled();
    } finally {
      told.mockRestore();
    }
  });
});
