// QA tests for T2, round 2. The tests named N1 and N2 show the defects in .agency/reports/T2-r2-qa.md.
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RouteLocationNormalized } from 'vue-router';
import { api, ApiError, type StationSummary } from './api/client.ts';
import StationFacts from './components/StationFacts.vue';
import { scrollBehavior } from './scroll.ts';
import { mockApi, openPage, openPart, setUpPageTests } from './testing.ts';

setUpPageTests();
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const filters = {
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: true,
  includeLightVehicle: false,
};
const device = {
  intent: 'new',
  origin: { kind: 'device', lat: 0, lon: 0 },
  radiusKm: 10,
  filters,
};

describe('addresses (FC-10)', () => {
  test.each([
    `/in/test-state/${'a'.repeat(61)}`,
    '/in/Test-State',
    '/in/test-state/a--b',
    '/in/a%0A',
    '/in/a%2Fb',
    `/stations/${'a'.repeat(21)}`,
  ])('%s is "Page not found", without asking the API', async (path) => {
    const { site } = await openPage(path);
    expect(site.get('main h1').text()).toBe('Page not found');
    expect(mockApi.requests).toEqual([]);
  });

  test.each([`/in/a/${'b'.repeat(60)}`, '/in/0/9', '/stations/-', '/in/a-b/rest'])(
    '%s fits the contract, so it opens',
    async (path) => {
      const { router } = await openPage(path);
      expect(router.currentRoute.value.name).not.toBe('notFound');
    },
  );
});

describe('the mock API and the contract', () => {
  const send = (path: string, body: unknown, type = 'application/json'): Promise<Response> =>
    fetch(`/api/v1${path}`, {
      method: 'POST',
      headers: { 'Content-Type': type },
      body: JSON.stringify(body),
    });

  test.each([
    { ...device, origin: { kind: 'device', lat: '0', lon: 0 } },
    { ...device, origin: { kind: 'device', lat: 0, lon: 180.1 } },
    { ...device, origin: { kind: 'somewhere', lat: 0, lon: 0 } },
    { ...device, origin: { kind: 'place', placeId: 'x', lat: 0 } },
    { ...device, origin: { lat: 0, lon: 0 } },
    { ...device, radiusKm: '10' },
    { ...device, radiusKm: 10.5 },
    { ...device, filters: { ...filters, hideOutOfService: 'true' } },
    { ...device, filters: { ...filters, networks: null } },
    { ...device, filters: { ...filters, connectorTypes: ['ccs2'] } },
    {
      ...device,
      filters: { ...filters, networks: Array.from({ length: 101 }, (_, i) => `n${i}`) },
    },
    [],
    'text',
  ])('a search is refused: %j', async (body) => {
    expect((await send('/searches', body)).status).toBe(400);
  });

  test('the limits themselves are accepted', async () => {
    const origin = { kind: 'device', lat: -90, lon: 180 };
    expect((await send('/searches', { ...device, origin, radiusKm: 50 })).status).toBe(200);
    expect((await send('/places/search', { text: 'a'.repeat(80) })).status).toBe(200);
    const type = 'application/json; charset=utf-8';
    expect((await send('/events', { type: 'station_opened' }, type)).status).toBe(204);
  });
});

test('a vehicle group we do not know carries the careful warning (BR-15)', async () => {
  const [station] = (await api.search(device as Parameters<typeof api.search>[0])).stations;
  const vehicleFit = 'heavy_only' as StationSummary['vehicleFit'];
  const { part } = await openPart(StationFacts, {
    props: { station: { ...station, vehicleFit } },
  });
  expect(part.text()).toContain('May not suit cars. Check the connector');
});

describe('going back (design section 5)', () => {
  const place = (path: string) => ({ path, hash: '' }) as RouteLocationNormalized;
  const back = (top: number) =>
    Reflect.apply(scrollBehavior, undefined, [
      place('/to'),
      place('/from'),
      { left: 0, top },
    ]) as Promise<unknown>;
  beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout'] }));

  // While the list loads, the page is as tall as the screen (base.css). That is not its full height.
  test.each([800, 1500, 2500])(
    'N1: a list that arrives after %i ms gets its position back, also near the top',
    async (delay) => {
      const height = vi
        .spyOn(document.documentElement, 'scrollHeight', 'get')
        .mockReturnValue(innerHeight);
      const done = vi.fn();
      void back(innerHeight - 100).then(done);
      await vi.advanceTimersByTimeAsync(delay);
      expect(done, 'position set before the list was there').not.toHaveBeenCalled();
      height.mockReturnValue(5000);
      await vi.advanceTimersByTimeAsync(100);
      expect(done).toHaveBeenCalledWith({ left: 0, top: innerHeight - 100 });
    },
  );
});

test('N2: a refused request without a value from the address is our mistake', async () => {
  const error = { code: 'invalid_request', message: '', fields: [], requestId: '1' };
  mockApi.use(http.get('*/api/v1/site', () => HttpResponse.json({ error }, { status: 400 })));
  const problem = await api.getSite().catch((caught: unknown) => caught);
  expect(problem).toBeInstanceOf(ApiError);
  expect((problem as ApiError).kind).toBe('failed');
});
