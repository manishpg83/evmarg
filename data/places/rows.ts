import { columns, type Row } from './csv.ts';

interface Element {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** What Overpass returns. "remark" is present when a query stopped early. */
export interface Answer {
  elements: Element[];
  remark?: string;
}

interface Found {
  id: string;
  kind: string;
  isNode: boolean;
  name: string;
  others: string[];
  lat: number;
  lon: number;
  population: number;
  districts: string[];
}

const order = [
  'city',
  'town',
  'suburb',
  'village',
  'quarter',
  'neighbourhood',
  'hamlet',
  'locality',
];
const inTown = new Set(['quarter', 'neighbourhood']);
// Typed into the map by mistake instead of a name.
const notNames = new Set(['add', 'addme', 'center', 'sorry']);
// One building, or a children's home, and not a place to search from.
const building = /\b(hostel|flats|apartments|children'?s village)\b/i;
// Military and nuclear sites. Whether they may be published needs legal advice, and no driver needs them.
const guarded = /\b(BSF|IAF|army|navy|air ?force|atomic|nuclear)\b/i;

// In this district many of the smallest entries carry the name of a private person.
// A place in no district may be in this one.
const personal = 'Devbhumi Dwaraka';
const mayNamePerson = (name: string, kind: string, districts: string[]) =>
  (districts.length === 0 || districts.includes(personal)) &&
  (['quarter', 'neighbourhood', 'hamlet', 'locality'].includes(kind) ||
    ['Kishorkumar', 'Markhibhai'].includes(name));

// On 24 December 2026 there were 34 districts, 333 places in that one, and 9 places in none.
// Outside these limits a person must look, because the filter above may no longer work.
const leastDistricts = 30;
const leastPersonal = 300;
const mostWithoutDistrict = 20;
// The list had 3,342 places that day.
const leastPlaces = 3000;

/**
 * Most entries marked "locality" are housing societies, buildings, lakes and crossings, and some
 * are people's names. One with its own Wikidata entry is known outside the map too.
 */
const isKnownLocality = (tags: Record<string, string>) =>
  'wikidata' in tags && !('natural' in tags) && !('tourism' in tags);

const tidy = (text: string) =>
  text
    .normalize('NFC')
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ?, ?/g, ', ')
    // "Bhachau (M)": a census mark is not part of the name.
    .replace(/ \((M|CT|OG|મ|म)\)(?= |$)/g, '')
    .trim();
const isLatin = (text: string) => /^[\x20-\x7e\u00c0-\u024f\u2013\u2019]+$/.test(text);
/** Two spellings with the same key are the same name. */
export const key = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{Mc}\p{Mn}]|[\u0300-\u036f]/gu, '');

const isName = (text: string) =>
  /[a-z]/i.test(text) && !notNames.has(key(text)) && !building.test(text);

/** The name in Latin letters, because the site is in English. A wrong "name:en" gives way to "name". */
function latinName(tags: Record<string, string>): string {
  const found = [tags['name:en'], tags['name']].map((tag) => {
    const name = tidy(tag ?? '');
    if (isLatin(name)) return name;
    const [part = ''] = name.split(/ (?=[^\x20-\x7e])/); // "Khareda ખરેડા"
    return isLatin(part) ? part : '';
  });
  return found.find(isName) ?? found.find((name) => name !== '') ?? '';
}

const otherNames = (tags: Record<string, string>) =>
  ['name', 'alt_name', 'alt_name:en', 'old_name', 'name:gu', 'name:hi']
    .flatMap((tag) => (tags[tag] ?? '').split(/[;|]/))
    .map(tidy)
    .filter((text) => text !== '' && !notNames.has(key(text)));

export function kilometres(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** At most one letter added, left out or changed. A number is never a spelling mistake. */
function isNearlyEqual(a: string, b: string) {
  if (Math.min(a.length, b.length) < 5 || /\d/.test(a + b)) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  const [restA, restB] = [a.slice(start), b.slice(start)];
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1);
}

