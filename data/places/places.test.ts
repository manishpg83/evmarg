import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseRows, stringify, type Row } from './csv.ts';
import {
  checkSize,
  isChange,
  key,
  kilometres,
  newNames,
  placeRows,
  withAdditions,
} from './rows.ts';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const text = read('places.csv');
const rows = parseRows(text);
const additions = parseRows(read('additions.csv'));
const position = (row: Row) => ({ lat: Number(row.lat), lon: Number(row.lon) });
const newPlaces = additions.filter((row) => !isChange(row));
const wrong = (isWrong: (row: Row) => boolean) => [...rows, ...newPlaces].filter(isWrong);
const spellings = ({ name, alt_names }: Row) => [name, ...alt_names.split('|')].map(key);

describe('places.csv', () => {
  test('holds the places of Gujarat, and every addition', () => {
    expect(rows.length).toBeGreaterThan(3000);
    // Making the list from itself changes nothing, so every addition is in it.
    expect(withAdditions(rows, additions)).toEqual(rows);
  });

  test('is clean UTF-8, composed, with LF line endings', () => {
    const bytes = readFileSync(new URL('places.csv', import.meta.url));
    expect(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)).toBe(text);
    expect(text).toBe(text.normalize('NFC'));
    // No byte order mark, control character, invisible mark, or sign of a wrong conversion.
    expect(text.match(/[^\P{C}\n]|\ufffd|Ã|à[ªº¤¥]/gu)).toBeNull();
    expect(stringify(rows)).toBe(text);
  });

  test('has fields that fit the contract and the place table', () => {
    expect(wrong(({ id }) => !/^[a-z0-9-]{1,60}$/.test(id))).toEqual([]);
    expect(wrong(({ state }) => state !== 'gujarat')).toEqual([]);
    expect(wrong(({ rank }) => !/^[1-5]$/.test(rank))).toEqual([]);
    expect(wrong(({ name, context }) => name === '' || context === '')).toEqual([]);
    // Spreadsheets run a field that starts with one of these.
    expect(wrong((row) => Object.values(row).some((field) => /^[=+\-@\t]/.test(field)))).toEqual(
      [],
    );
  });

  test('has names in Latin letters that can be typed', () => {
    expect(wrong(({ name }) => !/[a-z]/i.test(name) || key(name).length < 3)).toEqual([]);
    expect(wrong(({ name }) => /[^\x20-\x7e\u00c0-\u024f\u2013\u2019]/.test(name))).toEqual([]);
  });

  test('has positions inside the box around Gujarat', () => {
    expect(
      wrong(({ lat, lon }) => !/^\d\d\.\d{5}$/.test(lat) || !/^\d\d\.\d{5}$/.test(lon)),
    ).toEqual([]);
    expect(
      wrong((row) => {
        const { lat, lon } = position(row);
        return lat < 20.1 || lat > 24.75 || lon < 68.1 || lon > 74.5;
      }),
    ).toEqual([]);
  });

  test('holds each place once', () => {
    expect(new Set(rows.map(({ id }) => id)).size).toBe(rows.length);
    const byKey = Map.groupBy(rows, ({ name }) => key(name));
    const repeated = [...byKey.values()].flatMap((same) =>
      same.filter((a, i) =>
        same.slice(i + 1).some((b) => kilometres(position(a), position(b)) < 0.5),
      ),
    );
    expect(repeated).toEqual([]);
  });

  test.each([
    ['Ahmedabad', 23.02, 72.58],
    ['Gandhinagar', 23.22, 72.65],
    ['Vadodara', 22.3, 73.19],
    ['Surat', 21.2, 72.83],
    ['Navrangpura', 23.04, 72.56],
    ['Maninagar', 23.0, 72.61],
    ['Karjan', 22.05, 73.12],
  ])('has %s where it is', (name, lat, lon) => {
    const near = rows.filter(
      (row) => row.name === name && kilometres(position(row), { lat, lon }) < 3,
    );
    expect(near).toHaveLength(1);
  });

  test('names no military or nuclear site, in any spelling', () => {
    const site = /\b(bsf|iaf|army|navy|air ?force|atomic|nuclear)\b/i;
    expect(wrong((row) => site.test(`${row.name}|${row.alt_names}`))).toEqual([]);
  });

  // Without the districts, private people's names would come back.
  test('was made with the districts, and without the smallest entries of Devbhumi Dwaraka', () => {
    expect(rows.filter(({ context }) => context === 'Gujarat').length).toBeLessThanOrEqual(24);
    const there = rows.filter(({ context }) => context === 'Devbhumi Dwaraka district');
    expect(there.length).toBeGreaterThan(150);
    expect(there.filter(({ rank }) => rank === '5')).toEqual([]);
  });

  test.each([
    ['Amdavad', 'Ahmedabad'],
    ['Mehsana', 'Mahesana'],
    ['Baroda', 'Vadodara'],
    ['Juhapura', 'Juhapura'],
  ])('finds "%s" as %s', (typed, name) => {
    const found = rows.filter((row) => spellings(row).includes(key(typed)));
    expect(found.map((row) => row.name)).toEqual([name]);
  });

  test('puts the Navrangpura of Ahmedabad before the village', () => {
    const [first] = rows.filter(({ name }) => name === 'Navrangpura');
    expect(first?.context).toBe('Ahmedabad district');
  });
});

