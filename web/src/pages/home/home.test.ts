import { http, HttpResponse } from 'msw';
import type { DOMWrapper, VueWrapper } from '@vue/test-utils';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Place } from '../../app/api/client.ts';
import type { Scenario } from '../../app/mocks/scenarios.ts';
import { searchOrigin } from '../../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';

setUpPageTests();
// The usual limits of 1 and 5 seconds are too short on a busy computer.
vi.setConfig({ testTimeout: 30_000 });
const waitFor = (seen: () => void) => vi.waitFor(seen, { timeout: 10_000 });

type Found = (position: { coords: { latitude: number; longitude: number } }) => void;
type Failed = (problem: { code: number }) => void;
const ask = vi.fn<(found: Found, failed: Failed, options: PositionOptions) => void>();
const answer = {
  found: (attempt = 0) =>
    ask.mock.calls[attempt]![0]({ coords: { latitude: 0.01, longitude: 0.02 } }),
  failed: (code: number, attempt = 0) => ask.mock.calls[attempt]![1]({ code }),
};

beforeEach(() => {
  ask.mockReset();
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: ask },
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'geolocation');
});

async function openHome(...mock: Scenario[]) {
  const opened = await openPage('/', { mock });
  await waitFor(() => expect(opened.site.find('main [data-loading]').exists()).toBe(false));
  return opened;
}
const useButton = (site: VueWrapper): DOMWrapper<Element> => site.find('[data-use-location]');
const suggestions = (site: VueWrapper): string[] =>
  site.findAll('form li').map((line) => line.text());
const placeSearches = (): unknown[] =>
  mockApi.requests.filter(({ path }) => path === '/places/search').map(({ body }) => body);

async function type(site: VueWrapper, text: string): Promise<void> {
  await site.get('#place').setValue(text);
  await vi.advanceTimersByTimeAsync(250);
  await flushPromises();
}

test('AC-99: it says which parts of a state are covered, before any search', async () => {
  const { site } = await openHome();
  expect(site.get('main h2').text()).toBe('Now covering parts of Test State');
  expect(site.findAll('main section:last-child li').map((line) => line.text())).toEqual([
    'Test CityVerified',
    'Test HighwayPartly covered',
  ]);
  const links = site.findAll('main section:last-child a').map((link) => link.attributes('href'));
  expect(links).toEqual([
    '/in/test-state/test-city',
    '/in/test-state/test-highway',
    '/in/test-state',
  ]);
});

test('AC-104: two states are both named', async () => {
  const { site } = await openHome('two-states');
  expect(site.get('main h2').text()).toBe(
    'Now covering parts of Test State and parts of Test State 2',
  );
  expect(site.text()).toContain('See all areas in Test State 2');
});

test('without a covered area it does not claim one', async () => {
  const { site } = await openHome('nothing-covered');
  expect(site.get('main h2').text()).toBe('We do not cover any area yet');
  expect(site.text()).not.toContain('Now covering');
});

test('search still works when the areas cannot be loaded, and they can be asked for again', async () => {
  const { site } = await openHome('server-error');
  expect(site.get('main [role=alert]').text()).toContain('could not load the areas we cover');
  expect(useButton(site).exists()).toBe(true);
  mockApi.play();
  await site.get('main section:last-child button').trigger('click');
  await waitFor(() => expect(site.text()).toContain('Now covering parts of Test State'));
});

test('AC-1: the location is asked for only after the press, and leads to the results', async () => {
  const { site, router } = await openHome();
  await type(site, 'tes');
  expect(ask).not.toHaveBeenCalled();
  await useButton(site).trigger('click');
  expect(ask).toHaveBeenCalledOnce();
  expect(ask.mock.calls[0]![2].timeout).toBe(10_000);
  expect(useButton(site).text()).toBe('Finding your location');
  expect(useButton(site).attributes('aria-disabled')).toBe('true');
  await useButton(site).trigger('click');
  expect(ask).toHaveBeenCalledOnce();

  answer.found();
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toEqual({ kind: 'device', lat: 0.01, lon: 0.02 });
  expect(router.currentRoute.value.fullPath).toBe('/search');
});

