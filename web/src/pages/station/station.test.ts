import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { afterEach, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { api, type StationDetail } from '../../app/api/client.ts';
import { schemaProblems } from '../../app/mocks/contract.ts';
import type { Scenario } from '../../app/mocks/scenarios.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';

setUpPageTests();
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'clipboard');
});

const station = '*/api/v1/stations/:id';
const refuse = (code: string, status: number) =>
  http.get(station, () =>
    HttpResponse.json({ error: { code, message: 'SQL', fields: [], requestId: '1' } }, { status }),
  );
const main = (site: VueWrapper) => site.get('main');
const heading = (site: VueWrapper): string => main(site).get('h1').text();
/** The words of a dt, and what is beside it. */
const row = (site: VueWrapper, name: string): string | undefined =>
  main(site)
    .findAll('dt')
    .find((term) => term.text() === name)
    ?.element.nextElementSibling?.textContent?.trim();
const links = (site: VueWrapper): string[] =>
  main(site)
    .findAll('a')
    .map((link) => link.attributes('href') ?? '');
const opened = (): number => mockApi.requests.filter(({ path }) => path === '/events').length;

/** Opens a station and waits for its details and the contact address. */
async function open(id: string, mock: Scenario[] = [], locale = 'en') {
  const { site, router } = await openPage(`/stations/${id}`, { mock, locale });
  await vi.waitFor(() => expect(main(site).find('table').exists()).toBe(true));
  await vi.waitFor(() => expect(main(site).text()).not.toContain('Loading the email address'));
  return { site, router };
}
/** The same for T1 with other values. "faulty" is for values that the contract forbids. */
async function openChanged(change: Partial<StationDetail>, faulty = false) {
  const answer = { ...(await api.getStation('T1')), ...change };
  if (!faulty) expect(schemaProblems('StationDetail', answer)).toBe('');
  mockApi.use(http.get(station, () => HttpResponse.json(answer)));
  mockApi.requests.length = 0;
  return (await open('T1')).site;
}

test('T1 shows everything that is recorded (AC-20, 28, 51, 61, 64, 79, 115)', async () => {
  const { site } = await open('T1');
  const { confirmation } = await api.getStation('T1');
  const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(confirmation.on!),
  );
  expect(heading(site)).toBe('Test station T1');
  expect(document.title).toBe('Test station T1 - EVMarg');
  expect(main(site).get('.network').text()).toBe('Network N1');
  expect(
    main(site)
      .findAll('tbody tr')
      .map((one) => one.text()),
  ).toEqual(['CCS250 kW2', 'Type 27 kW1']);
  const text = main(site).text();
  expect(text).toContain('Operational at last check');
  expect(text).toContain(`Checked in person on ${day}`);
  expect(text).toContain('Check with the network before you travel');
  expect(text).toContain('Finding the charger');
  expect(main(site).get('p[lang=en]').text()).toBe('Basement 2, ask security');
  expect(row(site, 'Address')).toContain('Plot T1, Test Road, Test City 000000');
  expect(row(site, 'Coordinates')).toContain('0.0100, 0.0000');
  expect(row(site, 'Access')).toBe('Open to all');
  expect(row(site, 'Opening hours')).toBe('6 am to 11 pm');
  expect(row(site, 'Price')).toBe(`₹18 per kWh, seen on ${day}`);
  expect(row(site, 'Operator')).toBe('Test Operator Ltd');
  expect(row(site, 'Source')).toContain('EVMarg own check.');
  expect(text).not.toContain('This information may be out of date');
  expect(text).not.toContain('May not suit cars');
});

test('the phone number and website are links that can be selected (AC-113)', async () => {
  const { site } = await open('T1');
  const phone = main(site).get('a[href="tel:18000000001"]');
  expect(phone.text()).toBe('Call N1: 1800 000 0001');
  const website = main(site).get('a[href="https://n1.example/"]');
  expect(website.text()).toBe('N1 website: n1.example');
  expect(website.attributes()).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' });
  for (const link of [phone, website]) expect(link.attributes('draggable')).toBe('false');
});

test('a number with (0) is shown as printed and gets a link that connects (AC-64, 113)', async () => {
  const site = await openChanged({
    network: {
      slug: 'n1',
      name: 'N1',
      phone: '+91 (0)79 1234 5678',
      website: 'https://n1.example/ev/',
    },
  });
  expect(main(site).get('a[href="tel:+917912345678"]').text()).toBe('Call N1: +91 (0)79 1234 5678');
  expect(main(site).get('a[href="https://n1.example/ev/"]').text()).toBe(
    'N1 website: n1.example/ev/',
  );
});

// There is no layout in these tests, so this only guards the styles that were measured in browsers.
const styles = (file: string): string =>
  readFileSync(resolve(import.meta.dirname, file), 'utf8').split('<style scoped>')[1]!;

