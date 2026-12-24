// QA tests for T2, round 3: what a page may refuse, and going back while parts of a page still load.
import { mount } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { RouteLocationNormalized } from 'vue-router';
import { api, ApiError } from './api/client.ts';
import LoadingBlocks from './components/LoadingBlocks.vue';
import { scrollBehavior } from './scroll.ts';
import { mockApi, setUpPageTests } from './testing.ts';

setUpPageTests();
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const search = {
  intent: 'new' as const,
  origin: { kind: 'area' as const, state: 'test-state', area: 'test-city' },
  radiusKm: null,
  filters: {
    connectorTypes: [],
    networks: [],
    minPowerKw: null,
    hideOutOfService: true,
    includeLightVehicle: false,
  },
};

describe('N2: which 400 is a bad address', () => {
  const kindOf = async (ask: () => Promise<unknown>, paths: string[], status = 400) => {
    const fields = paths.map((path) => ({ path, problem: 'x' }));
    const error = { code: 'invalid_request', message: '', fields, requestId: '1' };
    mockApi.use(http.all('*/api/v1/*', () => HttpResponse.json({ error }, { status })));
    const problem = await ask().catch((caught: unknown) => caught);
    expect(problem).toBeInstanceOf(ApiError);
    return (problem as ApiError).kind;
  };

  test.each([
    ['a state', () => api.getState('x'), []],
    ['a station', () => api.getStation('x'), []],
    ['a search, for its state', () => api.search(search), ['origin.state']],
    ['a search, for its area', () => api.search(search), ['radiusKm', 'origin.area']],
  ])('%s is', async (_name, ask, paths) => {
    expect(await kindOf(ask, paths)).toBe('not-found');
  });

  test.each([
    ['the filters', () => api.getFilters(), []],
    ['the networks', () => api.getNetworks(), []],
    ['the page about the data', () => api.getAboutData(), []],
    ['a place search', () => api.searchPlaces('abc'), ['text']],
    ['a search, for its radius', () => api.search(search), ['radiusKm']],
    ['a search, for its position', () => api.search(search), ['origin.lat']],
    ['a search that names no field', () => api.search(search), []],
  ])('%s is not', async (_name, ask, paths) => {
    expect(await kindOf(ask, paths)).toBe('failed');
  });

  test('a state that fails with 500 is our side', async () => {
    expect(await kindOf(() => api.getState('x'), [], 500)).toBe('failed');
  });
});

test('going back waits for the last of two loading parts (design section 5)', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout'] });
  const main = document.body.appendChild(document.createElement('main'));
  const [first, last] = [1, 2].map(() =>
    mount(LoadingBlocks, {
      props: { label: 'Loading' },
      attachTo: main.appendChild(document.createElement('div')),
    }),
  );
  const top = 2000;
  const height = vi
    .spyOn(document.documentElement, 'scrollHeight', 'get')
    .mockReturnValue(top + 100);
  const done = vi.fn();
  const place = (path: string) => ({ path, hash: '' }) as RouteLocationNormalized;
  const back = Reflect.apply(scrollBehavior, undefined, [
    place('/to'),
    place('/from'),
    { left: 0, top },
  ]) as Promise<unknown>;
  void back.then(done);
  await vi.advanceTimersByTimeAsync(500);
  first?.unmount();
  await vi.advanceTimersByTimeAsync(5000);
  expect(done).not.toHaveBeenCalled();
  last?.unmount();
  height.mockReturnValue(5000);
  await vi.advanceTimersByTimeAsync(100);
  expect(done).toHaveBeenCalledWith({ left: 0, top });
  main.remove();
});