test('AC-8, FC-1: after a refusal the cursor is in the place field, and a place can be chosen', async () => {
  const { site, router } = await openHome();
  await useButton(site).trigger('click');
  answer.failed(1);
  await flushPromises();
  expect(site.get('.message').text()).toContain('access was refused');
  expect(site.get('.message a').attributes('href')).toBe('/states');
  expect(document.activeElement?.id).toBe('place');
  await type(site, 'Test T');
  await site.get('form li a').trigger('click');
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toEqual({ kind: 'place', placeId: 'test-town', name: 'Test Town' });
});

test.each(['main section:last-child', 'main h1', 'main'])(
  'FC-1: after a refusal the cursor is in the place field, also when %s had the focus',
  async (part) => {
    const { site } = await openHome();
    await useButton(site).trigger('click');
    // As a press on plain text does: the focus goes to the nearest part around it that can have it.
    const pressed = site.get<HTMLElement>(part).element;
    pressed.closest<HTMLElement>('[tabindex]')!.focus();
    expect(document.activeElement).not.toBe(document.body);
    answer.failed(1);
    await flushPromises();
    expect(document.activeElement?.id).toBe('place');
  },
);

test('FC-1: after a refusal the cursor stays on a link that the driver has gone to', async () => {
  const { site } = await openHome();
  await useButton(site).trigger('click');
  const link = site.get<HTMLElement>('main section:last-child a').element;
  link.focus();
  answer.failed(1);
  await flushPromises();
  expect(document.activeElement).toBe(link);
});

test('FC-1: after 10 seconds without an answer it stops waiting, but takes a late one', async () => {
  const { site, router } = await openHome();
  await useButton(site).trigger('click');
  await vi.advanceTimersByTimeAsync(9_900);
  expect(site.text()).toContain('This can take up to 10 seconds');
  await vi.advanceTimersByTimeAsync(200);
  expect(site.get('.message').text()).toContain('We could not find your location');
  expect(document.activeElement?.id).toBe('place');
  answer.found();
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
});

test('a browser without location says that it was not found', async () => {
  const { site } = await openHome();
  Reflect.deleteProperty(navigator, 'geolocation');
  await useButton(site).trigger('click');
  expect(site.get('.message').text()).toContain('We could not find your location');
});

test('typing a place stops the search for the location', async () => {
  const { site, router } = await openHome();
  await useButton(site).trigger('click');
  await type(site, 'te');
  expect(useButton(site).text()).toBe('Use my location');
  answer.found();
  answer.failed(1);
  await flushPromises();
  expect(router.currentRoute.value.name).toBe('home');
  expect(site.find('.message').exists()).toBe(false);
  expect(searchOrigin.value).toBeNull();
});

test('"Use my location" overrules a Search that is still running', async () => {
  const { site, router } = await openHome();
  let release = (): void => undefined;
  const wait = new Promise<void>((resolve) => (release = resolve));
  const place = { id: 'test-city', name: 'Test City', context: 'D1', covered: true };
  mockApi.use(
    http.post('*/api/v1/places/search', async () => {
      await wait;
      return HttpResponse.json({ places: [place] });
    }),
  );
  await site.get('#place').setValue('test city');
  await site.get('form').trigger('submit');
  (useButton(site).element as HTMLElement).focus();
  await useButton(site).trigger('click');
  release();
  await waitFor(() => expect(suggestions(site)).toEqual(['Test City']));
  await flushPromises();
  expect(searchOrigin.value).toBeNull();
  expect(useButton(site).text()).toBe('Finding your location');
  expect(document.activeElement).toBe(useButton(site).element);
  answer.found();
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toMatchObject({ kind: 'device' });
});

test.each([
  ['an incomplete name', 'test', 'Test City'],
  ['an empty field', '', 'Use my location'],
])('Search with %s overrules "Use my location"', async (_what, text, focused) => {
  const { site, router } = await openHome();
  if (text) await type(site, text);
  (useButton(site).element as HTMLElement).focus();
  await useButton(site).trigger('click');
  await site.get('form').trigger('submit');
  await flushPromises();
  expect(useButton(site).text()).toBe('Use my location');
  // Neither a late position nor a late refusal changes anything.
  answer.found();
  answer.failed(1);
  await flushPromises();
  expect(searchOrigin.value).toBeNull();
  expect(site.find('.message').exists()).toBe(false);
  expect(suggestions(site)).toHaveLength(text ? 3 : 0);
  expect(site.get('#place-message').text()).toBe(
    text ? '3 places found' : 'Type at least 3 letters of the place.',
  );
  expect(document.activeElement?.textContent).toContain(focused);

  // Pressed again, "Use my location" is the later one.
  await useButton(site).trigger('click');
  expect(ask).toHaveBeenCalledTimes(2);
  answer.found(0);
  expect(searchOrigin.value).toBeNull();
  answer.found(1);
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toMatchObject({ kind: 'device' });
});