test('the line for "Copied" is there before it, so that no button moves', async () => {
  const { site } = await open('T1');
  const lines = main(site).findAll('.copy > .result[role=status]');
  expect(lines).toHaveLength(4);
  for (const line of lines) expect(line.text()).toBe('');
  expect(styles('CopyRow.vue')).toMatch(/\.result \{[^}]*min-height: calc\(var\(--lh\) \* 1em\)/);
});

test('connector names have room at large text, and the table stays a table (AC-70)', async () => {
  const css = styles('StationDetails.vue');
  expect(css).toMatch(/tbody th \{[^}]*min-width: 5em/);
  expect(css).toMatch(/\.connectors \{[^}]*container-type: inline-size/);
  expect(css.split('@container (max-width: 17rem)')[1]).toMatch(
    /tr > :first-child \{[^}]*grid-column: 1 \/ -1/,
  );
  // Without these roles, some browsers no longer read it as a table when "display" is changed.
  const { site } = await open('T1');
  const table = main(site).get('.connectors table[role=table]');
  const roles = (row: string): (string | undefined)[] =>
    table.findAll(`${row}[role=row] > *`).map((cell) => cell.attributes('role'));
  expect(table.findAll('[role=rowgroup]')).toHaveLength(2);
  expect(roles('thead tr')).toEqual(['columnheader', 'columnheader', 'columnheader']);
  expect(roles('tbody tr:first-child')).toEqual(['rowheader', 'cell', 'cell']);
});

test('Directions has the coordinates as the destination (AC-27)', async () => {
  const { site } = await open('T1');
  const buttons = main(site).findAll('a.main');
  expect(buttons).toHaveLength(1);
  expect(buttons[0]!.attributes('href')).toBe(
    'https://www.google.com/maps/dir/?api=1&destination=0.01%2C0',
  );
});

test('the report link has the name and our ID, and nothing about the driver (AC-117)', async () => {
  sessionStorage.setItem('evmarg-origin', '{"kind":"device","lat":12.3456,"lon":65.4321}');
  // The ID of the answer, not the one that was typed
  const { site } = await open('t1');
  const link = main(site).get('a[href^="mailto:"]');
  expect(link.element.parentElement!.textContent).toBe(
    'Something wrong with this listing? Email contact@evmarg.example',
  );
  expect(decodeURIComponent(link.attributes('href')!)).toBe(
    'mailto:contact@evmarg.example?subject=Test station T1 (station ID T1)',
  );
  expect(main(site).html()).not.toMatch(/12\.34|65\.43/);
});

test('without a contact address the placeholder is text (AC-118)', async () => {
  const { site } = await open('T1', ['no-email']);
  expect(main(site).text()).toContain('Email [CONTACT EMAIL NOT YET SUPPLIED]');
  expect(links(site).join()).not.toContain('mailto');
});

test('T2 has a website only, no note, and may be out of date (AC-23, 64, 115)', async () => {
  const { site } = await open('T2');
  const text = main(site).text();
  expect(text).toContain('N2 website: n2.example');
  expect(text).not.toContain('Call N2');
  expect(text).toContain('This information may be out of date');
  expect(text).not.toContain('Finding the charger');
  expect(row(site, 'Access')).toBe('Customers only');
  for (const name of ['Opening hours', 'Price', 'Operator'])
    expect(row(site, name)).toBeUndefined();
});

test('T3 is out of service, above Directions and in words', async () => {
  const { site } = await open('T3');
  const [message] = main(site).findAll('.message');
  expect(message!.text()).toMatch(/^Out of service at last check on \d+ \w+ \d{4}$/);
  expect(message!.attributes('role')).toBeUndefined();
  expect(main(site).text()).toContain('Out of service at last check');
  expect(main(site).text()).not.toContain('Operational');
});

test.each([
  ['T7', 'Two- and three-wheelers only'],
  ['T8', 'May not suit cars. Check the connector'],
])('%s warns: %s (BR-15)', async (id, words) => {
  const { site } = await open(id);
  expect(
    main(site)
      .findAll('.message')
      .map((one) => one.text()),
  ).toEqual([words]);
});

test('T7 has a network without contacts, and D4 has no known network (AC-52, 64)', async () => {
  const t7 = await open('T7');
  expect(main(t7.site).text()).toContain(
    "We do not have live status for this station, or contact details for N3. If you have the network's app, check there before you travel",
  );
  expect(links(t7.site).join()).not.toContain('tel:');
  const d4 = await open('D4');
  expect(main(d4.site).get('.network').text()).toBe('Network not known');
  const text = main(d4.site).text();
  expect(text).toContain(
    'We do not have live status for this station, and we do not know its network, so we cannot tell you who to check with',
  );
  expect(text).toContain('Confirmed by the operator on');
  expect(text).not.toContain('Checked in person');
  expect(row(d4.site, 'Source')).toContain('EVMarg list, from the operator.');
  expect(
    main(d4.site)
      .findAll('tbody td')
      .map((cell) => cell.text()),
  ).toEqual(['Not known', '2']);
});

