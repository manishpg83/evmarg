import { http, HttpResponse } from 'msw';
import type { VueWrapper } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import type { Scenario } from '../../app/mocks/scenarios.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';

setUpPageTests();

async function open(path: string, ...mock: Scenario[]): Promise<VueWrapper> {
  const { site } = await openPage(path, { mock });
  await vi.waitFor(() => expect(site.find('main [data-loading]').exists()).toBe(false));
  return site;
}
const rows = (site: VueWrapper) =>
  site.findAll('main li a').map((row) => [row.attributes('href'), row.text()]);

test('AC-93: every covered state is a link, and the others are not named', async () => {
  const site = await open('/states', 'two-states');
  const covered = 'Parts of this state are covered';
  expect(rows(site)).toEqual([
    ['/in/test-state', `Test State${covered}`],
    ['/in/test-state-2', `Test State 2${covered}`],
  ]);
  expect(site.get('main ul + p').text()).toBe('Other states are not covered yet');
});

test('AC-93: before the first area is covered there is no list', async () => {
  const site = await open('/states', 'nothing-covered');
  expect(site.find('main ul').exists()).toBe(false);
  expect(site.get('main').text()).toContain('Other states are not covered yet');
});

test('AC-94: cities, highways, then the rest of the state, with status and numbers in words', async () => {
  const site = await open('/in/test-state');
  expect(site.get('h1').text()).toBe('Chargers in Test State');
  expect(document.title).toBe('Chargers in Test State - EVMarg');
  expect(site.findAll('main h2').map((heading) => heading.text())).toEqual([
    'Cities',
    'Highways',
    'Everywhere else',
  ]);
  expect(rows(site)).toEqual([
    ['/in/test-state/test-city', 'Test CityVerified on 15 December 20265 stations, 2 networks'],
    ['/in/test-state/test-town', 'Test TownNot yet covered'],
    ['/in/test-state/test-highway', 'Test HighwayPartly covered1 station, 1 network'],
    ['/in/test-state/rest', 'Rest of Test StateNot yet covered'],
  ]);
  expect(site.get('main p a').attributes('href')).toBe('/about-data#coverage');
});

test('AC-94: a covered area with no stations shows 0, and an empty group no heading', async () => {
  const area = { slug: 'a', name: 'A', type: 'city', status: 'partly_covered', verifiedOn: null };
  mockApi.use(
    http.get('*/api/v1/states/:state', () =>
      HttpResponse.json({
        slug: 's',
        name: 'S',
        areas: [{ ...area, stationCount: 0, networkCount: 0 }],
      }),
    ),
  );
  const site = await open('/in/s');
  expect(rows(site)[0]![1]).toBe('APartly covered0 stations, 0 networks');
  expect(site.findAll('main h2')).toHaveLength(2);
});

test('AC-98, FC-10: an unknown state in the address is explained', async () => {
  const site = await open('/in/nowhere');
  expect(site.get('h1').text()).toBe('Page not found');
  expect(document.title).toBe('Page not found - EVMarg');
  expect(site.get('main').text()).toContain('We do not have a state at this web address');
  expect(site.findAll('.actions a').map((link) => link.attributes('href'))).toEqual([
    '/states',
    '/',
  ]);
});

test.each(['/states', '/in/test-state'])('%s: a failure can be tried again', async (path) => {
  const site = await open(path, 'server-error');
  expect(site.get('main [role=alert]').text()).toContain('we could not load the areas');
  mockApi.play();
  const again = site.get<HTMLElement>('.actions button');
  again.element.focus();
  await again.trigger('click');
  await vi.waitFor(() => expect(site.findAll('main li').length).toBeGreaterThan(0));
  expect(document.activeElement).toBe(site.get('h1').element);
  expect(site.find('main [role=alert]').exists()).toBe(false);
});

test.each(['/states', '/in/test-state'])('%s says that it is loading', async (path) => {
  const { site } = await openPage(path, { mock: ['never-answers'] });
  expect(site.get('main [data-loading]').text()).toBe('Loading areas');
});

test.each(['/states', '/in/test-state', '/in/nowhere'])(
  'AC-77: %s gives no opening date and asks for nothing',
  async (path) => {
    const site = await open(path);
    expect(site.find('main input, main textarea, main form').exists()).toBe(false);
    expect(site.get('main').text()).not.toMatch(/coming|soon|opens? (in|on)|notify/i);
  },
);
