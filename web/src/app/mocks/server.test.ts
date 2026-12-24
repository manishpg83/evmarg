// The mock answers are only useful if they are what the real API will send.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { api, type SearchFilters, type SearchRequest } from '../api/client.ts';
import { schemaProblems } from './contract.ts';
import { mockApi } from './fetch.ts';
import type { Scenario } from './scenarios.ts';

beforeEach(() => mockApi.start());
afterEach(() => mockApi.stop());

const check = (schema: string, value: unknown): void =>
  expect(schemaProblems(schema, value)).toBe('');

const first: SearchFilters = {
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: true,
  includeLightVehicle: false,
};
type Radius = SearchRequest['radiusKm'];
async function search(origin: SearchRequest['origin'], radiusKm: Radius, chosen = {}) {
  const request = { intent: 'new' as const, origin, radiusKm, filters: { ...first, ...chosen } };
  check('SearchRequest', request);
  const result = await api.search(request);
  check('SearchResult', result);
  return result;
}
const at = (lat: number) => ({ kind: 'device' as const, lat, lon: 0 });
const area = (slug: string) => ({ kind: 'area' as const, state: 'test-state', area: slug });
const ids = ({ stations }: { stations: { id: string }[] }) => stations.map(({ id }) => id).join();

const scenarios: Scenario[][] = [
  [],
  ['unchecked', 'two-states', 'long-list'],
  ['nothing-covered', 'no-email', 'no-map'],
];
test.each(scenarios)('answers match the contract: %s %s %s', async (...mock) => {
  mockApi.play(...mock);
  const site = await api.getSite();
  check('Site', site);
  check('Filters', await api.getFilters());
  check('NetworksPage', await api.getNetworks());
  check('AboutData', await api.getAboutData());
  for (const place of await api.searchPlaces('test')) check('Place', place);
  for (const { slug } of site.states) check('StateDetail', await api.getState(slug));
  if (site.states.length === 0) return;
  const { stations } = await search(area('test-city'), null);
  for (const id of ['D4', 'D5', 'T9', ...stations.map((station) => station.id)]) {
    check('StationDetail', await api.getStation(id));
  }
});

// "Expected results" in requirements section 11
test.each([
  [10, {}, 'T1,T2,T8,T4', [1, 1, 0]],
  [10, { hideOutOfService: false }, 'T1,T2,T8,T3,T4', [1, 0, 0]],
  [10, { includeLightVehicle: true }, 'T1,T7,T2,T8,T4', [0, 1, 0]],
  [5, {}, 'T1,T2', [1, 0, 0]],
  [25, {}, 'T1,T2,T8,T4,T5', [1, 1, 0]],
  [50, {}, 'T1,T2,T8,T4,T5,T9', [1, 1, 0]],
  [10, { connectorTypes: ['TYPE_2'], minPowerKw: 22 }, 'T2', [0, 0, 1]],
  [25, { connectorTypes: ['CCS2'], minPowerKw: 100 }, 'T5', [0, 1, 0]],
  [10, { networks: ['n2'] }, 'T2,T8', [0, 0, 0]],
  [25, { networks: ['n1', 'n3'] }, 'T1,T4', [1, 1, 0]],
])('%i km with %o finds %s', async (radius, chosen, expected, [light, out, power]) => {
  mockApi.play('unchecked');
  const result = await search(at(0), radius as Radius, chosen);
  expect(ids(result)).toBe(expected);
  expect(result.omitted).toEqual({
    lightVehicleOnly: light,
    outOfService: out,
    unknownPower: power,
  });
});

// Location test, cases O1 to O7
test.each([
  [0.3, 25, 'partly_covered', 'T5,T9,T4'],
  [0.6, 25, 'outside_areas', 'T9'],
  [0.6, 10, 'outside_areas', ''],
  [-1, 50, 'state_part_not_covered', ''],
  [3, 50, 'state_not_covered', ''],
  [0.85, 50, 'outside_areas', 'T9'],
  [0, 10, 'none', 'T1,T2,T8,T4'],
])('latitude %d within %i km is %s', async (lat, radius, coverage, expected) => {
  mockApi.play('unchecked');
  const result = await search(at(lat), radius as Radius);
  expect([result.coverage.case, ids(result)]).toEqual([coverage, expected]);
});

test('areas and places are searched as in cases B3 to B5, O8 and O9', async () => {
  mockApi.play('unchecked');
  expect(ids(await search(area('test-city'), null))).toBe('T1,T2,T8,T4,T5');
  const highway = await search(area('test-highway'), null);
  expect(ids(highway)).toBe('T9');
  expect(highway.stations[0]!.distanceKm).toBeCloseTo(18.9, 1);
  expect((await search(area('test-town'), null)).coverage.case).toBe('area_not_covered');
  expect((await search(area('rest'), null)).coverage.case).toBe('rest_of_state');
  const village = await search({ kind: 'place', placeId: 'test-village' }, 25);
  expect([village.centre?.label, ids(village)]).toEqual(['Test Village', 'T9']);
  const town = await search({ kind: 'place', placeId: 'test-town' }, 50);
  expect(town.coverage.case).toBe('state_part_not_covered');
});

