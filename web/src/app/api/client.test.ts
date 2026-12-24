import { http, HttpResponse } from 'msw';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { mockApi, setUpPageTests } from '../testing.ts';
import { api, ApiError, recordEvent, type SearchRequest } from './client.ts';
import { useLoad, type Loaded } from './load.ts';
import { useSite } from './site.ts';

setUpPageTests();
afterEach(() => vi.restoreAllMocks());

const problem = (promise: Promise<unknown>): Promise<ApiError> =>
  promise.then(
    () => Promise.reject(new Error('It did not fail')),
    (error: ApiError) => error,
  );

test('an error of the API keeps its code, and its kind chooses the words', async () => {
  const error = await problem(api.getState('nowhere'));
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ code: 'state_not_found', status: 404, kind: 'not-found' });
});

test('a refused search says how long to wait', async () => {
  mockApi.play('limit');
  const error = await problem(api.searchPlaces('test'));
  expect(error).toMatchObject({ kind: 'limit', retryAfter: 60 });
});

test('no answer is a failure on our side, or offline when the browser says so', async () => {
  mockApi.play('offline');
  expect(await problem(api.getNetworks())).toMatchObject({
    code: 'service_unavailable',
    kind: 'failed',
    status: 0,
  });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(await problem(api.getNetworks())).toMatchObject({ code: 'offline', kind: 'offline' });
});

test.each([200, 404, 502])(
  'an answer of %i that is not JSON counts as no answer',
  async (status) => {
    mockApi.use(http.get('*/api/v1/networks', () => HttpResponse.html('<p>nginx</p>', { status })));
    expect(await problem(api.getNetworks())).toMatchObject({
      code: 'service_unavailable',
      kind: 'failed',
    });
  },
);

test('a code we do not know is judged by its status', async () => {
  const error = { code: 'something_new', message: '', fields: [], requestId: '1' };
  mockApi.use(
    http.get('*/api/v1/stations/:id', () => HttpResponse.json({ error }, { status: 404 })),
  );
  expect((await problem(api.getStation('T1'))).kind).toBe('not-found');
});

test('a bad address counts as not found, and any other bad request as our mistake', async () => {
  const bad = { code: 'invalid_request', status: 400 };
  expect(await problem(api.getState('a--b'))).toMatchObject({ ...bad, kind: 'not-found' });
  expect(await problem(api.getStation('a_b'))).toMatchObject({ ...bad, kind: 'not-found' });
  const error = { code: 'invalid_request', message: '', fields: [], requestId: '1' };
  mockApi.use(http.get('*/api/v1/*', () => HttpResponse.json({ error }, { status: 400 })));
  for (const get of [api.getSite, api.getFilters, api.getNetworks, api.getAboutData]) {
    expect(await problem(get())).toMatchObject({ ...bad, kind: 'failed' });
  }
  mockApi.play();
  const request: SearchRequest = {
    intent: 'new',
    origin: { kind: 'area', state: 'test-state', area: '-' },
    radiusKm: null,
    filters: {
      connectorTypes: [],
      networks: [],
      minPowerKw: null,
      hideOutOfService: true,
      includeLightVehicle: false,
    },
  };
  expect(await problem(api.search(request))).toMatchObject({ ...bad, kind: 'not-found' });
  const origin = { kind: 'device' as const, lat: 0, lon: 0 };
  expect(await problem(api.search({ ...request, origin }))).toMatchObject({
    ...bad,
    kind: 'failed',
  });
});

test('a server that never answers counts as down after 15 seconds', async () => {
  // AbortSignal.timeout() does not use the clock of the tests.
  const limit = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
  mockApi.play('never-answers');
  const done = vi.fn();
  const waiting = problem(api.getSite()).finally(done);
  await flushPromises();
  expect(timeout).toHaveBeenCalledExactlyOnceWith(15_000);
  expect(done).not.toHaveBeenCalled();
  limit.abort(new DOMException('', 'TimeoutError'));
  expect(await waiting).toMatchObject({ code: 'service_unavailable', status: 0, kind: 'failed' });
});

test('a request that the page stopped is not an ApiError', async () => {
  mockApi.play('never-answers');
  const stop = new AbortController();
  const waiting = api.getSite(stop.signal);
  stop.abort();
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
});

test('places and coordinates go in the body, and values in a path are escaped', async () => {
  await api.searchPlaces('  Test ');
  await problem(api.getStation('a/b?c'));
  expect(mockApi.requests).toEqual([
    { method: 'POST', path: '/places/search', body: { text: 'Test' } },
    { method: 'GET', path: '/stations/a%2Fb%3Fc', body: undefined },
  ]);
});

test('a daily total is sent, and a failure is ignored', async () => {
  recordEvent('station_opened');
  await flushPromises();
  expect(mockApi.requests).toEqual([
    { method: 'POST', path: '/events', body: { type: 'station_opened' } },
  ]);
  mockApi.play('offline');
  recordEvent('directions_pressed');
  await flushPromises();
});

/** Runs useLoad or useSite inside a component, as pages do. */
function run<T>(use: () => Loaded<T>) {
  let result!: Loaded<T>;
  const part = mount(
    defineComponent(() => {
      result = use();
      return () => h('i');
    }),
  );
  return { result, part };
}

test('data stays on screen when loading it again fails', async () => {
  const { result } = run(() => useLoad((signal) => api.getState('test-state', signal)));
  expect(result.loading.value).toBe(true);
  await vi.waitFor(() => expect(result.data.value?.name).toBe('Test State'));
  expect(result.loading.value).toBe(false);

  mockApi.play('server-error');
  await result.reload();
  expect(result.error.value?.kind).toBe('failed');
  expect(result.data.value?.name).toBe('Test State');

  mockApi.play();
  await result.reload();
  expect(result.error.value).toBeUndefined();
});

test('only the newest request counts, and a new source clears the old data', async () => {
  const answers: Record<string, (value: string) => void> = {};
  const signals: Record<string, AbortSignal> = {};
  const id = ref('a');
  const { result, part } = run(() =>
    useLoad(
      (signal) => {
        signals[id.value] = signal;
        return new Promise<string>((resolve) => (answers[id.value] = resolve));
      },
      () => id.value,
    ),
  );
  id.value = 'b';
  await flushPromises();
  expect(signals.a!.aborted).toBe(true);
  answers.b!('new');
  await flushPromises();
  answers.a!('old');
  await flushPromises();
  expect(result.data.value).toBe('new');

  id.value = 'c';
  await flushPromises();
  expect(result.data.value).toBeUndefined();
  part.unmount();
  expect(signals.c!.aborted).toBe(true);
});

test('the site data is asked for once, and again after a failure', async () => {
  mockApi.play('server-error');
  const { result } = run(useSite);
  await vi.waitFor(() => expect(result.error.value).toBeDefined());
  mockApi.play();
  await result.reload();
  const second = run(useSite);
  await flushPromises();
  expect(second.result.data.value).toBe(result.data.value);
  expect(result.data.value?.states).toHaveLength(1);
  expect(mockApi.requests).toHaveLength(2);
});