describe('parseRows', () => {
  test.each([
    ['another header', 'id,name\na,b\n'],
    ['a missing field', stringify([]) + 'a,gujarat,B\n'],
    ['open quotes', stringify([]) + '"a,gujarat,B,C,,1,2,3\n'],
  ])('refuses %s', (_, bad) => {
    expect(() => parseRows(bad)).toThrow();
  });

  test('reads back commas and quotes', () => {
    const row: Row = { ...rows[0]!, name: 'A, "B"' };
    expect(parseRows(stringify([row]))).toEqual([row]);
  });
});

describe('placeRows', () => {
  const node = (id: number, place: string, name: string, more = {}, lat = 23, lon = 72) => ({
    type: 'node',
    id,
    lat,
    lon,
    tags: { place, name, ...more },
  });
  const district = (name: string, ...ids: number[]) => [
    { type: 'relation', id: 0, tags: { name } },
    ...ids.map((id) => ({ type: 'node', id })),
  ];
  const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
  const fillers = (count: number) => range(1, count).flatMap((n) => district(`District ${n}`));
  /** An answer as large as a real one. No tested place has these numbers. */
  const enough = [...fillers(33), ...district('Devbhumi Dwaraka', ...range(100_000, 333))];
  const run = (elements: object[], districts: object[] = []) =>
    placeRows({ elements } as never, { elements: [...enough, ...districts] } as never);
  const names = (elements: object[], districts?: object[]) =>
    run(elements, districts).rows.map(({ name }) => name);

  test('prefers the English name and keeps the others', () => {
    const more = { 'name:en': 'Bhuj', 'name:hi': 'भुज', alt_name: 'Bhooj;Bhuj (M)' };
    const [row] = run([node(1, 'town', 'ભુજ', more)], district('Kutch', 1)).rows;
    expect(row).toMatchObject({ id: 'osm-n1', name: 'Bhuj', context: 'Kutch district' });
    expect(row?.alt_names.split('|').sort()).toEqual(['Bhooj', 'भुज', 'ભુજ'].sort());
  });

  test('leaves out what is not a place name', () => {
    expect(
      names([
        node(1, 'locality', 'Lake'),
        node(2, 'village', 'ખરેડા'),
        node(3, 'town', '15882'),
        node(4, 'hamlet', 'addme'),
        node(5, 'neighbourhood', 'BSF Camp'),
        node(6, 'village', 'Khareda ખરેડા'),
        node(7, 'village', 'Sorry'),
        node(8, 'village', 'Some HOSTEL'),
        node(9, 'village', 'Some Tenements & Flats'),
        node(10, 'village', 'SOS Childrens Village'),
        node(11, 'village', 'Plain', { alt_name: 'Army Camp' }),
      ]),
    ).toEqual(['Khareda']);
  });

  test('keeps a locality only when it has a Wikidata entry and is no sight', () => {
    const known = { wikidata: 'Q1' };
    const elements = [
      node(1, 'locality', 'Known', known),
      node(2, 'locality', 'Hills', { ...known, natural: 'peak' }),
      node(3, 'locality', 'Beach', { ...known, tourism: 'attraction' }),
      node(4, 'locality', 'Some Society', { 'addr:street': 'Some Road' }),
      node(5, 'locality', 'Somebody', known),
    ];
    const districts = [...district('Devbhumi Dwaraka', 5), ...district('Ahmedabad', 1, 2, 3, 4)];
    const { rows } = run(elements, districts);
    expect(rows.map(({ name, rank }) => name + rank)).toEqual(['Known5']);
  });

  test('takes census marks off names', () => {
    const elements = [node(1, 'village', 'Aaaa (CT)'), node(2, 'village', 'Bbbb (Cccc) (OG)')];
    expect(names(elements)).toEqual(['Aaaa', 'Bbbb (Cccc)']);
  });

  test('leaves out the smallest entries of Devbhumi Dwaraka only', () => {
    const places = [node(1, 'quarter', 'Somebody'), node(2, 'quarter', 'Manek Chowk')];
    const districts = [...district('Devbhumi Dwaraka', 1), ...district('Ahmedabad', 2)];
    expect(names(places, districts)).toEqual(['Manek Chowk']);
    // On its border too.
    expect(names(places, [...districts, ...district('Jamnagar', 1)])).toEqual(['Manek Chowk']);
  });

  describe('stops when the filter for private names may not work', () => {
    const some = [node(1, 'quarter', 'Somebody')];
    const there = range(1, 333);
    const twenty = range(500, 20).map((id) => node(id, 'village', `Village ${id}`));
    test.each<[string, object[], object[], string]>([
      ['no districts', some, [], 'Only 0 districts'],
      ['too few districts', some, district('Devbhumi Dwaraka', ...there), 'Only 1 districts'],
      ['the district missing', some, fillers(34), 'no district "Devbhumi Dwaraka"'],
      [
        'the district renamed',
        some,
        [...fillers(33), ...district('Devbhumi Dwarka', ...there)],
        'no district "Devbhumi Dwaraka"',
      ],
      [
        'the district without its places',
        some,
        [...district('Devbhumi Dwaraka'), ...fillers(33)],
        'Only 0 places are in Devbhumi Dwaraka',
      ],
      [
        'part of the district moved to another',
        some,
        [...enough.slice(0, -34), ...district('New', ...there)],
        'Only 299 places are in Devbhumi Dwaraka',
      ],
      [
        'too many places in no district',
        [...some, ...twenty],
        enough,
        '21 places are in no district',
      ],
    ])('%s', (_, elements, districts, message) => {
      const build = () => placeRows({ elements } as never, { elements: districts } as never);
      expect(build).toThrow(message);
    });

    test('but not for 20 places in no district', () => {
      expect(names(twenty)).toHaveLength(20);
    });
  });

  test('joins a repeated place, but not two places far apart', () => {
    const outline = { type: 'way', id: 9, center: { lat: 23.01, lon: 72 } };
    const { rows: joined } = run([
      node(1, 'village', 'Padana'),
      { ...outline, tags: { place: 'village', name: 'Padana', old_name: 'Padna' } },
      node(3, 'village', 'Padana', {}, 23.5),
    ]);
    expect(joined.map(({ id, alt_names }) => [id, alt_names])).toEqual([
      ['osm-n1', 'Padna'],
      ['osm-n3', ''],
    ]);
  });

  test('joins two spellings of one place, but not two numbers or two neighbours', () => {
    const elements = [
      node(1, 'village', 'Ganeshpar'),
      node(2, 'village', 'Ganeshpur', {}, 23.002),
      node(3, 'village', 'Ganeshpor', {}, 23.01),
      node(4, 'village', 'Dabela No.1'),
      node(5, 'village', 'Dabela No.2'),
      node(6, 'quarter', 'Ramnagar'),
      node(7, 'quarter', 'Ramanagar'),
      node(8, 'village', 'Khakhara'),
      node(9, 'village', 'Khakhra'),
      node(10, 'village', 'Katpur'),
      node(11, 'village', 'Rajpur'),
    ];
    const { rows } = run(elements, district('Kutch', 6, 7));
    expect(rows.map(({ name, alt_names }) => [name, alt_names].join(' ').trim())).toEqual([
      'Dabela No.1',
      'Dabela No.2',
      'Ganeshpar Ganeshpur',
      'Ganeshpor',
      'Katpur',
      'Khakhara Khakhra',
      'Rajpur',
      'Ramanagar',
      'Ramnagar',
    ]);
  });

  test('keeps two spellings apart when each has an outline of its own', () => {
    const outline = (id: number, name: string, lat: number) => ({
      type: 'way',
      id,
      center: { lat, lon: 72 },
      tags: { place: 'village', name },
    });
    const elements = [node(1, 'village', 'Rajpur'), outline(2, 'Rajpar', 23.002)];
    expect(names(elements)).toEqual(['Rajpur']);
    expect(names([...elements, outline(3, 'Rajpur', 22.995)])).toEqual(['Rajpar', 'Rajpur']);
  });

  test('uses the name when only the English name is wrong', () => {
    const elements = [
      node(1, 'village', 'Dattapura', { 'name:en': 'Vns HOSTEL' }),
      node(2, 'village', 'punadi patia', { 'name:en': 'Sorry', 'name:hi': 'Sorry' }),
      node(3, 'village', 'Gothangam', { 'name:en': 'गोठनगाम' }),
      node(4, 'village', 'Some Flats', { 'name:en': 'Sorry' }),
      node(5, 'village', 'Plain', { 'name:en': 'Army Hostel' }),
    ];
    const { rows } = run(elements);
    expect(rows.map(({ name, alt_names }) => name + alt_names)).toEqual([
      'Dattapura',
      'Gothangam',
      'punadi patia',
    ]);
  });

  test.each(['quarter', 'neighbourhood', 'hamlet'])('needs a district for a %s', (kind) => {
    const places = [node(1, kind, 'Somebody'), node(2, 'village', 'Sasan Gir')];
    expect(names(places)).toEqual(['Sasan Gir']);
    expect(names(places, district('Devbhumi Dwaraka', 1))).toEqual(['Sasan Gir']);
    expect(names(places, district('Kutch', 1))).toEqual(['Sasan Gir', 'Somebody']);
  });

  test('gives a place on a district border the state instead', () => {
    const [row] = run([node(1, 'town', 'Border')], [...district('A', 1), ...district('B', 1)]).rows;
    expect(row?.context).toBe('Gujarat');
  });

  test('puts larger places first', () => {
    const found = [
      node(1, 'village', 'Aa'),
      node(2, 'city', 'Bb', { population: '10,000' }),
      node(3, 'city', 'Cc', { population: '200000' }),
    ];
    expect(run(found).rows.map(({ name, rank }) => name + rank)).toEqual(['Cc1', 'Bb2', 'Aa4']);
  });

  test('refuses an answer that stopped early', () => {
    const late = { elements: [], remark: 'runtime error: Query timed out' };
    expect(() => placeRows(late, { elements: [] })).toThrow('did not finish');
  });
});