/**
 * The map often holds one place twice, as a point and as an outline, sometimes spelled differently.
 * Two spellings that each have an outline of their own are two places, such as Rajpar and Rajpur.
 */
function isSamePlace(a: Found, b: Found, outlines: Found[]) {
  const [keyA, keyB] = [key(a.name), key(b.name)];
  if (keyA === keyB) {
    return kilometres(a, b) <= (inTown.has(a.kind) && inTown.has(b.kind) ? 0.5 : 2.5);
  }
  const hasOutline = (place: Found) =>
    outlines.some((o) => key(o.name) === key(place.name) && kilometres(o, place) <= 2.5);
  return (
    !inTown.has(a.kind) &&
    !inTown.has(b.kind) &&
    isNearlyEqual(keyA, keyB) &&
    kilometres(a, b) <= 0.4 &&
    !(hasOutline(a) && hasOutline(b))
  );
}

/** 1 is the largest. The kind of place on the map is not reliable for size, so a city needs a count. */
function rank(kind: string, population: number) {
  if (kind === 'city' && population >= 100_000) return 1;
  if (kind === 'city' || kind === 'town') return 2;
  if (kind === 'suburb') return 3;
  if (kind === 'village') return 4;
  return 5;
}

const osmId = (element: Element) => `osm-${element.type.charAt(0)}${element.id}`;

/** The districts each place is in: two on a border, none in a gap of the map. */
function districtsOf(answer: Answer) {
  const names = new Set<string>();
  const found = new Map<string, string[]>();
  let district = '';
  for (const element of answer.elements) {
    if (element.tags) {
      district = tidy(element.tags['name:en'] ?? element.tags['name'] ?? '');
      names.add(district);
    } else {
      const id = osmId(element);
      found.set(id, [...(found.get(id) ?? []), district]);
    }
  }
  const inPersonal = [...found.values()].filter((all) => all.includes(personal)).length;
  const stop = (problem: string) => {
    throw new Error(
      `${problem} The filter for private people's names may not work. See README.md.`,
    );
  };
  if (names.size < leastDistricts) stop(`Only ${names.size} districts were found.`);
  if (!names.has(personal)) stop(`There is no district "${personal}".`);
  if (inPersonal < leastPersonal) stop(`Only ${inPersonal} places are in ${personal}.`);
  return { found, stop };
}

export function placeRows(places: Answer, districts: Answer) {
  for (const { remark } of [places, districts]) {
    if (remark) throw new Error(`The query did not finish: ${remark}`);
  }
  const { found: inside, stop } = districtsOf(districts);
  const without = places.elements.filter((element) => !inside.has(osmId(element))).length;
  if (without > mostWithoutDistrict) stop(`${without} places are in no district.`);
  const found: Found[] = [];
  const report = {
    read: places.elements.length,
    locality: 0,
    noName: 0,
    building: 0,
    guarded: 0,
    person: 0,
    repeated: 0,
  };
  for (const element of places.elements) {
    const tags = element.tags ?? {};
    const at = element.center ?? element;
    const name = latinName(tags);
    const kind = tags['place'] ?? '';
    const inDistricts = inside.get(osmId(element)) ?? [];
    const others = otherNames(tags);
    if (kind === 'locality' && !isKnownLocality(tags)) report.locality++;
    else if (!/[a-z]/i.test(name) || notNames.has(key(name))) report.noName++;
    else if (building.test(name)) report.building++;
    else if ([name, tags['name:en'] ?? '', ...others].some((text) => guarded.test(text)))
      report.guarded++;
    else if (mayNamePerson(name, kind, inDistricts)) report.person++;
    else if (at.lat === undefined || at.lon === undefined) throw new Error(`${name}: no position`);
    else {
      found.push({
        id: osmId(element),
        kind,
        isNode: element.type === 'node',
        name,
        others,
        lat: at.lat,
        lon: at.lon,
        population: Number(tags['population']?.replaceAll(',', '')) || 0,
        districts: inDistricts,
      });
    }
  }
  // The largest kind first, and a point before an outline, because a point is put at the centre.
  found.sort(
    (a, b) =>
      order.indexOf(a.kind) - order.indexOf(b.kind) ||
      Number(b.isNode) - Number(a.isNode) ||
      (a.id < b.id ? -1 : 1),
  );
  const outlines = found.filter(({ isNode }) => !isNode);
  const kept: Found[] = [];
  for (const place of found) {
    const same = kept.find((other) => isSamePlace(other, place, outlines));
    if (same) {
      report.repeated++;
      same.others.push(place.name, ...place.others);
      same.population = Math.max(same.population, place.population);
    } else kept.push(place);
  }
  const rows = kept.map((place): Row => {
    const [district, second] = place.districts;
    return {
      id: place.id,
      state: 'gujarat',
      name: place.name,
      // On a border the district is not certain.
      context: district && !second ? `${district} district` : 'Gujarat',
      alt_names: spellings(place.name, place.others),
      lat: place.lat.toFixed(5),
      lon: place.lon.toFixed(5),
      rank: String(rank(place.kind, place.population)),
    };
  });
  return { rows: inOrder(rows), report };
}

