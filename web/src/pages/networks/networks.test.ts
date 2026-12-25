import { http, HttpResponse } from 'msw';
import type { VueWrapper } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import type { NetworksPage } from '../../app/api/client.ts';
import type { Scenario } from '../../app/mocks/scenarios.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';

setUpPageTests();

async function open(...mock: Scenario[]): Promise<VueWrapper> {
  const { site } = await openPage('/networks', { mock });
  await vi.waitFor(() => expect(site.find('main [data-loading]').exists()).toBe(false));
  return site;
}
const lines = (site: VueWrapper) =>
  site
    .findAll('main ul:last-of-type > li')
    .map((card) => [
      card.get('h3').text(),
      ...card.findAll('dl div').map((line) => line.findAll('dt, dd').map((part) => part.text())),
    ]);

test('AC-54: covered areas with their status, and the numbers of each network', async () => {
  const site = await open();
  expect(site.findAll('main ul:first-of-type > li').map((card) => card.text())).toEqual([
    'Test CityVerified',
    'Test HighwayPartly covered',
  ]);
  const live = ['Live availability', 'Not supplied'];
  expect(lines(site)).toEqual([
    [
      'N1',
      ['All areas', '3 stations'],
      ['Test City', '2 stations'],
      ['Test Highway', '1 station'],
      live,
    ],
    [
      'N2',
      ['All areas', '3 stations'],
      ['Test City', '3 stations'],
      ['Test Highway', 'None listed'],
      live,
    ],
  ]);
  expect(site.text()).toContain('Other networks and stations exist and are not yet included.');
});

test('AC-54: with two states the state of each area is named', async () => {
  const site = await open('two-states');
  expect(lines(site)[0]).toContainEqual(['Test City 2, Test State 2', '1 station']);
});

test('AC-54: it says when a station supplies live availability', async () => {
  const answer: NetworksPage = {
    areas: [],
    networks: [{ slug: 'n1', name: 'N1', stationCount: 1, hasLiveStatus: true, byArea: [] }],
  };
  mockApi.use(http.get('*/api/v1/networks', () => HttpResponse.json(answer)));
  const site = await open();
  expect(site.text()).toContain('Supplied by at least one station');
  expect(site.text()).toContain('We do not cover any area yet.');
});

test('before the first station it does not name a network', async () => {
  const site = await open('nothing-covered');
  expect(site.text()).toContain('We do not list any network yet.');
  expect(site.find('main li').exists()).toBe(false);
});

test('a failure can be tried again', async () => {
  const site = await open('server-error');
  expect(site.get('main [role=alert]').text()).toContain('we could not load the networks');
  mockApi.play();
  await site.get('main button').trigger('click');
  await vi.waitFor(() => expect(site.text()).toContain('N2'));
});

test('it says that it is loading', async () => {
  const { site } = await openPage('/networks', { mock: ['never-answers'] });
  expect(site.get('main [data-loading]').text()).toBe('Loading networks');
});
