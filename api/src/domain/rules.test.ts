import { expect, test } from 'vitest';
import type { SchemaSearchFilters } from '../contract/types.ts';
import {
  areaAt,
  boundaryProblem,
  contains,
  coveredStateAt,
  type Area,
  type State,
} from './areas.ts';
import { coverageOfPoint } from './coverage.ts';
import { addDays, dateInIndia, daysBetween, isDate, isOutOfDate } from './dates.ts';
import { boxAround, distanceKm } from './distance.ts';
import { applyFilters, compareResults, type Filterable } from './filters.ts';
import { stationChanges, type StationRecord } from './records.ts';
import { byName, networkKey, placeKey, placeSearchText, slugFrom } from './text.ts';

const box = (west: number, south: number, east: number, north: number) => ({
  type: 'Polygon' as const,
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});

test('distance is the unrounded haversine distance on a sphere of 6371 km', () => {
  // The numbers of the example in api-contract.yaml.
  expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0.01, lon: 0 })).toBeCloseTo(1.1119492664455874, 12);
  expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0.04, lon: 0 })).toBeCloseTo(4.44779706578235, 12);
  expect(distanceKm({ lat: 23, lon: 72 }, { lat: 23, lon: 72 })).toBe(0);
  expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(Math.PI * 6371, 6);
});

test.each([
  [0, 0],
  [23.02, 72.58],
  [-60, 10],
])('the box around %d, %d holds the whole circle and little more', (lat, lon) => {
  const km = 50;
  const { south, north, west, east } = boxAround({ lat, lon }, km);
  let [widest, highest] = [0, 0];
  for (let angle = 0; angle < 360; angle += 0.5) {
    // A point at exactly 50 km in this direction.
    const [d, b, p] = [km / 6371, (angle * Math.PI) / 180, (lat * Math.PI) / 180];
    const q = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b));
    const turn = Math.atan2(
      Math.sin(b) * Math.sin(d) * Math.cos(p),
      Math.cos(d) - Math.sin(p) * Math.sin(q),
    );
    const at = { lat: (q * 180) / Math.PI, lon: lon + (turn * 180) / Math.PI };
    expect(at.lat).toBeGreaterThanOrEqual(south);
    expect(at.lat).toBeLessThanOrEqual(north);
    expect(at.lon).toBeGreaterThanOrEqual(west);
    expect(at.lon).toBeLessThanOrEqual(east);
    widest = Math.max(widest, at.lon - lon);
    highest = Math.max(highest, at.lat - lat);
  }
  expect((east - lon) / widest).toBeLessThan(1.001);
  expect((north - lat) / highest).toBeLessThan(1.001);
});

test('the box covers every longitude at a pole and across the date line', () => {
  expect(boxAround({ lat: 89.9, lon: 0 }, 50)).toMatchObject({ west: -180, east: 180 });
  expect(boxAround({ lat: 0, lon: 179.9 }, 50)).toMatchObject({ west: -180, east: 180 });
});

test('a day begins at midnight in India', () => {
  expect(dateInIndia(new Date('2026-12-23T18:29:59Z'))).toBe('2026-12-23');
  expect(dateInIndia(new Date('2026-12-23T18:30:00Z'))).toBe('2026-12-24');
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  expect(daysBetween('2025-12-24', '2026-12-24')).toBe(365);
});

test('the warning starts on day 181, or when no date is known (V10, V11, AC-24)', () => {
  const today = '2026-12-24';
  expect(isOutOfDate(addDays(today, -180), today)).toBe(false);
  expect(isOutOfDate(addDays(today, -181), today)).toBe(true);
  expect(isOutOfDate(null, today)).toBe(true);
});