test('at launch the outside source is not shown', async () => {
  expect(ids(await search(at(0), 10))).toBe('T1,T2,T8');
  await expect(api.getStation('T4')).rejects.toMatchObject({ code: 'station_not_listed' });
});

test('counts follow case B2', async () => {
  mockApi.play('unchecked');
  const { areas } = await api.getState('test-state');
  expect(areas.map((one) => [one.slug, one.stationCount, one.networkCount])).toEqual([
    ['test-city', 5, 2],
    ['test-town', null, null],
    ['test-highway', 1, 1],
  ]);
});

test('failures have the codes of the contract', async () => {
  await expect(search(area('nowhere'), null)).rejects.toMatchObject({ code: 'area_not_found' });
  await expect(search({ kind: 'place', placeId: 'x' }, 10)).rejects.toMatchObject({
    code: 'place_not_found',
  });
  await expect(search(area('test-city'), 10)).rejects.toMatchObject({ status: 400 });
  await expect(api.searchPlaces('te')).rejects.toMatchObject({ code: 'invalid_request' });
  mockApi.play('places-down');
  await expect(api.searchPlaces('tes')).rejects.toMatchObject({ code: 'place_search_unavailable' });
  const response = await fetch('/api/v1/states/nowhere');
  check('Error', await response.json());
});

const good = {
  intent: 'new',
  origin: { kind: 'device', lat: 0, lon: 0 },
  radiusKm: 10,
  filters: first,
};
const inArea = { ...good, radiusKm: null, origin: area('test-city') };
const send = (path: string, body: unknown, type = 'application/json') =>
  fetch(`/api/v1${path}`, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test.each([
  ['/searches', good],
  ['/searches', inArea],
  // A choice that we no longer hold matches nothing, and is not an error.
  ['/searches', { ...good, filters: { ...first, networks: ['gone'], connectorTypes: ['GONE'] } }],
  ['/places/search', { text: '  tes  ' }],
  ['/events', { type: 'directions_pressed' }],
])('%s accepts %o', async (path, body) => {
  expect((await send(path, body)).ok).toBe(true);
});

test.each([
  ['/searches', { ...good, radiusKm: 7 }, 'radiusKm'],
  ['/searches', { ...good, radiusKm: null }, 'radiusKm'],
  ['/searches', { ...good, radiusKm: undefined }, 'radiusKm'],
  ['/searches', { ...inArea, radiusKm: 10 }, 'radiusKm'],
  ['/searches', { ...good, intent: 'again' }, 'intent'],
  ['/searches', { ...good, intent: undefined }, 'intent'],
  ['/searches', { ...good, filters: undefined }, 'filters'],
  ['/searches', { ...good, page: 2 }, 'page'],
  ['/searches', { ...good, origin: undefined }, 'origin'],
  ['/searches', { ...good, origin: { kind: 'device', lat: 91, lon: 0 } }, 'origin.lat'],
  ['/searches', { ...good, origin: { kind: 'device', lat: 0 } }, 'origin.lon'],
  ['/searches', { ...good, origin: { ...good.origin, accuracy: 5 } }, 'origin.accuracy'],
  ['/searches', { ...good, origin: { kind: 'place', placeId: 'A b' } }, 'origin.placeId'],
  ['/searches', { ...inArea, origin: { ...inArea.origin, area: 'a--b' } }, 'origin.area'],
  ['/searches', { ...good, filters: { ...first, minPowerKw: 8 } }, 'filters.minPowerKw'],
  ['/searches', { ...good, filters: { ...first, networks: ['N 1'] } }, 'filters.networks.0'],
  ['/searches', { ...good, filters: { ...first, networks: ['a', 'a'] } }, 'filters.networks'],
  ['/searches', { ...good, filters: { ...first, price: 1 } }, 'filters.price'],
  ['/places/search', { text: '  te  ' }, 'text'],
  ['/places/search', { text: 'a'.repeat(81) }, 'text'],
  ['/places/search', { text: 'test', limit: 3 }, 'limit'],
  ['/events', { type: 'page_opened' }, 'type'],
  ['/events', { type: 'station_opened', station: 'T1' }, 'station'],
])('%s refuses %o and names %s', async (path, body, field) => {
  const response = await send(path, body);
  expect(response.status).toBe(400);
  const answer = (await response.json()) as { error: { code: string; fields: { path: string }[] } };
  check('Error', answer);
  expect(answer.error.code).toBe('invalid_request');
  expect(answer.error.fields.map((one) => one.path)).toEqual([field]);
});

test('a body that is not JSON, too large or of another type is refused', async () => {
  expect((await send('/events', '{')).status).toBe(400);
  expect((await send('/events', 'null')).status).toBe(400);
  expect((await send('/events', JSON.stringify({ type: 'x'.repeat(9000) }))).status).toBe(413);
  expect((await send('/events', { type: 'station_opened' }, 'text/plain')).status).toBe(415);
});

test.each([
  ['/states/a--b', 400],
  ['/states/-', 400],
  ['/states/nowhere', 404],
  ['/stations/a_b', 400],
  ['/stations/none', 404],
  ['/stations/t1', 200],
  ['/site?lat=1', 400],
])('GET %s is answered with %i', async (path, status) => {
  expect((await fetch(`/api/v1${path}`)).status).toBe(status);
});
