// QA tests for T9: what a driver types and where the answer lies, checked against outside knowledge.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseRows } from './csv.ts';
import { key, kilometres } from './rows.ts';

const rows = parseRows(readFileSync(new URL('places.csv', import.meta.url), 'utf8'));
const spellings = ({ name, alt_names }: { name: string; alt_names: string }) =>
  [name, ...alt_names.split('|')].map(key);

describe('towns are where they really are', () => {
  test.each([
    ['Rajkot', 22.303, 70.802],
    ['Bhavnagar', 21.76, 72.15],
    ['Jamnagar', 22.47, 70.06],
    ['Bhuj', 23.25, 69.67],
    ['Nadiad', 22.69, 72.86],
    ['Anand', 22.56, 72.95],
    ['Bharuch', 21.705, 72.996],
    ['Palanpur', 24.17, 72.43],
    ['Dwarka', 22.24, 68.97],
    ['Vapi', 20.37, 72.91],
    ['Godhra', 22.775, 73.614],
    ['Barwala', 22.15, 71.9],
  ])('%s', (name, lat, lon) => {
    const near = rows.filter(
      (row) => row.name === name && kilometres({ lat: +row.lat, lon: +row.lon }, { lat, lon }) < 3,
    );
    expect(near).toHaveLength(1);
  });
});

describe('common spellings lead to the city (architecture, section 3)', () => {
  test.each([
    ['Amdavad', 'Ahmedabad'],
    ['Mehsana', 'Mahesana'],
    ['Baroda', 'Vadodara'],
    ['Cambay', 'Khambhat'],
  ])('%s is a spelling of %s', (typed, city) => {
    const found = rows.filter((row) => spellings(row).includes(key(typed)));
    expect(found.map(({ name }) => name)).toContain(city);
  });
});

test('no name shows a census mark such as (CT) or (OG)', () => {
  expect(rows.map(({ name }) => name).filter((name) => /\((M|CT|OG)\)/.test(name))).toEqual([]);
});

// Round 2. A spelling added by hand, or left over from two joined entries, must lead to the right spot.
describe('a changed or joined spelling leads to one place, where the map has it', () => {
  test.each([
    ['Amdavad', 23.0215, 72.5801],
    ['Mehsana', 23.6, 72.38],
    ['Jamkhambhaliya', 22.2, 69.66],
    ['Wadhwan', 22.7, 71.68],
    ['Bet Dwarka', 22.45, 69.1],
    ['Juhapura', 23.0056, 72.5231],
    ['Kukaarmunda', 21.5481, 74.1276],
    ['Amran', 22.826, 70.5583],
    ['Khakhra (Boksana)', 22.6086, 70.5752],
    ['Kotda Shaghni', 22.0462, 70.8669],
    ['Kharava', 22.5357, 70.4239],
    ['Meghpar Zala', 22.6581, 70.6591],
  ])('%s', (typed, lat, lon) => {
    const found = rows.filter((row) => spellings(row).includes(key(typed)));
    expect(found).toHaveLength(1);
    expect(kilometres({ lat: +found[0]!.lat, lon: +found[0]!.lon }, { lat, lon })).toBeLessThan(5);
  });
});

test('no single building, home for children or typing mistake is offered', () => {
  const bad = /\b(sorry|hostel|flats|apartments|tenements|orphanage|children'?s)\b/i;
  expect(rows.filter((row) => bad.test(`${row.name}|${row.alt_names}`))).toEqual([]);
});

// T17. Places that were lost or joined by mistake.
describe('a restored place is offered under its own name, where the map has it', () => {
  test.each([
    ['Dattapura', 'Vadodara district', 22.2909, 73.3459],
    ['Punadi Patia', 'Kutch district', 23.0157, 69.5011],
    ['Gothangam', 'Surat district', 21.2951, 72.8793],
    ['Rajpar', 'Morbi district', 22.7674, 70.774],
    ['Rajpur', 'Morbi district', 22.7699, 70.7745],
  ])('%s in %s', (typed, context, lat, lon) => {
    const found = rows.filter(
      (row) => row.context === context && spellings(row).includes(key(typed)),
    );
    expect(found.map(({ name }) => key(name))).toEqual([key(typed)]);
    expect(kilometres({ lat: +found[0]!.lat, lon: +found[0]!.lon }, { lat, lon })).toBeLessThan(2);
  });
});

test('none of the smallest places is without a district, because it could name a person', () => {
  expect(rows.filter(({ rank, context }) => rank === '5' && context === 'Gujarat')).toEqual([]);
});