/** The other spellings as one field, each once and without the name itself. */
function spellings(name: string, others: string[]) {
  const byKey = new Map(others.map((text) => [key(text), text]));
  byKey.delete(key(name));
  byKey.delete('');
  return [...byKey.values()].join('|');
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const inOrder = (rows: Row[]) =>
  rows.toSorted(
    (a, b) => Number(a.rank) - Number(b.rank) || compare(a.name, b.name) || compare(a.id, b.id),
  );

/** An empty or cut answer must not replace the list. */
export function checkSize(rows: Row[]) {
  if (rows.length < leastPlaces) {
    throw new Error(`Only ${rows.length} places were found. See README.md.`);
  }
}

/** One line for each name or spelling that its district did not have in the last list. */
export function newNames(before: Row[], after: Row[]): string[] {
  const all = ({ name, alt_names }: Row) => [name, ...alt_names.split('|')].filter(Boolean);
  const line = (context: string, text: string) => `${context}: ${JSON.stringify(text)}`;
  const old = new Set(before.flatMap((row) => all(row).map((text) => line(row.context, text))));
  const now = after.flatMap((row) => all(row).map((text) => line(row.context, text)));
  return [...new Set(now)].filter((text) => !old.has(text)).sort();
}

/** A row of additions.csv with an OpenStreetMap ID changes that place. Any other row is a new place. */
export const isChange = ({ id }: Row) => id.startsWith('osm-');

/** Puts additions.csv into the list. */
export function withAdditions(rows: Row[], additions: Row[]): Row[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const seen = new Set<string>();
  for (const added of additions) {
    const { id, name, alt_names, rank } = added;
    const stop = (problem: string) => {
      throw new Error(`additions.csv, ${id} (${name}): ${problem}`);
    };
    if (seen.has(id)) stop('this ID is there twice.');
    seen.add(id);
    if (!isChange(added)) {
      if (!id.startsWith('add-')) stop('a new place needs an ID that starts with "add-".');
      const empty = columns.filter((column) => column !== 'alt_names' && added[column] === '');
      if (empty.length > 0) stop(`${empty.join()} must be filled in.`);
      byId.set(id, added);
      continue;
    }
    const old = byId.get(id);
    if (old?.name !== name) stop('the list has no place with this ID and this name.');
    if (added.state || added.context || added.lat || added.lon) {
      stop('only alt_names and rank of a place in the list can be changed.');
    }
    if (!alt_names && !rank) stop('it changes nothing.');
    const all = [...old!.alt_names.split('|'), ...alt_names.split('|')];
    byId.set(id, { ...old!, alt_names: spellings(name, all), rank: rank || old!.rank });
  }
  return inOrder([...byId.values()]);
}
