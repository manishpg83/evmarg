import { http, HttpResponse } from 'msw';
import type { VueWrapper } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import type { Scenario } from '../../app/mocks/scenarios.ts';
import data from '../../app/mocks/data.json';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';

setUpPageTests();

async function open(...mock: Scenario[]): Promise<VueWrapper> {
  const { site } = await openPage('/about-data', { mock });
  await vi.waitFor(() => expect(site.find('main [data-loading]').exists()).toBe(false));
  return site;
}
const hrefs = (site: VueWrapper) =>
  site.findAll('main a').map((link) => [link.text(), link.attributes('href')]);

test('AC-46: how and how often stations are checked, the labels, and the date of the list', async () => {
  const text = (await open()).get('main').text();
  expect(text).toContain('Station list last updated on 18 December 2026.');
  expect(text).toContain('A person visits each station, or its operator confirms');
  expect(text).toContain('about every 150 days');
  for (const label of ['Verified', 'Partly covered', 'Not yet covered'])
    expect(text).toContain(label);
});

test('AC-45, AC-46: every source has its credit, licence and links', async () => {
  const site = await open();
  expect(hrefs(site)).toEqual(
    expect.arrayContaining([
      ['Open Charge Map', 'https://openchargemap.org/'],
      ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
      ['OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
      ['ODbL 1.0', 'https://opendatacommons.org/licenses/odbl/1-0/'],
      ['Download our list of places (CSV)', '/data/places.csv'],
      ['Networks we cover', '/networks'],
    ]),
  );
  const text = site.text();
  expect(text).toContain(
    'Our own checks, and details given by operators with permission to publish',
  );
  expect(text).toContain('© OpenStreetMap contributors');
});

// The example answer of the contract, so that the test does not depend on the sample data.
const openChargeMap = {
  name: 'Open Charge Map',
  use: 'leads',
  creditText: 'Open Charge Map contributors',
  url: 'https://openchargemap.org/',
  licenceName: 'CC BY 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
};
const otherSources = data.aboutData.sources.filter((source) => source.use !== 'leads');
const answerSources = (sources: object[]) =>
  mockApi.use(
    http.get('*/api/v1/about-data', () => HttpResponse.json({ ...data.aboutData, sources })),
  );
const leadsText =
  'We use these records only to choose which stations to visit. We do not show them.';

test('AC-130: Open Charge Map is credited, only to choose which stations to visit', async () => {
  answerSources([...otherSources, openChargeMap]);
  const site = await open();
  const name = site.findAll('main dt').find((term) => term.text() === 'Open Charge Map')!;
  expect(name.get('a').attributes('href')).toBe('https://openchargemap.org/');
  const details = name.element.nextElementSibling!;
  expect([...details.querySelectorAll('p')].map((line) => line.textContent.trim())).toEqual([
    'Open Charge Map contributors',
    leadsText,
    'Licence: CC BY 4.0',
  ]);
  expect(details.querySelector('a')?.getAttribute('href')).toBe(
    'https://creativecommons.org/licenses/by/4.0/',
  );
  // The sentence is about leads only, not about our own list or the map.
  expect(site.get('main').text().split(leadsText)).toHaveLength(2);
});

test('AC-130: without a record of Open Charge Map the page does not name it', async () => {
  answerSources(otherSources);
  const text = (await open()).get('main').text();
  expect(text).toContain('OpenStreetMap');
  expect(text).not.toContain('Open Charge Map');
  expect(text).not.toContain(leadsText);
});

test('AC-117: the contact address opens a new email', async () => {
  const site = await open();
  await vi.waitFor(() =>
    expect(hrefs(site)).toContainEqual(['contact@evmarg.example', 'mailto:contact@evmarg.example']),
  );
  expect(site.text()).toContain(
    'To report a mistake or ask for a station to be removed, email contact@evmarg.example',
  );
});

test('AC-118: without an address the placeholder is text and not a link', async () => {
  const site = await open('no-email');
  await vi.waitFor(() => expect(site.text()).toContain('email [CONTACT EMAIL NOT YET SUPPLIED]'));
  expect(site.find('main a[href^="mailto:"]').exists()).toBe(false);
});

test('before the first import it gives no date', async () => {
  const answer = { ...data.aboutData, listUpdatedOn: null };
  mockApi.use(http.get('*/api/v1/about-data', () => HttpResponse.json(answer)));
  const text = (await open()).text();
  expect(text).toContain('The station list has not been filled yet.');
  expect(text).not.toContain('last updated');
});

test('the explanations stay when the sources cannot be loaded, and they can be asked for again', async () => {
  const site = await open('server-error');
  expect(site.text()).toContain('How stations are checked');
  expect(site.text()).toContain('We could not load the date of the station list.');
  mockApi.play();
  const again = site.get<HTMLElement>('main .actions button');
  again.element.focus();
  await again.trigger('click');
  await vi.waitFor(() => expect(site.text()).toContain('18 December 2026'));
  expect(document.activeElement?.textContent).toBe('Sources and credits');
});

test('the text appears together with the data, so that Back and #coverage keep their place', async () => {
  const { site } = await openPage('/about-data', { mock: ['never-answers'] });
  expect(site.find('#coverage').exists()).toBe(false);
  expect(site.get('main [data-loading]').text()).toBe('Loading the page');
});