test('Search with a complete name overrules "Use my location", also when the position comes first', async () => {
  const { site, router } = await openHome();
  await site.get('#place').setValue('test city');
  await useButton(site).trigger('click');
  await site.get('form').trigger('submit');
  answer.found();
  expect(searchOrigin.value).toBeNull();
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toMatchObject({ kind: 'place', placeId: 'test-city' });
});

test('Search overrules a position that comes after the 10 seconds, and the message stays', async () => {
  const { site } = await openHome();
  await type(site, 'test');
  await useButton(site).trigger('click');
  await vi.advanceTimersByTimeAsync(10_000);
  await site.get('form').trigger('submit');
  await flushPromises();
  answer.found();
  expect(searchOrigin.value).toBeNull();
  expect(site.get('.message').text()).toContain('We could not find your location');
  expect(document.activeElement?.textContent).toContain('Test City');
});

test('"Try again" for places overrules "Use my location"', async () => {
  const { site } = await openHome();
  mockApi.play('places-down');
  await type(site, 'tes');
  await useButton(site).trigger('click');
  mockApi.play();
  await site.get('#place-message button').trigger('click');
  await waitFor(() => expect(suggestions(site)).toHaveLength(3));
  answer.found();
  expect(searchOrigin.value).toBeNull();
});

/** Home whose results page keeps loading until arrive() is called. */
async function openHomeWithSlowResults(...mock: Scenario[]) {
  const opened = await openHome(...mock);
  const { router } = opened;
  let arrive = (): void => undefined;
  let loading = 0;
  const wait = new Promise<void>((resolve) => (arrive = resolve));
  // The router waits here just as it does for the download of the page.
  const { components } = router.getRoutes().find(({ name }) => name === 'search')!;
  const load = components!.default as () => Promise<unknown>;
  components!.default = (async () => {
    loading++;
    await wait;
    return load();
  }) as never;
  const ended = vi.fn();
  router.afterEach((to) => void (to.name === 'search' && ended()));
  return {
    ...opened,
    isLoading: (times = 1) => waitFor(() => expect(loading).toBe(times)),
    /** Lets the page arrive, and waits until the router has dealt with each press. */
    arrive: async (times = 1) => {
      arrive();
      await waitFor(() => expect(ended).toHaveBeenCalledTimes(times));
      await flushPromises();
    },
  };
}

test.each([
  ['Search with an incomplete name', 'test', 'form', 'submit', 'Test City'],
  ['Search with a too short name', 'te', 'form', 'submit', ''],
  ['typing', 'test', '#place', 'input', ''],
])(
  'FC-1: %s also wins while the results for a position are loading',
  async (_what, text, part, event, focused) => {
    const { site, router, isLoading, arrive } = await openHomeWithSlowResults();
    const before = { kind: 'place', placeId: 'test-town', name: 'Test Town' } as const;
    searchOrigin.value = before;
    await type(site, text);
    await useButton(site).trigger('click');
    answer.found();
    await isLoading();
    expect(searchOrigin.value).toMatchObject({ kind: 'device' });
    await vi.advanceTimersByTimeAsync(500);
    expect(site.get('.opening').text()).not.toBe('');

    await site.get(part).trigger(event);
    await flushPromises();
    expect(site.find('.opening').exists()).toBe(false);
    await arrive();
    expect(router.currentRoute.value.name).toBe('home');
    // /search still belongs to the search before, for Forward.
    expect(searchOrigin.value).toEqual(before);
    expect(suggestions(site)).toHaveLength(text === 'test' ? 3 : 0);
    if (focused) expect(document.activeElement?.textContent).toContain(focused);

    // The next search is not held up.
    await useButton(site).trigger('click');
    answer.found(1);
    await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
    expect(searchOrigin.value).toMatchObject({ kind: 'device' });
  },
);

