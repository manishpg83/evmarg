// QA tests for T2. The tests named D1 to D4 show the defects in .agency/reports/T2-r1-qa.md.
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { RouteLocationNormalized } from 'vue-router';
import { i18n } from '../i18n/index.ts';
import { api, ApiError } from './api/client.ts';
import ContactEmail from './components/ContactEmail.vue';
import LoadFailure from './components/LoadFailure.vue';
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
const search = {
  intent: 'new' as const,
  origin: { kind: 'area' as const, state: 'test-state', area: 'test-city' },
  radiusKm: null,
  filters,
};

describe('failure states', () => {
  test.each([
    [new ApiError('offline'), 'app.failure.offline'],
    [new ApiError('rate_limited', 429), 'app.failure.limit'],
    [new ApiError('service_unavailable', 429), 'app.failure.limit'],
    [new ApiError('internal_error', 500, { message: 'SECRET' }), 'app.failure.failed'],
  ])('%s is told in words, without the message for developers', async (error, key) => {
    const { part } = await openPart(LoadFailure, { props: { error } });
    expect(part.get('[role=alert]').text()).toBe(i18n.global.t(key));
    expect(part.text()).not.toContain('SECRET');
    await part.get('button').trigger('click');
    expect(part.emitted('retry')).toHaveLength(1);
  });

  test('a 429 of the web server, without JSON, still counts as the limit', async () => {
    mockApi.use(http.get('*/api/v1/site', () => HttpResponse.html('<p>x</p>', { status: 429 })));
    await expect(api.getSite()).rejects.toMatchObject({ kind: 'limit' });
  });
});

test('the contact address can fail, be asked for again, and be missing (AC-118)', async () => {
  const { part } = await openPart(ContactEmail, {
    mock: ['server-error'],
    props: { subject: 'A & B? (station ID T1)' },
  });
  await vi.waitFor(() => expect(part.find('[role=alert]').exists()).toBe(true));
  mockApi.play();
  await part.get('button').trigger('click');
  await vi.waitFor(() =>
    expect(part.get('a').attributes('href')).toMatch(
      /^mailto:[^?]+\?subject=A%20%26%20B%3F%20\(station%20ID%20T1\)$/,
    ),
  );
});

test('names from the API are plain text (BR-23)', async () => {
  const [station] = (await api.search(search)).stations;
  const name = '<img src=x>{0} @:app.name';
  const { part } = await openPart(StationFacts, {
    props: { station: { ...station, network: { slug: 'x', name } } },
  });
  expect(part.find('img').exists()).toBe(false);
  expect(part.text()).toContain(name);
});

// The Slug pattern of api-contract.yaml. The API answers 400, which the site calls "our side".
test.each(['/in/-', '/in/a--b', '/in/test-state-', '/in/test-state/-x'])(
  'D1: %s cannot be a state or area, so it is "Page not found" (FC-10)',
  async (path) => {
    const { router } = await openPage(path);
    expect(router.currentRoute.value.name).toBe('notFound');
  },
);

const place = (path: string, hash = '') => ({ path, hash }) as RouteLocationNormalized;
const scroll = (to: RouteLocationNormalized, saved: { left: number; top: number } | null = null) =>
  Reflect.apply(scrollBehavior, undefined, [to, place('/from'), saved]) as Promise<unknown>;

test('D2: a percent sign after # does not count as a page that failed to open', async () => {
  vi.useFakeTimers();
  const done = scroll(place('/about-data', '#100%')).then(
    () => 'opened',
    (error: Error) => error.name,
  );
  await vi.advanceTimersByTimeAsync(3100);
  expect(await done).toBe('opened');
});

test('D3: going back to a page that is now a little shorter does not lose the position', async () => {
  vi.useFakeTimers();
  const position = { left: 0, top: 2000 };
  const height = position.top + innerHeight - 60;
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height);
  const back = scroll(place('/to'), position);
  await vi.advanceTimersByTimeAsync(3100);
  expect(await back).toBeTruthy();
});

const post = (path: string, body: unknown): Promise<number> =>
  fetch(`/api/v1${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(({ status }) => status);

test.each([
  [
    'a power that is not offered',
    '/searches',
    { ...search, filters: { ...filters, minPowerKw: 8 } },
  ],
  ['an unknown field', '/searches', { ...search, extra: 1 }],
  ['no intent', '/searches', { ...search, intent: undefined }],
  ['no filters', '/searches', { ...search, filters: undefined }],
  ['a station with an event', '/events', { type: 'station_opened', station: 'T1' }],
])('D4: the mock API refuses %s, as the contract says', async (_name, path, body) => {
  expect(await post(path, body)).toBe(400);
});