test('a point on a boundary is inside, and one in a hole is not', () => {
  const ring = (w: number, s: number, e: number, n: number) => box(w, s, e, n).coordinates[0]!;
  const withHole = { type: 'Polygon' as const, coordinates: [ring(0, 0, 4, 4), ring(1, 1, 3, 3)] };
  expect(contains(withHole, { lat: 0.5, lon: 0.5 })).toBe(true);
  expect(contains(withHole, { lat: 2, lon: 2 })).toBe(false);
  expect(contains(withHole, { lat: 1, lon: 2 })).toBe(true);
  expect(contains(withHole, { lat: 4, lon: 4 })).toBe(true);
  expect(contains(withHole, { lat: 4.001, lon: 2 })).toBe(false);
  const slanted = {
    type: 'Polygon' as const,
    coordinates: [
      [
        [0, 0],
        [0.3, 0.1],
        [0, 1],
        [0, 0],
      ],
    ],
  };
  expect(contains(slanted, { lat: 0.1 / 3, lon: 0.1 })).toBe(true);
  const two = {
    type: 'MultiPolygon' as const,
    coordinates: [box(0, 0, 1, 1).coordinates, box(5, 5, 6, 6).coordinates],
  };
  expect(contains(two, { lat: 5.5, lon: 5.5 })).toBe(true);
  expect(contains(two, { lat: 3, lon: 3 })).toBe(false);
});

test('a broken shape is refused with a reason', () => {
  expect(boundaryProblem(box(0, 0, 1, 1))).toBeNull();
  expect(boundaryProblem(null)).toContain('Polygon');
  expect(boundaryProblem({ type: 'Point', coordinates: [0, 0] })).toContain('Polygon');
  expect(boundaryProblem({ type: 'MultiPolygon', coordinates: [] })).toContain('no coordinates');
  expect(boundaryProblem({ type: 'Polygon', coordinates: [[[0, 0]]] })).toContain('fewer than 4');
  const open = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  expect(boundaryProblem({ type: 'Polygon', coordinates: [open] })).toContain('not closed');
  const swapped = [
    [23, 172],
    [23, 173],
    [24, 173],
    [23, 172],
  ];
  expect(boundaryProblem({ type: 'Polygon', coordinates: [swapped] })).toContain('longitude');
});

const area = (id: number, type: Area['type'], status: Area['status'], boundary = box(0, 0, 1, 1)) =>
  ({
    id,
    slug: `a${id}`,
    type,
    name: `A${id}`,
    status,
    verifiedOn: null,
    boundary,
    reference: { name: 'Centre', lat: 0, lon: 0 },
  }) satisfies Area;
const state = (slug: string, boundary: State['boundary'], ...areas: Area[]): State => ({
  id: 1,
  slug,
  name: slug,
  boundary,
  areas,
});

test('in an overlap a covered city wins, then a covered highway, then the oldest (BR-19)', () => {
  const at = { lat: 0.5, lon: 0.5 };
  const winner = (...areas: Area[]) => areaAt([state('s', box(0, 0, 9, 9), ...areas)], at)?.area.id;
  const closedCity = area(1, 'city', 'not_covered');
  const highway = area(2, 'highway', 'verified');
  const city = area(3, 'city', 'partly_covered');
  expect(winner(closedCity, highway, city)).toBe(3);
  expect(winner(city, highway, closedCity)).toBe(3);
  expect(winner(closedCity, highway)).toBe(2);
  expect(winner(area(5, 'highway', 'not_covered'), closedCity)).toBe(1);
  expect(winner()).toBeUndefined();
});

test('a state without a covered area is treated as outside', () => {
  const hidden = state('hidden', box(0, 0, 9, 9), area(1, 'city', 'not_covered'));
  const at = { lat: 0.5, lon: 0.5 };
  expect(coveredStateAt([hidden], at)).toBeNull();
  expect(coverageOfPoint([hidden], at, false)).toEqual({
    coverage: { case: 'state_not_covered', state: null, area: null },
    showStations: false,
    bucket: 'outside',
  });
});

const first: SchemaSearchFilters = {
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: true,
  includeLightVehicle: false,
};
const station = (over: Partial<Filterable> = {}): Filterable => ({
  networkSlug: 'n1',
  connectors: [
    { code: 'CCS2', powerKw: 50 },
    { code: 'TYPE_2', powerKw: 7 },
  ],
  vehicleFit: 'car',
  status: 'operational',
  ...over,
});
const outcome = (over: Partial<Filterable>, filters: Partial<SchemaSearchFilters>) => {
  const { stations, omitted } = applyFilters([station(over)], { ...first, ...filters });
  const counted = Object.entries(omitted).filter(([, count]) => count > 0);
  expect(stations.length + counted.length).toBeLessThanOrEqual(1);
  return stations.length === 1 ? 'returned' : (counted[0]?.[0] ?? 'dropped');
};

