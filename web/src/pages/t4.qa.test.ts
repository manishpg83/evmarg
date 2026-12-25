// QA tests for T4: home, browse, networks, about and privacy. Answers are written here, not taken
// from the mock data, so that a mistake in the mocks cannot hide one in a page.
import { flushPromises, type DOMWrapper, type VueWrapper } from '@vue/test-utils';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { NetworksPage, Place, Site, StateDetail } from '../app/api/client.ts';
import { searchOrigin } from '../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../app/testing.ts';

setUpPageTests();

const ask = vi.fn();
beforeEach(() => {
  ask.mockReset();
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: ask, watchPosition: ask },
  });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'geolocation');
});

const get = (path: string, body: JsonBodyType): void =>
  mockApi.use(http.get(`*/api/v1${path}`, () => HttpResponse.json(body)));
const state = (n: number, name: string): Site['states'][number] => ({
  slug: `s${n}`,
  name,
  coveredAreas: [{ slug: `a${n}`, name: `Area ${n}`, type: 'city', status: 'partly_covered' }],
});
const siteOf = (...states: Site['states']): Site => ({ states, contactEmail: null, map: null });
const place = (id: string, covered = true): Place => ({ id, name: id, context: 'D', covered });
const field = (site: VueWrapper): DOMWrapper<Element> => site.find('#place');
const placeRequests = (): number =>
  mockApi.requests.filter(({ path }) => path === '/places/search').length;
const suggestions = (site: VueWrapper): string[] =>
  site.findAll('.suggestions li').map((one) => one.text());

describe('AC-1', () => {
  test.each(['/', '/states', '/in/test-state', '/networks', '/about-data', '/privacy'])(
    '%s does not ask for the location when it opens',
    async (path) => {
      await openPage(path);
      await flushPromises();
      expect(ask).not.toHaveBeenCalled();
    },
  );
});

describe('AC-99, AC-104', () => {
  test('three states are named in one sentence, each with a link and its areas', async () => {
    get('/site', siteOf(state(1, 'Gujarat'), state(2, 'Kerala'), state(3, 'Punjab')));
    const { site } = await openPage('/');
    await vi.waitFor(() =>
      expect(site.get('main h2').text()).toBe(
        'Now covering parts of Gujarat, parts of Kerala and parts of Punjab',
      ),
    );
    const links = site.findAll('main a').map((link) => link.attributes('href'));
    for (const n of [1, 2, 3]) expect(links).toEqual(expect.arrayContaining([`/in/s${n}`]));
    expect(site.text().match(/Partly covered/g)).toHaveLength(3);
  });
});

