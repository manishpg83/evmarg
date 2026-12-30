import { http, HttpResponse } from 'msw';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SearchRequest } from '../../app/api/client.ts';
import type { Scenario } from '../../app/mocks/scenarios.ts';
import { searchOrigin, type SearchOrigin } from '../../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';
import StationMap, { type MapState } from '../../map/StationMap.vue';
import { filters, firstFilters, forgetLastResult } from './search.ts';

// There is no WebGL in a test. StationMap.test.ts covers the map itself.
vi.mock('../../map/engine.ts', () => ({ openMap: () => Promise.reject(new Error('No map file')) }));

setUpPageTests();
beforeEach(() => {
  filters.value = firstFilters();
  forgetLastResult();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const device = (lat = 0): SearchOrigin => ({ kind: 'device', lat, lon: 0 });
const village: SearchOrigin = { kind: 'place', placeId: 'test-village', name: 'Test Village' };
const town: SearchOrigin = { kind: 'place', placeId: 'test-town', name: 'Test Town' };
const city = '/in/test-state/test-city';

const settled = (site: VueWrapper) =>
  vi.waitFor(
    () => {
      expect(site.find('main [data-loading]').exists()).toBe(false);
      expect(site.get('main').text()).not.toContain('Finding chargers');
    },
    { timeout: 3000 },
  );
async function open(from: SearchOrigin | string, ...mock: Scenario[]) {
  if (typeof from !== 'string') searchOrigin.value = from;
  const opened = await openPage(typeof from === 'string' ? from : '/search', { mock });
  await settled(opened.site);
  return opened;
}
const main = (site: VueWrapper): string => site.get('main').text();
const ids = (site: VueWrapper): string[] =>
  site.findAll('.card h3 a').map((link) => link.attributes('href')!.replace('/stations/', ''));
const searches = (): SearchRequest[] =>
  mockApi.requests
    .filter(({ path }) => path === '/searches')
    .map(({ body }) => body as SearchRequest);
const button = (site: VueWrapper, text: string) =>
  site.findAll('main button').find((one) => one.text().includes(text))!;
/** Waits for the search that follows a change. */
async function change(site: VueWrapper, act: () => Promise<unknown>): Promise<void> {
  const before = searches().length;
  await act();
  await vi.waitFor(() => expect(searches().length).toBeGreaterThan(before), { timeout: 3000 });
  await flushPromises();
  await settled(site);
}
const radius = (site: VueWrapper, km: number) =>
  change(site, () => site.get('[data-radius]').setValue(String(km)));

// The first test also loads the page's code, which takes seconds on a busy computer.
const slow = { timeout: 20_000 };
test('AC-3, AC-4: 10 km at first, with the nearest station first', slow, async () => {
  const { site } = await open(device());
  expect(ids(site)).toEqual(['T1', 'T2', 'T8']);
  const select = site.get<HTMLSelectElement>('[data-radius]');
  expect(select.element.value).toBe('10');
  expect(select.findAll('option').map((one) => one.text())).toEqual([
    '5 km',
    '10 km',
    '25 km',
    '50 km',
  ]);
  expect(main(site)).toContain('3 stations from 2 networks');
  expect(main(site)).toContain('Distance is straight line');
});

test.each([
  [5, ['T1', 'T2']],
  [25, ['T1', 'T2', 'T8', 'T5']],
  [50, ['T1', 'T2', 'T8', 'T5', 'T9']],
])('AC-3: within %s km', async (km, expected) => {
  const { site } = await open(device());
  await radius(site, km);
  expect(ids(site)).toEqual(expected);
});

test('AC-5, AC-51, AC-64: a card has all that is needed to compare', async () => {
  const { site } = await open(device());
  const card = site.get('.card').text();
  for (const part of [
    '1.1 km',
    'Test station T1',
    'Network N1',
    'CCS2, Type 2, up to 50 kW',
    'Operational at last check. No live status',
    'Directions',
  ]) {
    expect(card).toContain(part);
  }
});

test('AC-23, AC-49, AC-106: warnings and the road are in the list', async () => {
  const { site } = await open(device());
  await radius(site, 50);
  const card = (id: string): string =>
    site
      .findAll('.card')
      .find((one) => one.text().includes(`Test station ${id}`))!
      .text();
  expect(card('T1')).not.toContain('out of date');
  expect(card('T2')).toContain('This information may be out of date');
  expect(card('T8')).toContain('May not suit cars. Check the connector');
  expect(card('T9')).toContain('NH-T, towards Test City only');
});

test('AC-9, AC-12: the list grows by 20, and the map has every station from the start', async () => {
  const { site } = await open(device(), 'long-list');
  const all = (): string[] =>
    site
      .getComponent(StationMap)
      .props('stations')
      .map(({ id }) => id);
  const total = all().length;
  expect(total).toBe(48);
  expect(ids(site)).toHaveLength(20);
  await button(site, 'Show more (28 left)').trigger('click');
  await flushPromises();
  expect(ids(site)).toHaveLength(40);
  expect(document.activeElement).toBe(site.findAll('.card h3 a')[20]!.element);
  await button(site, 'Show more (8 left)').trigger('click');
  await flushPromises();
  expect(ids(site)).toEqual(all());
  expect(button(site, 'Show more')).toBeUndefined();
  expect(main(site)).toContain('Network not known');
});

test('AC-13 to AC-15: the same connector has to meet type and power', async () => {
  const { site } = await open(device());
  await change(site, () => site.get('input[value="TYPE_2"]').setValue(true));
  expect(ids(site)).toEqual(['T1', 'T2']);
  await change(site, () => site.findAll('input[type="radio"]')[2]!.setValue(true));
  expect(ids(site)).toEqual(['T2']);
  expect(searches().at(-1)!.filters).toMatchObject({ connectorTypes: ['TYPE_2'], minPowerKw: 22 });
});

test('AC-17: it counts what was left out for unknown power', async () => {
  const { site } = await open(device(), 'unchecked');
  await change(site, async () => {
    await site.get('input[value="TYPE_2"]').setValue(true);
    await site.findAll('input[type="radio"]')[2]!.setValue(true);
  });
  expect(main(site)).toContain('Left out: 1 station with unknown power.');
});

test('AC-16: out of service is hidden at first', async () => {
  const { site } = await open(device());
  expect(main(site)).toContain('Left out: 1 station reported out of service.');
  const hide = site.get<HTMLInputElement>('[data-part="more"] input');
  expect(hide.element.checked).toBe(true);
  await change(site, () => hide.setValue(false));
  expect(ids(site)).toEqual(['T1', 'T2', 'T8', 'T3']);
});

test('AC-47, AC-48: chargers for light vehicles are counted, and shown on request', async () => {
  const { site } = await open(device());
  const note = 'Left out: 1 station for two- and three-wheelers only.';
  expect(main(site)).toContain(note);
  await change(site, () => site.findAll('[data-part="more"] input')[1]!.setValue(true));
  expect(ids(site)).toEqual(['T1', 'T7', 'T2', 'T8']);
  expect(site.findAll('.card')[1]!.text()).toContain('Two- and three-wheelers only');
  expect(main(site)).not.toContain(note);
});

test('AC-48: no switch when we hold no such station', async () => {
  mockApi.use(
    http.get('*/api/v1/filters', () =>
      HttpResponse.json({
        networks: [],
        hasUnknownNetwork: false,
        connectorTypes: [],
        hasLightVehicleOnlyStations: false,
      }),
    ),
  );
  const { site } = await open(device());
  expect(site.findAll('[data-part="more"] input')).toHaveLength(1);
});

test('AC-52, AC-53: the network filter lists all, with none chosen', async () => {
  const { site } = await open(device(), 'long-list');
  const boxes = site.findAll<HTMLInputElement>('[data-part="network"] input');
  expect(site.findAll('[data-part="network"] label').map((one) => one.text())).toEqual([
    'N1',
    'N2',
    'N3',
    'Network not known',
  ]);
  expect(boxes.some(({ element }) => element.checked)).toBe(false);
  await change(site, () => boxes[3]!.setValue(true));
  expect(searches().at(-1)!.filters.networks).toEqual(['unknown']);
  expect(ids(site)).toHaveLength(5);
});

test('AC-18: one press clears every filter and keeps the radius', async () => {
  const { site } = await open(device());
  await radius(site, 25);
  await change(site, async () => {
    await site.get('input[value="n2"]').setValue(true);
    await site.get('[data-part="more"] input').setValue(false);
  });
  expect(main(site)).toContain('All filters (2 changed)');
  await change(site, () => button(site, 'Clear filters').trigger('click'));
  expect(searches().at(-1)).toMatchObject({ radiusKm: 25, filters: firstFilters() });
});

// It draws 40 stations twice, which took 6.5 seconds on a busy computer.
test('AC-18: Back from a station restores filters, radius, view and length', slow, async () => {
  const { site, router } = await open(device(), 'long-list');
  await change(site, async () => {
    await site.get('[data-radius]').setValue('25');
    await site.get('[data-part="more"] input').setValue(false);
  });
  await button(site, 'Show more').trigger('click');
  await button(site, 'Map').trigger('click');
  await router.push('/stations/T1');
  await vi.waitFor(() => expect(site.find('[data-radius]').exists()).toBe(false), slow);
  router.back();
  await vi.waitFor(() => expect(site.find('[data-radius]').exists()).toBe(true), slow);
  // At once, from memory, so that the position can be restored.
  expect(ids(site)).toHaveLength(40);
  await settled(site);
  expect(site.get<HTMLSelectElement>('[data-radius]').element.value).toBe('25');
  expect(button(site, 'Map').attributes('aria-pressed')).toBe('true');
  expect(filters.value.hideOutOfService).toBe(false);
  expect(ids(site)).toHaveLength(40);
});

test('AC-36: only the first search is new', async () => {
  const { site, router } = await open(device());
  await radius(site, 25);
  await router.push('/stations/T1');
  router.back();
  await vi.waitFor(() => expect(searches()).toHaveLength(3));
  expect(searches().map(({ intent }) => intent)).toEqual(['new', 'refine', 'refine']);
});

test('Quick changes give one search', async () => {
  const { site } = await open(device());
  await change(site, async () => {
    for (const km of [25, 50, 5]) await site.get('[data-radius]').setValue(String(km));
  });
  expect(searches().map(({ radiusKm }) => radiusKm)).toEqual([10, 5]);
});

test('Privacy: the tab keeps the filters, and no address has a position', async () => {
  const { site, router } = await open(device(0.01));
  await change(site, () => site.get('input[value="n1"]').setValue(true));
  expect(JSON.parse(sessionStorage.getItem('evmarg-filters')!)).toEqual(filters.value);
  expect(localStorage).toHaveLength(0);
  expect(router.currentRoute.value.fullPath).toBe('/search');
  expect(document.title).toBe('Search results - EVMarg');
});

test('AC-95: an area has no radius, and measures from its reference point', async () => {
  const { site } = await open(city);
  expect(site.get('h1').text()).toBe('Chargers in Test City');
  expect(ids(site)).toEqual(['T1', 'T2', 'T8', 'T5']);
  expect(site.find('[data-radius]').exists()).toBe(false);
  expect(main(site)).toContain('straight line from City centre');
  expect(searches()[0]).toMatchObject({ intent: 'new', radiusKm: null });
  expect(main(site)).not.toContain('partly covered');
});

const partly =
  'Test Highway is partly covered. We have not finished checking it, so some chargers may be missing';
test('AC-96: a partly covered area', async () => {
  const { site } = await open('/in/test-state/test-highway');
  expect(site.get('h1').text()).toBe('Chargers on Test Highway');
  expect(ids(site)).toEqual(['T9']);
  expect(main(site)).toContain(partly);
});

test('AC-100: a search from a partly covered area says so', async () => {
  const { site } = await open(device(0.3));
  expect(main(site)).toContain(partly);
});

test.each([
  ['test-town', 'Test Town', 'Test Town'],
  ['rest', 'Rest of Test State', 'the rest of Test State'],
])('AC-97: %s is not covered', async (area, title, name) => {
  const { site } = await open(`/in/test-state/${area}`);
  expect(site.get('h1').text()).toBe(title);
  expect(main(site)).toContain(
    `We do not cover ${name} yet. There may be chargers there that we do not list`,
  );
  expect(ids(site)).toEqual([]);
  expect(site.findAll('main .actions a').map((link) => link.attributes('href'))).toEqual([
    city,
    '/in/test-state/test-highway',
  ]);
});

test('AC-101: outside the areas, by position and by place', async () => {
  const text = 'outside the areas we cover. Only chargers in those areas are listed';
  const first = await open(device(0.6));
  expect(main(first.site)).toContain(`You are ${text}`);
  expect(main(first.site)).toContain('No station matches');
  first.site.unmount();
  const { site } = await open(village);
  await radius(site, 25);
  expect(ids(site)).toEqual(['T9']);
  expect(site.get('h1').text()).toBe('Chargers near Test Village');
  expect(main(site)).toContain(`Test Village is ${text}`);
  expect(main(site)).not.toMatch(/you are|near you/i);
});

test('AC-102: an uncovered part of a state, by position and by place', async () => {
  const first = await open(device(-1));
  expect(main(first.site)).toContain(
    'We do not cover this part of Test State yet. There may be chargers near you that we do not list',
  );
  first.site.unmount();
  const { site } = await open(town);
  expect(main(site)).toContain(
    'We do not cover Test Town yet. There may be chargers there that we do not list',
  );
  expect(main(site)).not.toMatch(/near you/i);
  expect(button(site, 'List')).toBeUndefined();
  const see = site.findAll('main a').find((link) => link.text() === 'See covered areas')!;
  expect(see.attributes('href')).toBe('/in/test-state');
});

test.each<[Scenario[], string, string]>([
  [[], 'parts of Test State', '/in/test-state'],
  [['two-states'], 'parts of Test State and parts of Test State 2', '/states'],
])('AC-103, AC-104: another state %s', async (mock, parts, href) => {
  const { site } = await open(device(3), ...mock);
  await vi.waitFor(() =>
    expect(main(site)).toContain(`We do not cover this state yet. We currently cover ${parts}`),
  );
  const see = site.findAll('main a').find((link) => link.text() === 'See covered areas')!;
  expect(see.attributes('href')).toBe(href);
});

test.each<[SearchOrigin | string, string]>([
  [device(), 'Finding chargers near you'],
  [village, 'Finding chargers near Test Village'],
  [city, 'Finding chargers in this area'],
])('AC-119: the loading text', async (from, text) => {
  if (typeof from !== 'string') searchOrigin.value = from;
  const { site } = await openPage(typeof from === 'string' ? from : '/search', {
    mock: ['never-answers'],
  });
  expect(site.get('main [data-loading]').text()).toBe(text);
});

test('FC-3: no match offers a wider radius and to clear the filters', async () => {
  filters.value = { ...firstFilters(), connectorTypes: ['CCS2'], minPowerKw: 100 };
  const { site } = await open(device());
  expect(main(site)).toContain('We do not include every network or station');
  expect(button(site, 'Clear filters')).toBeDefined();
  await change(site, () => button(site, 'Search within 25 km').trigger('click'));
  expect(ids(site)).toEqual(['T5']);
});

test('FC-3: at 50 km, and in an area, there is no wider radius', async () => {
  filters.value = { ...firstFilters(), connectorTypes: ['TYPE_2'], minPowerKw: 100 };
  const { site } = await open(device());
  await radius(site, 50);
  expect(main(site)).toContain('No station matches');
  expect(button(site, 'Search within')).toBeUndefined();
  site.unmount();
  const second = await open(city);
  expect(main(second.site)).toContain('No station matches');
  expect(button(second.site, 'Search within')).toBeUndefined();
});

test.each<[Scenario, string]>([
  ['offline', 'You appear to be offline. These are the results of your last search.'],
  ['limit', 'Too many searches in a short time.'],
  ['server-error', 'so we could not update the results'],
])('FC-5, FC-12: %s keeps the results, and they can be tried again', async (mock, text) => {
  const { site } = await open(device());
  if (mock === 'offline') vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  mockApi.play(mock);
  await radius(site, 25);
  expect(main(site)).toContain(text);
  expect(ids(site)).toEqual(['T1', 'T2', 'T8']);
  vi.restoreAllMocks();
  mockApi.play();
  // Without the event "online", which would search again by itself.
  await button(site, 'Try again').trigger('click');
  await vi.waitFor(() => expect(ids(site)).toContain('T5'));
  if (mock === 'offline') dispatchEvent(new Event('online'));
  await vi.waitFor(() => expect(main(site)).not.toContain(text));
});

test('A first search that fails is still the new one when it is tried again', async () => {
  const { site } = await open(device(), 'server-error');
  expect(main(site)).toContain('This does not mean there are no chargers.');
  mockApi.play();
  const again = button(site, 'Try again');
  (again.element as HTMLElement).focus();
  await again.trigger('click');
  await vi.waitFor(() => expect(ids(site)).toHaveLength(3));
  expect(searches().map(({ intent }) => intent)).toEqual(['new', 'new']);
  expect(document.activeElement).toBe(site.get('h1').element);
});

test('FC-5: Back from a station keeps the list that a failed change left', async () => {
  const { site, router } = await open(device());
  mockApi.play('server-error');
  await radius(site, 25);
  await router.push('/stations/T1');
  router.back();
  await vi.waitFor(() => expect(site.find('[data-radius]').exists()).toBe(true));
  expect(ids(site)).toEqual(['T1', 'T2', 'T8']);
  await vi.waitFor(() => expect(main(site)).toContain('Your last results are still shown'));
  expect(ids(site)).toEqual(['T1', 'T2', 'T8']);
  expect(site.get<HTMLSelectElement>('[data-radius]').element.value).toBe('25');
  mockApi.play();
  await button(site, 'Try again').trigger('click');
  await vi.waitFor(() => expect(ids(site)).toEqual(['T1', 'T2', 'T8', 'T5']));
});

test('A new search from the same point does not start with the results of other filters', async () => {
  const first = await open(device());
  first.site.unmount();
  filters.value = { ...firstFilters(), connectorTypes: ['TYPE_2'] };
  const { site } = await openPage('/search', { mock: ['never-answers'] });
  expect(site.find('[data-radius]').exists()).toBe(true);
  expect(ids(site)).toEqual([]);
});

test('Leaving the page right after a change sends no search', async () => {
  const { site, router } = await open(device());
  await site.get('[data-radius]').setValue('25');
  await router.push('/stations/T1');
  await new Promise((done) => setTimeout(done, 500));
  expect(searches()).toHaveLength(1);
});

const noMap = 'The map is unavailable';
/** Until the function that it returns is called. */
function siteFails(): () => void {
  let down = true;
  mockApi.use(
    http.get('*/api/v1/site', () => {
      if (!down) return undefined;
      const error = { code: 'internal_error', message: 'x', fields: [], requestId: '1' };
      return HttpResponse.json({ error }, { status: 500 });
    }),
  );
  return () => (down = false);
}
const mapSettings = (site: VueWrapper) => site.getComponent(StationMap).props('settings');

test('FC-6: "Try again" after a failed search brings the map back too', async () => {
  const siteWorks = siteFails();
  searchOrigin.value = device();
  const { site } = await openPage('/search', { mock: ['server-error'] });
  await vi.waitFor(() => expect(button(site, 'Try again')).toBeDefined());
  await vi.waitFor(() => expect(mapSettings(site)).toBeNull());
  mockApi.play();
  siteWorks();
  await button(site, 'Try again').trigger('click');
  await vi.waitFor(() => expect(ids(site)).toHaveLength(3));
  await vi.waitFor(() => expect(mapSettings(site)).toBeTruthy());
  expect(main(site)).not.toContain(noMap);
});

test('FC-6: "Try again" with old results brings the map back too', async () => {
  const siteWorks = siteFails();
  const { site } = await open(device());
  mockApi.play('server-error');
  await radius(site, 25);
  expect(site.findAll('.messages button')).toHaveLength(1);
  mockApi.play();
  siteWorks();
  await button(site, 'Try again').trigger('click');
  await vi.waitFor(() => expect(ids(site)).toContain('T5'));
  await vi.waitFor(() => expect(mapSettings(site)).toBeTruthy());
});

test('FC-6: when only the map settings failed, they can be tried again', async () => {
  const siteWorks = siteFails();
  const { site } = await open(device());
  await vi.waitFor(() => expect(main(site)).toContain(noMap));
  expect(ids(site)).toHaveLength(3);
  mockApi.play();
  siteWorks();
  const again = button(site, 'Try again');
  (again.element as HTMLElement).focus();
  await again.trigger('click');
  await vi.waitFor(() => expect(mapSettings(site)).toBeTruthy());
  await vi.waitFor(() => expect(main(site)).not.toContain(noMap));
  expect(document.activeElement).toBe(site.get('h1').element);
  expect(searches()).toHaveLength(1);
});

test('After Back the message about the map is there with the list, until the map works', async () => {
  const { site, router } = await open(device());
  const tell = async (state: MapState): Promise<void> => {
    site.getComponent(StationMap).vm.$emit('state', state);
    await flushPromises();
  };
  await tell('failed');
  expect(main(site)).toContain(noMap);
  await router.push('/stations/T1');
  router.back();
  await vi.waitFor(() => expect(site.find('[data-radius]').exists()).toBe(true));
  // At once. Later it would push the list down after the position has been restored.
  expect(ids(site)).toHaveLength(3);
  expect(main(site)).toContain(noMap);
  await tell('loading');
  expect(main(site)).toContain(noMap);
  await tell('ready');
  expect(main(site)).not.toContain(noMap);
});

test('After Back "Try again" for the map settings is there with the list', async () => {
  const siteWorks = siteFails();
  const { site, router } = await open(device());
  await vi.waitFor(() => expect(button(site, 'Try again')).toBeDefined());
  await router.push('/stations/T1');
  // Nothing has failed again yet when the position is restored.
  mockApi.play('never-answers');
  siteWorks();
  router.back();
  await vi.waitFor(() => expect(site.find('[data-radius]').exists()).toBe(true));
  expect(ids(site)).toHaveLength(3);
  expect(main(site)).toContain(noMap);
  expect(button(site, 'Try again')).toBeDefined();
});

test('FC-6: without a map the list says so and works', async () => {
  const { site } = await open(device(), 'no-map');
  await vi.waitFor(() =>
    expect(main(site)).toContain(
      'The map is unavailable. The list, filters and directions still work.',
    ),
  );
  expect(ids(site)).toHaveLength(3);
});

test('FC-10: an unknown area', async () => {
  const { site } = await open('/in/test-state/nowhere');
  expect(site.get('h1').text()).toBe('Page not found');
  expect(main(site)).toContain('We do not have an area at this web address.');
});

test('FC-4: a place that is gone', async () => {
  const { site } = await open({ kind: 'place', placeId: 'gone', name: 'Gone' });
  await vi.waitFor(() =>
    expect(main(site)).toContain('We could not find that place in Test State.'),
  );
});

test('The filter panel opens at the pressed filter and gives the focus back', async () => {
  const { site } = await open(device());
  const opener = button(site, 'Connector');
  await opener.trigger('click');
  expect(site.get<HTMLDialogElement>('dialog').element.open).toBe(true);
  expect(document.activeElement).toBe(site.get('[data-part="connector"] input').element);
  await button(site, 'Show 3 stations').trigger('click');
  expect(site.get<HTMLDialogElement>('dialog').element.open).toBe(false);
  expect(document.activeElement).toBe(opener.element);
});

test('AC-55: the results link to the networks', async () => {
  const { site } = await open(device());
  expect(main(site)).toContain('Not every charger is listed.');
  expect(site.find('main .notes a[href="/networks"]').exists()).toBe(true);
});

test('FC-5: a first search without a connection works again by itself when it is back', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const { site } = await open(device(), 'offline');
  expect(main(site)).toContain('You appear to be offline');
  expect(ids(site)).toEqual([]);
  online.mockReturnValue(true);
  mockApi.play();
  dispatchEvent(new Event('online'));
  await vi.waitFor(() => expect(ids(site)).toEqual(['T1', 'T2', 'T8']));
  expect(main(site)).not.toContain('You appear to be offline');
});

test('Without the choices of networks and connectors, the other filters and "Try again" work', async () => {
  mockApi.use(http.get('*/api/v1/filters', () => HttpResponse.error(), { once: true }));
  const { site } = await open(device());
  const panel = site.get('dialog');
  await vi.waitFor(() =>
    expect(panel.text()).toContain('we could not load the networks and connectors'),
  );
  await change(site, () => panel.get('[data-part="more"] input').setValue(false));
  expect(ids(site)).toEqual(['T1', 'T2', 'T8', 'T3']);
  mockApi.play();
  await panel
    .findAll('button')
    .find((one) => one.text() === 'Try again')!
    .trigger('click');
  await vi.waitFor(() => expect(panel.find('input[value="CCS2"]').exists()).toBe(true));
});

test('AC-7: the map gets the chosen place as its point, and a position without a name', async () => {
  const first = await open(village);
  expect(first.site.getComponent(StationMap).props('point')).toMatchObject({
    lat: 0.6,
    label: 'Test Village',
  });
  first.site.unmount();
  const { site } = await open(device());
  expect(site.getComponent(StationMap).props('point')).toEqual({ lat: 0, lon: 0 });
});

test('AC-47, AC-55: in map view the notes are below the map', async () => {
  const { site } = await open(device());
  expect(site.find('.under').exists()).toBe(false);
  await button(site, 'Map').trigger('click');
  const notes = site.get('.under').text();
  expect(notes).toContain('Left out: 1 station for two- and three-wheelers only.');
  expect(notes).toContain('Not every charger is listed.');
});

test('AC-70: the page in Hindi has every text', async () => {
  searchOrigin.value = device();
  const { site } = await openPage('/search', { locale: 'hi-test' });
  await vi.waitFor(() => expect(site.findAll('.card')).toHaveLength(3));
  expect(site.get('h1').text()).toBe('आपके पास के चार्जर');
});