test('T9 says from which direction it can be reached (AC-106)', async () => {
  const { site } = await open('T9');
  expect(main(site).text()).toContain('Can be reached from: NH-T, towards Test City only');
  const road = { name: 'NH-48', direction: 'unknown' as const, towards: null };
  expect(main(await openChanged({ road })).text()).toContain('NH-48, direction not known');
});

test('T4 is never presented as checked (AC-24, 111)', async () => {
  const { site } = await open('T4', ['unchecked']);
  const text = main(site).text();
  expect(text).toContain('Not checked by EVMarg. Reported by F1');
  expect(text).toContain('Date last confirmed: not known');
  expect(text).toContain('This information may be out of date');
  expect(text).not.toMatch(/Checked in person|Confirmed by the operator|own check/);
  expect(row(site, 'Address')).toBe('Not known');
  expect(row(site, 'Source')).toContain('F1. Last updated: not known.');
  expect(main(site).get('a[href="https://f1.example/licence"]').text()).toBe(
    'Licence: Test licence 1.0',
  );
});

test('a station with every optional fact missing reads "Not known" (AC-21)', async () => {
  const site = await openChanged({
    address: null,
    network: null,
    operator: null,
    road: null,
    connectors: [{ code: 'OTHER', label: 'Other', powerKw: null, quantity: null }],
    chargingPoints: null,
    status: 'unknown',
    vehicleFit: 'unclear',
    access: null,
    openingHours: null,
    price: null,
    findingNote: null,
    confirmation: { kind: 'source', on: null },
    outOfDate: true,
  });
  expect(
    main(site)
      .findAll('dt')
      .map((term) => term.text()),
  ).toEqual(['Address', 'Coordinates', 'Source']);
  expect(row(site, 'Address')).toBe('Not known');
  expect(
    main(site)
      .findAll('tbody td')
      .map((cell) => cell.text()),
  ).toEqual(['Not known', 'Not known']);
  expect(main(site).get('.status').text()).toBe('Unknown');
  expect(main(site).text()).not.toMatch(/null|undefined|Finding the charger/);
});

test('values that a later API may send never look better than they are', async () => {
  const site = await openChanged(
    {
      status: 'planned' as never,
      vehicleFit: 'maybe' as never,
      access: 'permit_only' as never,
      live: { state: 'current' },
    },
    true,
  );
  expect(main(site).get('.status').text()).toBe('Unknown');
  const text = main(site).text();
  expect(text).toContain('May not suit cars. Check the connector');
  expect(text).toContain('We do not have live status for this station');
  expect(text).not.toMatch(/Operational|Open to all/);
  expect(row(site, 'Access')).toBe('Not known');
});

test('text from the API stays text, and a wrong contact is not a link', async () => {
  const html = '<img src=x onerror=alert(1)>';
  const site = await openChanged(
    {
      name: html,
      findingNote: `${html} https://n9.example`,
      openingHours: html,
      network: { slug: 'n1', name: html, phone: 'ask Ravi', website: 'javascript:alert(1)' },
      uncheckedSource: { name: html, licenceName: 'L', licenceUrl: 'javascript:alert(2)' },
      sources: [
        {
          name: html,
          licenceName: 'L',
          licenceUrl: 'javascript:alert(2)',
          isOwnList: false,
          updatedOn: null,
        },
      ],
    },
    true,
  );
  expect(heading(site)).toBe(html);
  expect(main(site).findAll('img')).toHaveLength(0);
  expect(main(site).get('p[lang=en]').findAll('a')).toHaveLength(0);
  expect(links(site).join()).not.toMatch(/javascript|tel:/);
  expect(main(site).text()).toContain('ask Ravi');
  expect(main(site).text()).toContain('Licence: L');
});

test('it copies the address and coordinates, and says so (AC-28)', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const { site } = await open('T1');
  for (const [name, value] of [
    ['Copy address', 'Plot T1, Test Road, Test City 000000'],
    ['Copy coordinates', '0.0100, 0.0000'],
    ['Copy phone number', '1800 000 0001'],
    ['Copy website address', 'n1.example'],
  ]) {
    const button = main(site).get(`button[aria-label="${name}"]`);
    await button.trigger('click');
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(value);
    const copy = button.element.closest('.copy')!;
    expect(copy.querySelector('[role=status]')!.textContent).toBe('Copied');
  }
  writeText.mockRejectedValue(new Error('refused'));
  await main(site).get('button[aria-label="Copy address"]').trigger('click');
  await flushPromises();
  expect(main(site).text()).toContain('Could not copy. Select the text instead.');
});