test('"Try again" for places also wins while the results for a position are loading', async () => {
  const { site, router, isLoading, arrive } = await openHomeWithSlowResults();
  mockApi.play('places-down');
  await type(site, 'tes');
  await useButton(site).trigger('click');
  answer.found();
  await isLoading();
  mockApi.play();
  await site.get('#place-message button').trigger('click');
  await waitFor(() => expect(suggestions(site)).toHaveLength(3));
  await arrive();
  expect(router.currentRoute.value.name).toBe('home');
  expect(searchOrigin.value).toBeNull();
});

test('Search with a complete name replaces the results for a position that are loading', async () => {
  const { site, router, isLoading, arrive } = await openHomeWithSlowResults();
  await type(site, 'test city');
  await useButton(site).trigger('click');
  answer.found();
  await isLoading();
  await site.get('form').trigger('submit');
  await isLoading(2);
  await vi.advanceTimersByTimeAsync(500);
  expect(site.get('.opening').text()).not.toBe('');
  await arrive(2);
  expect(router.currentRoute.value.name).toBe('search');
  expect(searchOrigin.value).toMatchObject({ kind: 'place', placeId: 'test-city' });
});

test('"Use my location" wins while the results for a place are loading', async () => {
  const { site, router, isLoading, arrive } = await openHomeWithSlowResults();
  await type(site, 'test city');
  await site.get('form').trigger('submit');
  await isLoading();
  await useButton(site).trigger('click');
  await arrive();
  expect(router.currentRoute.value.name).toBe('home');
  expect(useButton(site).text()).toBe('Finding your location');
  answer.found();
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toMatchObject({ kind: 'device' });
});

test('"Use my location" pressed again while its results are loading does not start over', async () => {
  const { site, router, isLoading, arrive } = await openHomeWithSlowResults();
  await useButton(site).trigger('click');
  answer.found();
  await isLoading();
  await useButton(site).trigger('click');
  expect(ask).toHaveBeenCalledOnce();
  await arrive();
  expect(router.currentRoute.value.name).toBe('search');
});

test('typing does not stop another page that was chosen while the results are loading', async () => {
  const { site, router, isLoading, arrive } = await openHomeWithSlowResults();
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => (open = resolve));
  router.beforeEach(async (to) => {
    if (to.name === 'privacy') await wait;
  });
  await useButton(site).trigger('click');
  answer.found();
  await isLoading();
  void router.push('/privacy');
  await flushPromises();
  await type(site, 'tes');
  open();
  await waitFor(() => expect(router.currentRoute.value.name).toBe('privacy'));
  await arrive();
  expect(router.currentRoute.value.name).toBe('privacy');
});

test('a chosen suggestion overrules a Search that is still running', async () => {
  const { site, router, isLoading, arrive } = await openHomeWithSlowResults();
  await type(site, 'test');
  let release = (): void => undefined;
  const wait = new Promise<void>((resolve) => (release = resolve));
  const place = { id: 'test-city', name: 'Test City', context: 'D1', covered: true };
  mockApi.use(
    http.post('*/api/v1/places/search', async () => {
      await wait;
      return HttpResponse.json({ places: [place] });
    }),
  );
  await site.get('#place').setValue('test city');
  await site.get('form').trigger('submit');
  await site.findAll('form li a')[1]!.trigger('click');
  await isLoading();
  release();
  await waitFor(() => expect(suggestions(site)).toEqual(['Test City']));
  await flushPromises();
  await arrive();
  expect(router.currentRoute.value.name).toBe('search');
  expect(searchOrigin.value).toMatchObject({ placeId: 'test-town' });
});

test('a position that arrives after leaving the page changes nothing', async () => {
  const { site, router } = await openHome();
  await useButton(site).trigger('click');
  await router.push('/privacy');
  answer.found();
  await flushPromises();
  expect(router.currentRoute.value.name).toBe('privacy');
  expect(searchOrigin.value).toBeNull();
});

test('AC-105: suggestions come after three characters, with "Not yet covered" where it applies', async () => {
  const { site } = await openHome();
  await type(site, ' te ');
  expect(placeSearches()).toEqual([]);
  await type(site, 'tes');
  expect(suggestions(site)).toEqual([
    'Test City',
    'Test TownNot yet covered',
    'Test VillageNot yet covered',
  ]);
  expect(site.get('#place-message').text()).toBe('3 places found');
  expect(site.get('form').text()).toContain('© OpenStreetMap contributors');
  await type(site, 'te');
  expect(suggestions(site)).toEqual([]);
});

