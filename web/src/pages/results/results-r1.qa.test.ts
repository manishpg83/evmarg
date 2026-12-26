// QA tests for T6, round 1: edges of the list and filters, answers that come late, and wording.
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SearchRequest, SearchResult, StationSummary } from '../../app/api/client.ts';
import { searchOrigin, type SearchOrigin } from '../../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';
import en from '../../i18n/en/results.json';
import hi from '../../i18n/hi-test/results.json';
import StationMap from '../../map/StationMap.vue';
import { filters, firstFilters, forgetLastResult } from './search.ts';

vi.mock('../../map/engine.ts', () => ({ openMap: () => Promise.reject(new Error('No map file')) }));

setUpPageTests();
beforeEach(() => {
  filters.value = firstFilters();
  forgetLastResult();
});

const here: SearchOrigin = { kind: 'device', lat: 0, lon: 0 };
const village: SearchOrigin = { kind: 'place', placeId: 'test-village', name: 'Test Village' };

const station = (id: string, more: Partial<StationSummary> = {}): StationSummary => ({
  id,
  name: `Station ${id}`,
  lat: 0.01,
  lon: 0,
  distanceKm: 1,
  network: { slug: 'n1', name: 'N1' },
  connectorTypes: [{ code: 'CCS2', label: 'CCS2' }],
  maxPowerKw: 60,
  status: 'operational',
  vehicleFit: 'car',
  road: null,
  confirmation: { kind: 'in_person', on: '2026-12-01' },
  outOfDate: false,
  uncheckedSource: null,
  live: { state: 'none' },
  ...more,
});
const many = (count: number) => Array.from({ length: count }, (_, i) => station(`A${i}`));
const answer = (stations: StationSummary[], more: Partial<SearchResult> = {}): SearchResult => ({
  coverage: {
    case: 'none',
    state: { slug: 'test-state', name: 'Test State' },
    area: { slug: 'test-city', name: 'Test City', type: 'city', status: 'verified' },
  },
  centre: null,
  total: stations.length,
  networkCount: 1,
  omitted: { lightVehicleOnly: 0, outOfService: 0, unknownPower: 0 },
  stations,
  ...more,
});
const answerWith = (result: SearchResult): void =>
  mockApi.use(http.post('*/api/v1/searches', () => HttpResponse.json(result)));

async function open(from: SearchOrigin | string): Promise<VueWrapper> {
  if (typeof from !== 'string') searchOrigin.value = from;
  const { site } = await openPage(typeof from === 'string' ? from : '/search');
  await vi.waitFor(() => expect(site.get('main').text()).not.toContain('Finding chargers'));
  return site;
}
const text = (site: VueWrapper): string => site.get('main').text();
const cards = (site: VueWrapper) => site.findAll('.card');
const more = (site: VueWrapper) =>
  site.findAll('main button').find((one) => one.text().startsWith('Show more'));

describe('AC-12: the list at the edges of a page', () => {
  test.each([
    [1, 1, []],
    [19, 19, []],
    [20, 20, []],
    [21, 20, [21]],
    [40, 20, [40]],
    [41, 20, [40, 41]],
  ])('%s stations', async (count, first, next) => {
    answerWith(answer(many(count)));
    const site = await open(here);
    expect(cards(site)).toHaveLength(first);
    for (const length of next) {
      await more(site)!.trigger('click');
      expect(cards(site)).toHaveLength(length);
    }
    expect(more(site)).toBeUndefined();
    expect(site.getComponent(StationMap).props('stations')).toHaveLength(count);
  });

  test('another filter starts again at 20', async () => {
    answerWith(answer(many(45)));
    const site = await open(here);
    await more(site)!.trigger('click');
    expect(cards(site)).toHaveLength(40);
    await site.get('[data-part="more"] input').setValue(false);
    expect(cards(site)).toHaveLength(20);
  });
});

