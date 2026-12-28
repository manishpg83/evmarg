// QA tests for T34, round 1: trying again, and the results after Back when a change has failed.
import { http, HttpResponse } from 'msw';
import type { VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SearchRequest } from '../../app/api/client.ts';
import type { Scenario } from '../../app/mocks/scenarios.ts';
import { searchOrigin, type SearchOrigin } from '../../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';
import StationMap from '../../map/StationMap.vue';
import { filters, firstFilters, forgetLastResult } from './search.ts';

vi.mock('../../map/engine.ts', () => ({ openMap: () => Promise.reject(new Error('No map file')) }));

setUpPageTests();
beforeEach(() => {
  filters.value = firstFilters();
  forgetLastResult();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const wait = { timeout: 5000 };
const slow = { timeout: 20_000 };
const here: SearchOrigin = { kind: 'device', lat: 0, lon: 0 };
const noMap = 'The map is unavailable';
const text = (site: VueWrapper): string => site.get('main').text();
const ids = (site: VueWrapper): string[] =>
  site.findAll('.card h3 a').map((link) => link.attributes('href')!.replace('/stations/', ''));
const searches = (): SearchRequest[] =>
  mockApi.requests
    .filter(({ path }) => path === '/searches')
    .map(({ body }) => body as SearchRequest);
const tryAgain = (site: VueWrapper) =>
  site.findAll('.messages button').filter((one) => one.text() === 'Try again');

async function open(from: SearchOrigin | string = here) {
  if (typeof from !== 'string') searchOrigin.value = from;
  const opened = await openPage(typeof from === 'string' ? from : '/search');
  await vi.waitFor(() => expect(ids(opened.site).length).toBeGreaterThan(0), wait);
  return opened;
}

describe('FC-5, FC-12: Back after a change that failed', () => {
  test.each<[Scenario, string]>([
    ['server-error', 'Your last results are still shown'],
    ['offline', 'You appear to be offline'],
    ['limit', 'Try again shortly'],
  ])('%s', slow, async (mock, words) => {
    const { site, router } = await open();
    const before = ids(site);
    if (mock === 'offline') vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    mockApi.play(mock);
    await site.get('[data-radius]').setValue('25');
    await vi.waitFor(() => expect(text(site)).toContain(words), wait);
    await router.push('/stations/T1');
    router.back();
    await vi.waitFor(() => expect(site.find('[data-radius]').exists()).toBe(true), wait);
    expect(ids(site)).toEqual(before);
    await vi.waitFor(() => expect(text(site)).toContain(words), wait);
    expect(ids(site)).toEqual(before);
    expect(tryAgain(site)).toHaveLength(1);
    vi.restoreAllMocks();
    mockApi.play();
    await tryAgain(site)[0]!.trigger('click');
    await vi.waitFor(() => expect(ids(site)).toContain('T5'), wait);
    if (mock === 'offline') dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(text(site)).not.toContain(words), wait);
    expect(searches().map(({ intent }) => intent)).toEqual(['new', 'refine', 'refine', 'refine']);
  });

  test('in an area, with a filter', slow, async () => {
    const { site, router } = await open('/in/test-state/test-city');
    const before = ids(site);
    mockApi.play('server-error');
    filters.value = { ...firstFilters(), minPowerKw: 100 };
    await vi.waitFor(() => expect(text(site)).toContain('Your last results'), wait);
    await router.push('/stations/T1');
    router.back();
    await vi.waitFor(() => expect(text(site)).toContain('Your last results'), wait);
    expect(ids(site)).toEqual(before);
    expect(filters.value.minPowerKw).toBe(100);
  });
});

describe('A new search does not start with old results', () => {
  test.each<[string, SearchOrigin]>([
    ['the same point', here],
    ['another point', { kind: 'device', lat: 0.3, lon: 0 }],
    ['a place', { kind: 'place', placeId: 'test-village', name: 'Test Village' }],
  ])('from %s after a filter that failed', slow, async (_, next) => {
    const { site } = await open();
    mockApi.play('server-error');
    filters.value = { ...firstFilters(), connectorTypes: ['TYPE_2'] };
    await vi.waitFor(() => expect(text(site)).toContain('Your last results'), wait);
    site.unmount();
    searchOrigin.value = next;
    const second = await openPage('/search', { mock: ['server-error'] });
    expect(ids(second.site)).toEqual([]);
    await vi.waitFor(() => expect(text(second.site)).toContain('Something went wrong'), wait);
    expect(ids(second.site)).toEqual([]);
    expect(text(second.site)).not.toContain('last results');
    expect(searches().at(-1)!.intent).toBe('new');
  });
});

describe('FC-6: the settings of the map', () => {
  function siteAnswers(): { up: () => void; asked: () => number } {
    let down = true;
    let asked = 0;
    mockApi.use(
      http.get('*/api/v1/site', () => {
        asked += 1;
        if (!down) return undefined;
        const error = { code: 'internal_error', message: 'SECRET', fields: [], requestId: '1' };
        return HttpResponse.json({ error }, { status: 500 });
      }),
    );
    return { up: () => (down = false), asked: () => asked };
  }
  const settings = (site: VueWrapper) => site.getComponent(StationMap).props('settings');

  test('a second failure keeps the message, the button and the list', slow, async () => {
    const api = siteAnswers();
    const { site } = await open();
    await vi.waitFor(() => expect(tryAgain(site)).toHaveLength(1), wait);
    const before = api.asked();
    await tryAgain(site)[0]!.trigger('click');
    await vi.waitFor(() => expect(api.asked()).toBe(before + 1), wait);
    await vi.waitFor(() => expect(text(site)).toContain(noMap), wait);
    expect(tryAgain(site)).toHaveLength(1);
    expect(ids(site)).toEqual(['T1', 'T2', 'T8']);
    expect(text(site)).not.toContain('SECRET');
    api.up();
    await tryAgain(site)[0]!.trigger('click');
    await vi.waitFor(() => expect(settings(site)).toBeTruthy(), wait);
    expect(searches()).toHaveLength(1);
  });

  test('is not asked again when only the search failed', slow, async () => {
    const { site } = await open();
    mockApi.play('server-error');
    await site.get('[data-radius]').setValue('25');
    await vi.waitFor(() => expect(text(site)).toContain('Your last results'), wait);
    const asked = () => mockApi.requests.filter(({ path }) => path === '/site').length;
    const before = asked();
    mockApi.play();
    await tryAgain(site)[0]!.trigger('click');
    await vi.waitFor(() => expect(ids(site)).toContain('T5'), wait);
    expect(asked()).toBe(before);
  });

  test('a map that is switched off has no button, because a retry cannot help', slow, async () => {
    searchOrigin.value = here;
    const { site } = await openPage('/search', { mock: ['no-map'] });
    await vi.waitFor(() => expect(text(site)).toContain(noMap), wait);
    expect(tryAgain(site)).toHaveLength(0);
  });

  test('after recovery, Back does not bring the message again', slow, async () => {
    const api = siteAnswers();
    const { site, router } = await open();
    await vi.waitFor(() => expect(tryAgain(site)).toHaveLength(1), wait);
    api.up();
    await tryAgain(site)[0]!.trigger('click');
    await vi.waitFor(() => expect(text(site)).not.toContain(noMap), wait);
    await router.push('/stations/T1');
    router.back();
    await vi.waitFor(() => expect(site.find('[data-radius]').exists()).toBe(true), wait);
    await vi.waitFor(() => expect(settings(site)).toBeTruthy(), wait);
    expect(text(site)).not.toContain(noMap);
  });
});