test('it waits for a pause in typing, and ignores spaces around the text', async () => {
  const { site } = await openHome();
  await site.get('#place').setValue('tes');
  await vi.advanceTimersByTimeAsync(200);
  await type(site, 'test v');
  await type(site, 'test v ');
  expect(placeSearches()).toEqual([{ text: 'test v' }]);
  expect(site.get('#place-message').text()).toBe('1 place found');
});

test('an older answer never replaces a newer one', async () => {
  const { site } = await openHome();
  let release = (): void => undefined;
  const wait = new Promise<void>((resolve) => (release = resolve));
  mockApi.use(
    http.post(
      '*/api/v1/places/search',
      async () => {
        await wait;
        return HttpResponse.json({ places: [] });
      },
      { once: true },
    ),
  );
  await type(site, 'zzz');
  await type(site, 'test v');
  release();
  await flushPromises();
  expect(suggestions(site)).toEqual(['Test VillageNot yet covered']);
});

test('two places with one name also show their district', async () => {
  const { site } = await openHome();
  const place = (id: string, name: string, context: string): Place => ({
    id,
    name,
    context,
    covered: true,
  });
  const places = [place('a', 'Rampur', 'D1'), place('b', 'Rampur', 'D2'), place('c', 'Rama', 'D3')];
  mockApi.use(http.post('*/api/v1/places/search', () => HttpResponse.json({ places })));
  await type(site, 'rampur');
  expect(suggestions(site)).toEqual(['RampurD1', 'RampurD2', 'Rama']);
  // The name alone does not say which one, so the driver chooses.
  await site.get('form').trigger('submit');
  await flushPromises();
  expect(searchOrigin.value).toBeNull();
  expect(document.activeElement?.textContent).toContain('D1');
});

test('Search opens a place typed in full, and otherwise leads to the suggestions', async () => {
  const { site, router } = await openHome();
  await site.get('#place').setValue('te');
  await site.get('form').trigger('submit');
  expect(site.get('#place-message').text()).toBe('Type at least 3 letters of the place.');
  await site.get('#place').setValue('test');
  // Without waiting for the pause
  await site.get('form').trigger('submit');
  await flushPromises();
  await waitFor(() => expect(document.activeElement?.textContent).toContain('Test City'));
  expect(router.currentRoute.value.name).toBe('home');
  await site.get('#place').setValue('test city ');
  await site.get('form').trigger('submit');
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toMatchObject({ placeId: 'test-city', name: 'Test City' });
});

test.each([
  [[], 'We could not find that place in Test State. Check'],
  [['two-states'], 'We could not find that place in Test State or Test State 2. Check'],
  [['nothing-covered'], 'We could not find that place. Check'],
] as [Scenario[], string][])('FC-4: an unknown place, with %j', async (mock, words) => {
  const { site } = await openHome(...mock);
  await type(site, 'Tst Cty');
  expect(site.get('#place-message').text()).toContain(words);
  expect(site.get('#place-message a').attributes('href')).toBe('/states');
  expect(site.get<HTMLInputElement>('#place').element.value).toBe('Tst Cty');
});

test.each([
  ['places-down', 'Place search is unavailable right now'],
  ['server-error', 'Place search is unavailable right now'],
  ['limit', 'Too many requests in a short time'],
] as [Scenario, string][])(
  'FC-7, FC-12: %s is explained and can be tried again',
  async (mock, words) => {
    const { site } = await openHome();
    mockApi.play(mock);
    await type(site, 'tes');
    expect(site.get('#place-message').text()).toContain(words);
    mockApi.play();
    await site.get('#place-message button').trigger('click');
    await waitFor(() => expect(suggestions(site)).toHaveLength(3));
  },
);

test.each(['places-down', 'limit', 'offline'] as Scenario[])(
  'FC-5, FC-7: after %s, Search asks again for the same text',
  async (mock) => {
    const { site, router } = await openHome();
    mockApi.play(mock);
    await type(site, 'test city');
    expect(placeSearches()).toHaveLength(1);
    // Still down: it asks, and the message stays.
    await site.get('form').trigger('submit');
    await waitFor(() => expect(placeSearches()).toHaveLength(2));
    await flushPromises();
    expect(site.find('#place-message .message').exists()).toBe(true);
    mockApi.play();
    await site.get('form').trigger('submit');
    await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
    expect(searchOrigin.value).toMatchObject({ placeId: 'test-city' });
  },
);

