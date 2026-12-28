// QA tests for T35: the cursor after a refused location, "Search" and "Use my location" together,
// and "Try again" at the contact address on the station page.
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Scenario } from '../app/mocks/scenarios.ts';
import { searchOrigin } from '../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../app/testing.ts';

setUpPageTests();
// The usual limits of 1 and 5 seconds are too short on a busy computer.
vi.setConfig({ testTimeout: 30_000 });
const waitFor = (seen: () => void) => vi.waitFor(seen, { timeout: 10_000 });

type Found = (position: { coords: { latitude: number; longitude: number } }) => void;
type Failed = (problem: { code: number }) => void;
const ask = vi.fn<(found: Found, failed: Failed) => void>();
const place = { id: 'test-city', name: 'Test City', context: 'D1', covered: true };

beforeEach(() => {
  ask.mockReset();
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: ask },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'geolocation');
});

async function openHome() {
  const { site, router } = await openPage('/');
  await waitFor(() => expect(site.find('.coverage-section h2').exists()).toBe(true));
  return { site, router };
}
const pressLocation = (site: VueWrapper) => site.get('[data-use-location]').trigger('click');

/** Home with "Search" pressed for an exact name. The answer comes with answer(). */
async function searching(fails = false) {
  const { site, router } = await openHome();
  const waiting: (() => void)[] = [];
  mockApi.use(
    http.post('*/api/v1/places/search', async () => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return fails
        ? HttpResponse.json({ error: { code: 'internal_error' } }, { status: 500 })
        : HttpResponse.json({ places: [place] });
    }),
  );
  await site.get('#place').setValue('Test City');
  await site.get('form').trigger('submit');
  await waitFor(() => expect(waiting).toHaveLength(1));
  const answer = () => waiting.splice(0).forEach((resolve) => resolve());
  return { site, router, waiting, answer };
}

test.each(['a position error', '10 seconds without an answer'])(
  'FC-1: after %s the cursor leaves the areas section for the place field',
  async (how) => {
    const { site } = await openHome();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await pressLocation(site);
    site.get<HTMLElement>('.coverage-section').element.focus();
    if (how === 'a position error') ask.mock.calls[0]![1]({ code: 2 });
    else await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    expect(document.activeElement?.id).toBe('place');
    expect(site.get('.hero [role=status]').text()).toContain('could not find your location');
    expect(site.get('.hero [role=status] a').attributes('href')).toBe('/states');
  },
);

test('Search, "Use my location", Search: the last press wins', async () => {
  const { site, router, waiting, answer } = await searching();
  await pressLocation(site);
  await site.get('form').trigger('submit');
  await waitFor(() => expect(waiting).toHaveLength(2));
  answer();
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toMatchObject({ kind: 'place', placeId: 'test-city' });
  // The position is late, and must not replace the place.
  ask.mock.calls[0]![0]({ coords: { latitude: 0.01, longitude: 0.02 } });
  await flushPromises();
  expect(searchOrigin.value).toMatchObject({ kind: 'place', placeId: 'test-city' });
});

test('FC-1: a refusal before the place answer keeps the message, and Search then works', async () => {
  const { site, router, answer } = await searching();
  await pressLocation(site);
  ask.mock.calls[0]![1]({ code: 1 });
  await flushPromises();
  answer();
  await waitFor(() => expect(site.findAll('.suggestions li')).toHaveLength(1));
  await flushPromises();
  expect(router.currentRoute.value.name).toBe('home');
  expect(site.get('.hero [role=status]').text()).toContain('access was refused');
  expect(document.activeElement?.id).toBe('place');
  await site.get('form').trigger('submit');
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
});

test('FC-7: a place search that fails meanwhile does not stop the search for the location', async () => {
  const { site, router, answer } = await searching(true);
  await pressLocation(site);
  answer();
  await waitFor(() =>
    expect(site.get('#place-message').text()).toContain('Place search is unavailable'),
  );
  expect(site.get('[data-use-location]').text()).toBe('Finding your location');
  ask.mock.calls[0]![0]({ coords: { latitude: 0.01, longitude: 0.02 } });
  await waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
  expect(searchOrigin.value).toMatchObject({ kind: 'device' });
});

test('FC-5: "Use my location" while offline also overrules a running Search', async () => {
  const { site, router, answer } = await searching();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await pressLocation(site);
  answer();
  await waitFor(() => expect(site.findAll('.suggestions li')).toHaveLength(1));
  await flushPromises();
  expect(router.currentRoute.value.name).toBe('home');
  expect(site.get('.hero [role=status]').text()).toContain('You appear to be offline');
});

test.each([
  ['the address with the station in its subject', [], 'contact@evmarg.example'],
  ['the placeholder', ['no-email'], '[CONTACT EMAIL NOT YET SUPPLIED]'],
] as [string, Scenario[], string][])(
  'AC-118: after "Try again" on the station page the keyboard goes on from %s',
  async (_what, mock, words) => {
    let down = true;
    const { site } = await openPage('/no-page', { mock });
    mockApi.use(
      http.get('*/api/v1/site', () =>
        down
          ? HttpResponse.json({ error: { code: 'internal_error' } }, { status: 500 })
          : undefined,
      ),
    );
    await site.vm.$router.push('/stations/T1');
    await waitFor(() => expect(site.find('main .again').exists()).toBe(true));
    const again = site.get<HTMLElement>('main .again');
    again.element.focus();
    down = false;
    await again.trigger('click');
    await waitFor(() => expect(site.find('main .again').exists()).toBe(false));
    const now = document.activeElement!;
    expect(now.textContent).toBe(words);
    if (mock.length) {
      expect(now.tagName).toBe('B');
      expect(site.find('main a[href^="mailto:"]').exists()).toBe(false);
    } else {
      const subject = encodeURIComponent('Test station T1 (station ID T1)');
      expect(now.getAttribute('href')).toBe(`mailto:contact@evmarg.example?subject=${subject}`);
    }
  },
);