test('type and power must be met by the same connector (AC-15)', () => {
  expect(outcome({}, { connectorTypes: ['TYPE_2'], minPowerKw: 22 })).toBe('dropped');
  expect(outcome({}, { connectorTypes: ['CCS2'], minPowerKw: 50 })).toBe('returned');
  expect(outcome({}, { connectorTypes: ['TYPE_2', 'CCS2'], minPowerKw: 22 })).toBe('returned');
  expect(outcome({}, { connectorTypes: ['CHADEMO'] })).toBe('dropped');
  expect(outcome({}, { minPowerKw: 100 })).toBe('dropped');
});

test('unknown power is counted only when nothing else rules the station out (AC-17)', () => {
  const connectors = [
    { code: 'CCS2', powerKw: 50 },
    { code: 'TYPE_2', powerKw: null },
  ];
  const of = (filters: Partial<SchemaSearchFilters>, over: Partial<Filterable> = {}) =>
    outcome({ connectors, ...over }, filters);
  expect(of({ minPowerKw: 100 })).toBe('unknownPower');
  expect(of({ minPowerKw: 50 })).toBe('returned');
  expect(of({ connectorTypes: ['CCS2'], minPowerKw: 100 })).toBe('dropped');
  expect(of({ networks: ['n2'], minPowerKw: 100 })).toBe('dropped');
  expect(of({})).toBe('returned');
  // Counted once, by the first reason in the contract's order.
  expect(of({ minPowerKw: 100 }, { status: 'out_of_service' })).toBe('outOfService');
  expect(of({ minPowerKw: 100 }, { vehicleFit: 'light_only', status: 'out_of_service' })).toBe(
    'lightVehicleOnly',
  );
});

test('light vehicle, out of service and unclear stations (AC-16, AC-47, AC-49)', () => {
  expect(outcome({ vehicleFit: 'light_only' }, {})).toBe('lightVehicleOnly');
  expect(outcome({ vehicleFit: 'light_only' }, { includeLightVehicle: true })).toBe('returned');
  expect(outcome({ status: 'out_of_service' }, {})).toBe('outOfService');
  expect(outcome({ status: 'out_of_service' }, { hideOutOfService: false })).toBe('returned');
  expect(outcome({ vehicleFit: 'unclear' }, {})).toBe('returned');
  expect(outcome({ status: 'unknown' }, {})).toBe('returned');
});

test('"unknown" chooses stations whose network is not known (AC-53)', () => {
  expect(outcome({ networkSlug: null }, { networks: ['unknown'] })).toBe('returned');
  expect(outcome({ networkSlug: null }, { networks: ['n1'] })).toBe('dropped');
  expect(outcome({}, { networks: ['unknown'] })).toBe('dropped');
});

test('results go by distance, then name without case, then ID (AC-4)', () => {
  const list = [
    { distanceKm: 1, name: 'beta', id: 'B' },
    { distanceKm: 1, name: 'Beta', id: 'A' },
    { distanceKm: 1, name: 'Alpha', id: 'C' },
    { distanceKm: 0.9999999, name: 'Zeta', id: 'D' },
  ];
  expect(list.sort(compareResults).map(({ id }) => id)).toEqual(['D', 'C', 'A', 'B']);
  expect([{ name: 'Éclair' }, { name: 'zap' }, { name: 'eager' }].sort(byName)[2]?.name).toBe(
    'zap',
  );
});

test('names are compared without case, accents, spaces, hyphens or punctuation', () => {
  expect(placeKey('  Prahlad-Nagar ')).toBe('prahladnagar');
  expect(placeKey('Ghāṭloḍiyā')).toBe('ghatlodiya');
  expect(placeKey('100%_')).toBe('100');
  // The vowel signs of Gujarati and Hindi are part of the word.
  expect(placeKey('અમદાવાદ')).toBe('અમદાવાદ');
  expect(placeSearchText('Prahlad Nagar - Road', ['Prahladnagar', 'प्रह्लाद नगर', ' '])).toBe(
    '=prahladnagarroad -nagarroad -road +prahladnagar +प्रह्लादनगर',
  );
  expect(networkKey('  TATA   Power ')).toBe('tata power');
  expect(slugFrom('Tata Power EZ Charge!')).toBe('tata-power-ez-charge');
  expect(slugFrom('ટાટા')).toBe('');
});