test('FC-7: after "Try again" for places the keyboard goes on from the place field', async () => {
  const { site } = await openHome();
  mockApi.play('places-down');
  await type(site, 'tes');
  const again = site.get<HTMLElement>('#place-message button');
  again.element.focus();
  await again.trigger('click');
  await waitFor(() => expect(placeSearches()).toHaveLength(2));
  await flushPromises();
  // It failed again, so the button is still there.
  expect(document.activeElement).toBe(again.element);
  mockApi.play();
  await again.trigger('click');
  await waitFor(() => expect(suggestions(site)).toHaveLength(3));
  expect(document.activeElement?.id).toBe('place');
});

test('"Try again" for places leaves the keyboard where the driver has moved it', async () => {
  const { site } = await openHome();
  mockApi.play('places-down');
  await type(site, 'tes');
  mockApi.play();
  await site.get('#place-message button').trigger('click');
  (useButton(site).element as HTMLElement).focus();
  await waitFor(() => expect(suggestions(site)).toHaveLength(3));
  expect(document.activeElement).toBe(useButton(site).element);
});

test('FC-5: after "Try again" for the location the keyboard goes on from its button', async () => {
  const { site } = await openHome();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await useButton(site).trigger('click');
  online.mockReturnValue(true);
  const again = site.get<HTMLElement>('.message button');
  again.element.focus();
  await again.trigger('click');
  await flushPromises();
  expect(ask).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(useButton(site).element);
});

test('after "Try again" for the areas the keyboard goes on from their section', async () => {
  const { site } = await openHome('server-error');
  mockApi.play();
  const again = site.get<HTMLElement>('main section:last-child button');
  again.element.focus();
  await again.trigger('click');
  await waitFor(() => expect(site.text()).toContain('Now covering parts of Test State'));
  expect(document.activeElement).toBe(site.get('main section:last-child').element);
});

test('FC-5: without a connection both ways to search say so', async () => {
  const { site } = await openHome();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await useButton(site).trigger('click');
  expect(site.get('.message').text()).toContain('You appear to be offline');
  expect(ask).not.toHaveBeenCalled();
  mockApi.play('offline');
  await type(site, 'tes');
  expect(site.get('#place-message').text()).toContain('You appear to be offline');
  online.mockReturnValue(true);
  await useButton(site).trigger('click');
  expect(ask).toHaveBeenCalledOnce();
});

test('AC-37: a place or position is never in the address', async () => {
  const { site, router } = await openHome();
  await type(site, 'test town');
  expect(site.get('form li a').attributes('href')).toBe('/search');
  await site.get('form li a').trigger('click');
  await waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/search'));
});

test('while the areas load it says so, and search can be used', async () => {
  const { site } = await openPage('/', { mock: ['never-answers'] });
  expect(site.get('main [data-loading]').text()).toBe('Loading the areas we cover');
  await useButton(site).trigger('click');
  expect(ask).toHaveBeenCalledOnce();
});

test('AC-46, AC-93: it links to Browse by state, About the data and Privacy', async () => {
  const { site } = await openHome();
  const links = site.findAll('a').map((link) => link.attributes('href'));
  expect(links).toEqual(expect.arrayContaining(['/states', '/about-data', '/privacy']));
});

test('AC-77: the place is all that a driver can type, also for a place not yet covered', async () => {
  const { site } = await openHome();
  await type(site, 'test v');
  expect(suggestions(site)).toEqual(['Test VillageNot yet covered']);
  expect(site.findAll('input, textarea, select').map((field) => field.attributes('id'))).toEqual([
    'place',
  ]);
});

test('AC-104: in another language the names keep their place in the sentence', async () => {
  const { site } = await openPage('/', { mock: ['two-states'], locale: 'hi-test' });
  await waitFor(() => expect(site.find('main [data-loading]').exists()).toBe(false));
  const title = site.get('main h2').text();
  expect(title).toContain('Test State के कुछ हिस्सों');
  expect(title).toContain('Test State 2 के कुछ हिस्सों');
  expect(title).not.toMatch(/covering|parts of| and /);
});