describe('AC-5, AC-52, AC-106: what a card says', () => {
  test.each<[string, Partial<StationSummary>, string]>([
    ['no network', { network: null }, 'Network not known'],
    ['no power', { maxPowerKw: null }, 'power not known'],
    ['0 km', { distanceKm: 0.04 }, '0.0 km'],
    ['rounding', { distanceKm: 9.96 }, '10.0 km'],
    [
      'both',
      { road: { name: 'NH-48', direction: 'both', towards: null } },
      'NH-48, both directions',
    ],
    [
      'unknown direction',
      { road: { name: 'NH-48', direction: 'unknown', towards: null } },
      'NH-48, direction not known',
    ],
    [
      'one direction',
      { road: { name: 'NH-48', direction: 'towards', towards: 'Vadodara' } },
      'NH-48, towards Vadodara only',
    ],
    ['old', { outOfDate: true }, 'This information may be out of date'],
    ['unclear', { vehicleFit: 'unclear' }, 'May not suit cars. Check the connector'],
    ['light', { vehicleFit: 'light_only' }, 'Two- and three-wheelers only'],
  ])('%s', async (_, values, words) => {
    answerWith(answer([station('A', values)]));
    const card = cards(await open(here))[0]!.text();
    expect(card).toContain(words);
    expect(card).toContain('No live status');
  });

  test('a name with markup stays text', async () => {
    answerWith(answer([station('A', { name: '<b id="x">Bad</b>' })]));
    const site = await open(here);
    expect(site.find('#x').exists()).toBe(false);
    expect(text(site)).toContain('<b id="x">Bad</b>');
  });
});

describe('AC-17, AC-47: numbers left out', () => {
  test('one, several and none', async () => {
    answerWith(
      answer(many(1), { omitted: { lightVehicleOnly: 2, outOfService: 0, unknownPower: 1 } }),
    );
    const site = await open(here);
    expect(text(site)).toContain('Left out: 2 stations for two- and three-wheelers only.');
    expect(text(site)).toContain('Left out: 1 station with unknown power.');
    expect(text(site)).not.toContain('out of service.');
  });

  test('also when nothing is left to show', async () => {
    answerWith(answer([], { omitted: { lightVehicleOnly: 3, outOfService: 0, unknownPower: 0 } }));
    const site = await open(here);
    expect(text(site)).toContain('No station matches');
    expect(text(site)).toContain('Left out: 3 stations for two- and three-wheelers only.');
  });

  test('none left out, no statement', async () => {
    answerWith(answer(many(1)));
    expect(text(await open(here))).not.toContain('Left out');
  });
});

test('AC-14: each minimum power is sent as a number', async () => {
  const site = await open(here);
  const sent: unknown[] = [];
  for (const [index, kw] of [7, 22, 50, 100].entries()) {
    await site.findAll('input[type="radio"]')[index + 1]!.setValue(true);
    await vi.waitFor(
      () => {
        const last = mockApi.requests.filter(({ path }) => path === '/searches').at(-1)!;
        expect((last.body as SearchRequest).filters.minPowerKw).toBe(kw);
      },
      { timeout: 3000 },
    );
    sent.push(kw);
  }
  expect(sent).toEqual([7, 22, 50, 100]);
});

test('A slow answer for an old radius never replaces a newer one', async () => {
  const site = await open(here);
  mockApi.use(
    http.post('*/api/v1/searches', async ({ request }) => {
      const { radiusKm } = (await request.json()) as SearchRequest;
      if (radiusKm === 50) await delay(900);
      return HttpResponse.json(answer([station(`R${radiusKm}`)]));
    }),
  );
  const radius = site.get('[data-radius]');
  await radius.setValue('50');
  await new Promise((done) => setTimeout(done, 450));
  await radius.setValue('5');
  await new Promise((done) => setTimeout(done, 1300));
  await flushPromises();
  expect(cards(site)[0]!.text()).toContain('Station R5');
});

test.each<[string, SearchOrigin | string]>([
  ['a place', village],
  ['an area', '/in/test-state/test-city'],
  ['a partly covered area', '/in/test-state/test-highway'],
  ['an uncovered area', '/in/test-state/test-town'],
])('AC-119: %s says nothing about where the driver is', async (_, from) => {
  const site = await open(from);
  expect(site.element.ownerDocument.body.innerHTML).not.toMatch(/near you|you are|your location/i);
});

test('AC-44, AC-70: Hindi has the same keys and slots as English', () => {
  const slots = (texts: object, path = ''): string[] =>
    Object.entries(texts).flatMap(([key, value]) =>
      typeof value === 'string'
        ? [`${path}${key} ${[...new Set(value.match(/\{\w+\}/g))].sort().join()}`]
        : slots(value as object, `${path}${key}.`),
    );
  expect(slots(hi).sort()).toEqual(slots(en).sort());
});