describe('AC-105', () => {
  test('only the third character asks, and spaces do not count', async () => {
    vi.useFakeTimers();
    const { site } = await openPage('/');
    for (const text of ['a', 'ab', ' ab ', '   ']) {
      await field(site).setValue(text);
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(placeRequests()).toBe(0);
    await field(site).setValue('abc');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(placeRequests()).toBe(1);
  });

  test('a covered place is not marked, and one that is not covered is', async () => {
    mockApi.use(
      http.post('*/api/v1/places/search', () =>
        HttpResponse.json({ places: [place('In'), place('Out', false)] }),
      ),
    );
    const { site } = await openPage('/');
    await field(site).setValue('any');
    await vi.waitFor(() => expect(suggestions(site)).toEqual(['In', 'OutNot yet covered']));
  });

  test('fewer than three characters take the suggestions away', async () => {
    const { site } = await openPage('/');
    await field(site).setValue('tes');
    await vi.waitFor(() => expect(suggestions(site)).not.toHaveLength(0));
    await field(site).setValue('te');
    await flushPromises();
    expect(suggestions(site)).toEqual([]);
  });
});

describe('after a failed place search', () => {
  const failures = ['places-down', 'limit', 'offline'] as const;
  async function failThenRecover(scenario: (typeof failures)[number]) {
    const { site, router } = await openPage('/', { mock: [scenario] });
    await field(site).setValue('Test Village');
    await vi.waitFor(() => expect(site.find('#place-message .message').exists()).toBe(true));
    mockApi.play();
    return { site, router, before: placeRequests() };
  }

  test.each(failures)('FC-5, FC-7, %s: "Try again" asks again', async (scenario) => {
    const { site, router, before } = await failThenRecover(scenario);
    await site.get('#place-message button').trigger('click');
    await vi.waitFor(() => expect(suggestions(site)).toEqual(['Test VillageNot yet covered']));
    expect(placeRequests()).toBe(before + 1);
    await site.get('form').trigger('submit');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
    expect(searchOrigin.value).toMatchObject({ kind: 'place', name: 'Test Village' });
  });

  // Known defect D1 in .agency/reports/T4-r1-qa.md: "Search" sends nothing and shows nothing new.
  // These tests turn red when it is repaired. Then change "test.fails.each" to "test.each".
  test.fails.each(failures)('%s: "Search" asks again', async (scenario) => {
    const { site, before } = await failThenRecover(scenario);
    await site.get('form').trigger('submit');
    await vi.waitFor(() => expect(placeRequests()).toBe(before + 1));
  });
});

describe('AC-94', () => {
  const area = (slug: string, values: object): StateDetail['areas'][number] =>
    ({
      slug,
      name: slug,
      type: 'city',
      status: 'not_covered',
      verifiedOn: null,
      stationCount: null,
      networkCount: null,
      ...values,
    }) as StateDetail['areas'][number];

  test('the rest of the state is last, and only covered areas have numbers and dates', async () => {
    get('/states/s1', {
      slug: 's1',
      name: 'Gujarat',
      areas: [
        area('c1', {
          status: 'verified',
          verifiedOn: '2025-12-01',
          stationCount: 0,
          networkCount: 0,
        }),
        area('c2', {
          status: 'verified',
          verifiedOn: '2026-01-31',
          stationCount: 1,
          networkCount: 1,
        }),
        area('c3', {}),
        area('h1', {
          type: 'highway',
          status: 'partly_covered',
          stationCount: 12,
          networkCount: 3,
        }),
      ],
    });
    const { site } = await openPage('/in/s1');
    await vi.waitFor(() => expect(site.text()).toContain('Rest of Gujarat'));
    const rows = site.findAll('main li').map((row) => row.text());
    expect(rows).toHaveLength(5);
    expect(rows[0]).toBe('c1Verified on 1 December 20250 stations, 0 networks');
    expect(rows[1]).toBe('c2Verified on 31 January 20261 station, 1 network');
    expect(rows[2]).toBe('c3Not yet covered');
    expect(rows[3]).toBe('h1Partly covered12 stations, 3 networks');
    expect(rows[4]).toBe('Rest of GujaratNot yet covered');
  });
});

describe('AC-54', () => {
  test('areas with one address in two states keep their own numbers', async () => {
    const areas = [1, 2].map((n) => ({
      state: { slug: `s${n}`, name: `State ${n}` },
      slug: 'centre',
      name: 'Centre',
      type: 'city' as const,
      status: 'verified' as const,
    }));
    get('/networks', {
      areas,
      networks: [
        {
          slug: 'n',
          name: 'Net',
          stationCount: 7,
          hasLiveStatus: false,
          byArea: [{ state: 's2', area: 'centre', stationCount: 7 }],
        },
      ],
    } satisfies NetworksPage);
    const { site } = await openPage('/networks');
    await vi.waitFor(() => expect(site.find('dl').exists()).toBe(true));
    const rows = site.findAll('dl div').map((row) => row.text());
    expect(rows).toEqual([
      'All areas7 stations',
      'Centre, State 1None listed',
      'Centre, State 27 stations',
      'Live availabilityNot supplied',
    ]);
  });
});

describe('AC-46, AC-117, AC-118', () => {
  test('every source is listed with its credit and licence, also one without links', async () => {
    const source = { url: null, licenceName: null, licenceUrl: null };
    get('/about-data', {
      listUpdatedOn: '2026-02-01',
      placeListUrl: '/data/places.csv',
      sources: [
        { ...source, name: 'Lead', use: 'leads', creditText: 'Credit L', licenceName: 'Lic L' },
        { ...source, name: 'Own', use: 'stations', creditText: 'Credit O' },
      ],
    });
    const { site } = await openPage('/about-data');
    await vi.waitFor(() => expect(site.text()).toContain('1 February 2026'));
    for (const text of ['Credit L', 'Licence: Lic L', 'We do not show them', 'Credit O']) {
      expect(site.text()).toContain(text);
    }
  });

  test.each(['/about-data', '/privacy'])(
    '%s shows another address without a change',
    async (path) => {
      get('/site', { ...siteOf(), contactEmail: 'help.desk+ev@example.in' });
      const { site } = await openPage(path);
      await vi.waitFor(() =>
        expect(site.get('main a[href^="mailto:"]').attributes('href')).toBe(
          'mailto:help.desk+ev@example.in',
        ),
      );
      expect(site.get('main').text()).toContain(
        'To report a mistake or ask for a station to be removed, email help.desk+ev@example.in',
      );
    },
  );
});
