// QA tests for T43: the later press wins while the places are still loading. The position or the
// refusal comes before the places, which home.test.ts does not cover for "Try again".
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { searchOrigin } from '../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../app/testing.ts';

setUpPageTests();
// The usual limits of 1 and 5 seconds are too short on a busy computer.
vi.setConfig({ testTimeout: 30_000 });
const waitFor = (seen: () => void) => vi.waitFor(seen, { timeout: 10_000 });

type Found = (position: { coords: { latitude: number; longitude: number } }) => void;
type Failed = (problem: { code: number }) => void;
const ask = vi.fn<(found: Found, failed: Failed) => void>();

beforeEach(() => {
  ask.mockReset();
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: ask },
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'geolocation');
});

const early = {
  position: () => ask.mock.calls[0]![0]({ coords: { latitude: 0.01, longitude: 0.02 } }),
  refusal: () => ask.mock.calls[0]![1]({ code: 1 }),
};
const locationButton = (site: VueWrapper) => site.get('[data-use-location]');
const suggestions = (site: VueWrapper) => site.findAll('.suggestions li');

/** The place search answers only when release() is called. */
function holdPlaces() {
  const waiting: (() => void)[] = [];
  mockApi.use(
    http.post('*/api/v1/places/search', async () => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return HttpResponse.json({
        places: ['Test City', 'Test Town'].map((name) => ({
          id: name,
          name,
          context: 'D1',
          covered: true,
        })),
      });
    }),
  );
  return { waiting, release: () => waiting.splice(0).forEach((resolve) => resolve()) };
}

test.each(['position', 'refusal'] as const)(
  'Search with an incomplete name: a %s before the places changes nothing',
  async (what) => {
    const { site, router } = await openPage('/');
    const { waiting, release } = holdPlaces();
    await site.get('#place').setValue('test');
    await locationButton(site).trigger('click');
    await site.get('form').trigger('submit');
    await waitFor(() => expect(waiting).not.toHaveLength(0));
    early[what]();
    await flushPromises();
    release();
    await waitFor(() => expect(suggestions(site)).toHaveLength(2));
    await flushPromises();
    expect(document.activeElement).toBe(site.get('.suggestions a').element);
    expect(locationButton(site).text()).toBe('Use my location');
    expect(site.find('.hero .message').exists()).toBe(false);
    expect(searchOrigin.value).toBeNull();
    expect(router.currentRoute.value.name).toBe('home');
  },
);

test.each(['position', 'refusal'] as const)(
  '"Try again" for places: a %s before the places changes nothing',
  async (what) => {
    const { site, router } = await openPage('/', { mock: ['places-down'] });
    await site.get('#place').setValue('test');
    await waitFor(() => expect(site.find('#place-message button').exists()).toBe(true));
    mockApi.play();
    const { waiting, release } = holdPlaces();
    await locationButton(site).trigger('click');
    await site.get('#place-message button').trigger('click');
    await waitFor(() => expect(waiting).toHaveLength(1));
    early[what]();
    await flushPromises();
    expect(searchOrigin.value).toBeNull();
    release();
    await waitFor(() => expect(suggestions(site)).toHaveLength(2));
    expect(locationButton(site).text()).toBe('Use my location');
    expect(site.find('.hero .message').exists()).toBe(false);
    expect(router.currentRoute.value.name).toBe('home');
  },
);