test('opening a station is counted once, when it has loaded (AC-36)', async () => {
  const { site } = await open('T1');
  expect(mockApi.requests.filter(({ path }) => path === '/events')).toEqual([
    { method: 'POST', path: '/events', body: { type: 'station_opened' } },
  ]);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  dispatchEvent(new Event('offline'));
  await nextTick();
  await main(site).get('.message button').trigger('click');
  await flushPromises();
  expect(opened()).toBe(1);
});

test('a station that is not visible shows only that (BR-5)', async () => {
  const { site } = await openPage('/stations/T99');
  await vi.waitFor(() => expect(heading(site)).toBe('This station is not listed'));
  expect(document.title).toBe('This station is not listed - EVMarg');
  expect(main(site).text()).toBe('This station is not listedFind a chargerBrowse by state');
  expect(links(site)).toEqual(['/', '/states']);
  expect(main(site).find('[data-loading]').exists()).toBe(false);
  expect(opened()).toBe(0);
});

test('while it loads it says so', async () => {
  const { site } = await openPage('/stations/T1', { mock: ['never-answers'] });
  expect(main(site).get('[data-loading] [role=status]').text()).toBe('Loading station');
});

test('a failure on our side can be tried again', async () => {
  const { site } = await openPage('/stations/T1', { mock: ['server-error'] });
  await vi.waitFor(() => expect(heading(site)).toBe('We could not open this station'));
  expect(main(site).get('[role=alert]').text()).toContain('Something went wrong on our side');
  expect(main(site).find('[data-loading]').exists()).toBe(false);
  expect(main(site).text()).not.toContain('not listed');
  mockApi.play();
  const button = main(site).get('button');
  (button.element as HTMLElement).focus();
  await button.trigger('click');
  await vi.waitFor(() => expect(heading(site)).toBe('Test station T1'));
  await flushPromises();
  expect(document.activeElement).toBe(main(site).get('.page').element);
});

test('too many requests has its own words', async () => {
  mockApi.use(refuse('rate_limited', 429));
  const { site } = await openPage('/stations/T1');
  await vi.waitFor(() =>
    expect(main(site).get('[role=alert]').text()).toBe(
      'Too many requests in a short time. Try again shortly.',
    ),
  );
});

test('offline keeps what was loaded, and the message goes when the connection is back (FC-5)', async () => {
  const { site } = await open('T1');
  const words = 'You appear to be offline. The details already loaded are still shown.';
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  dispatchEvent(new Event('offline'));
  await nextTick();
  expect(main(site).text()).toContain(words);
  mockApi.play('offline');
  await main(site).get('.message button').trigger('click');
  await flushPromises();
  expect(main(site).text()).toContain(words);
  expect(heading(site)).toBe('Test station T1');
  online.mockReturnValue(true);
  mockApi.play();
  dispatchEvent(new Event('online'));
  await vi.waitFor(() => expect(main(site).findAll('.message')).toHaveLength(0));
});

test('it opens by itself when the connection comes back', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const { site } = await openPage('/stations/T1', { mock: ['offline'] });
  await vi.waitFor(() => expect(main(site).text()).toContain('You appear to be offline.'));
  online.mockReturnValue(true);
  mockApi.play();
  dispatchEvent(new Event('online'));
  await vi.waitFor(() => expect(heading(site)).toBe('Test station T1'));
});

test('a station that was taken off the list meanwhile does not stay on screen', async () => {
  const { site } = await open('T1');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  dispatchEvent(new Event('offline'));
  await nextTick();
  mockApi.use(refuse('station_not_listed', 404));
  await main(site).get('.message button').trigger('click');
  await vi.waitFor(() => expect(heading(site)).toBe('This station is not listed'));
  expect(main(site).find('table').exists()).toBe(false);
});

test('Back to results goes back, and a station opened by its address leads to its area', async () => {
  const direct = await open('T9');
  const area = main(direct.site).get('.back');
  expect(area.text()).toBe('Chargers in Test Highway');
  expect(area.attributes('href')).toBe('/in/test-state/test-highway');

  const { site, router } = await openPage('/states');
  // The browser keeps "back" for each page. The history of these tests does not.
  await router.push({ path: '/stations/T1', state: { back: '/in/test-state/test-city' } });
  await flushPromises();
  const link = main(site).get('.back');
  expect(link.text()).toBe('Back to results');
  expect(link.attributes('href')).toBe('/in/test-state/test-city');
  await link.trigger('click');
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/states'));
});

test('in Hindi the note stays marked as English', async () => {
  const { site } = await open('T1', [], 'hi-test');
  expect(document.documentElement.lang).toBe('hi');
  expect(main(site).get('p[lang=en]').text()).toBe('Basement 2, ask security');
  expect(main(site).text()).toContain('चार्जर कैसे ढूँढें');
});