test('checkSize refuses an empty list and one that is far too small', () => {
  expect(() => checkSize([])).toThrow('Only 0 places');
  expect(() => checkSize(rows.slice(0, 2999))).toThrow('Only 2999 places');
  expect(() => checkSize(rows)).not.toThrow();
});

test('newNames gives each name and spelling that its district did not have', () => {
  const [row] = rows as [Row];
  const old = { ...row, name: 'Bhuj', context: 'Kutch district', alt_names: 'Bhooj' };
  const after = [
    { ...old, id: 'osm-n2', alt_names: 'Bhooj|Bhuj Town' },
    { ...old, context: 'Surat district', alt_names: '' },
  ];
  expect(newNames([old], after)).toEqual(['Kutch district: "Bhuj Town"', 'Surat district: "Bhuj"']);
  expect(newNames(after, after)).toEqual([]);
});

describe('withAdditions', () => {
  const blank: Row = {
    id: '',
    state: '',
    name: '',
    context: '',
    alt_names: '',
    lat: '',
    lon: '',
    rank: '',
  };
  const old: Row = {
    id: 'osm-n1',
    state: 'gujarat',
    name: 'Bhuj',
    context: 'Kutch district',
    alt_names: 'ભુજ',
    lat: '23.25000',
    lon: '69.67000',
    rank: '2',
  };
  const change: Row = { ...blank, id: 'osm-n1', name: 'Bhuj' };
  const added: Row = { ...old, id: 'add-old-town', name: 'Old Town', alt_names: '', rank: '1' };

  test('adds a spelling once, and changes nothing else', () => {
    const row = { ...change, alt_names: 'Bhooj|BHUJ|bhooj|ભુજ' };
    expect(withAdditions([old], [row])).toEqual([{ ...old, alt_names: 'ભુજ|bhooj' }]);
  });

  test('changes the rank, and adds a place in order', () => {
    const list = withAdditions([old], [{ ...change, rank: '3' }, added]);
    expect(list).toEqual([added, { ...old, rank: '3' }]);
  });

  test.each<[string, Row[], string]>([
    ['an ID that left the list', [{ ...change, id: 'osm-n2', alt_names: 'A' }], 'no place with'],
    ['another name', [{ ...change, name: 'Bhooj', alt_names: 'A' }], 'no place with'],
    ['a moved place', [{ ...change, lat: '23.00000', alt_names: 'A' }], 'only alt_names and rank'],
    ['a change of nothing', [change], 'changes nothing'],
    ['the same ID twice', [added, added], 'twice'],
    ['a new place with another kind of ID', [{ ...added, id: 'old-town' }], 'starts with "add-"'],
    ['a new place without a position', [{ ...added, lat: '', lon: '' }], 'lat,lon must be'],
  ])('refuses %s', (_, additions, message) => {
    expect(() => withAdditions([old], additions)).toThrow(message);
  });
});