const record: StationRecord = {
  id: 'T1',
  sourceRef: 'T1',
  area: 'test-city',
  name: 'Test station T1',
  address: null,
  pinCode: null,
  lat: 0,
  lon: 0,
  roadName: null,
  direction: null,
  towards: null,
  network: 'n1',
  networkAsSupplied: 'N1',
  operator: null,
  chargingPoints: null,
  status: 'operational',
  access: 'open',
  openingHours: null,
  priceText: null,
  priceSeenOn: null,
  networkStationRef: null,
  vehiclesServed: null,
  findingNote: null,
  licence: null,
  confirmedOn: '2026-12-01',
  connectors: [
    { type: 'CCS2', typeAsSupplied: null, powerKw: 50, quantity: 2 },
    { type: 'OTHER', typeAsSupplied: 'Odd plug', powerKw: null, quantity: null },
  ],
  check: {
    checkedOn: '2026-12-01',
    method: 'in_person',
    collector: 'C1',
    reviewer: 'R1',
    reviewedOn: '2026-12-02',
    permissionRef: null,
    evidenceRef: 'photos-1',
  },
};

test('the same record gives no changes, whatever the order of its connectors', () => {
  expect(stationChanges(record, structuredClone(record))).toEqual([]);
  const turned = { ...record, connectors: record.connectors.toReversed() };
  expect(stationChanges(record, turned)).toEqual([]);
});

test('changes hold the old and new value, and never a person', () => {
  const next = structuredClone(record);
  next.lat = 0.5;
  next.network = null;
  next.connectors[1]!.powerKw = 22;
  next.check!.method = 'operator';
  next.check!.collector = 'C2';
  const changes = stationChanges(record, next);
  expect(changes).toEqual([
    { field: 'lat', oldValue: '0', newValue: '0.5' },
    { field: 'network', oldValue: 'n1', newValue: null },
    {
      field: 'connectors',
      oldValue: 'CCS2 50 kW x2, OTHER (Odd plug) unknown kW xunknown',
      newValue: 'CCS2 50 kW x2, OTHER (Odd plug) 22 kW xunknown',
    },
    {
      field: 'check',
      oldValue: 'in_person 2026-12-01, reviewed 2026-12-02, evidence photos-1',
      newValue: 'operator 2026-12-01, reviewed 2026-12-02, evidence photos-1',
    },
  ]);
  expect(JSON.stringify(changes)).not.toContain('C2');
});

test('another source ID is a change', () => {
  expect(stationChanges(record, { ...record, sourceRef: 'other' })).toEqual([
    { field: 'sourceRef', oldValue: record.sourceRef, newValue: 'other' },
  ]);
});

test.each([
  ['2026-12-24', true],
  ['2028-02-29', true],
  ['0001-01-01', true],
  ['0000-01-01', false],
  ['0000-12-31', false],
  ['2026-02-29', false],
  ['2026-13-01', false],
  ['1/1/2027', false],
  ['(2027-01-01)', false],
  [' 2027-01-01', false],
  ['2027-01-01 ', false],
  ['2027-01-01\n', false],
  ['2027-1-1', false],
  ['20270101', false],
  ['infinity', false],
  ['', false],
])('"%s" is a date written YYYY-MM-DD: %s', (text, expected) => {
  expect(isDate(text)).toBe(expected);
});

test('another reviewer is a change, but a name cleared after 24 months is not', () => {
  const next = structuredClone(record);
  next.check!.reviewer = 'R2';
  expect(stationChanges(record, next)).toEqual([
    { field: 'checkedBy', oldValue: null, newValue: null },
  ]);
  const cleared = structuredClone(record);
  cleared.check!.collector = cleared.check!.reviewer = null;
  expect(stationChanges(cleared, record)).toEqual([]);
});
