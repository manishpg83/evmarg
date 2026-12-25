// QA of T7, round 1. Written from the acceptance criteria, with answers of its own.
import type { VueWrapper } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { expect, test, vi } from 'vitest';
import type { StationDetail } from '../../app/api/client.ts';
import { schemaProblems } from '../../app/mocks/contract.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';

setUpPageTests();

const own = {
  name: 'EVMarg station list',
  licenceName: null,
  licenceUrl: null,
  isOwnList: true,
  updatedOn: '2026-12-13',
};
const answer: StationDetail = {
  id: 'QA-1',
  name: 'QA station',
  lat: 23.0225,
  lon: 72.5714,
  address: 'Plot 1, Test Road 000000',
  state: { slug: 'test-state', name: 'Test State' },
  area: { slug: 'test-city', name: 'Test City', type: 'city', status: 'verified' },
  road: null,
  network: { slug: 'n1', name: 'N1', phone: null, website: null },
  operator: null,
  connectors: [{ code: 'CCS2', label: 'CCS2', powerKw: 50, quantity: 2 }],
  chargingPoints: 888,
  status: 'operational',
  vehicleFit: 'car',
  access: null,
  openingHours: null,
  price: null,
  findingNote: null,
  confirmation: { kind: 'in_person', on: '2026-12-13' },
  outOfDate: false,
  uncheckedSource: null,
  sources: [own],
  live: { state: 'none' },
};

async function show(change: Partial<StationDetail> = {}): Promise<VueWrapper> {
  const body = { ...answer, ...change };
  expect(schemaProblems('StationDetail', body)).toBe('');
  mockApi.use(http.get('*/api/v1/stations/:id', () => HttpResponse.json(body)));
  const { site } = await openPage('/stations/QA-1');
  await vi.waitFor(() => expect(site.get('main').find('table').exists()).toBe(true));
  return site;
}
const words = (site: VueWrapper): string => site.get('main').text();
const hrefs = (site: VueWrapper): string[] =>
  site
    .get('main')
    .findAll('a')
    .map((link) => link.attributes('href') ?? '');

test.each([
  ['a phone only', '+91 79 0000 0000', null, 'Call N1: +91 79 0000 0000', 'N1 website'],
  ['a website only', null, 'http://n1.example/ev', 'N1 website: n1.example/ev', 'Call N1'],
])('AC-64: %s shows one line and not the other', async (_, phone, website, shown, absent) => {
  const site = await show({ network: { slug: 'n1', name: 'N1', phone, website } });
  expect(words(site)).toContain('Check with the network before you travel');
  expect(words(site)).toContain(shown);
  expect(words(site)).not.toContain(absent);
  expect(words(site)).not.toContain('contact details for N1');
});

test('AC-113: the plus sign of a phone number is kept in the link', async () => {
  const network = { slug: 'n1', name: 'N1', phone: '+91 79-0000 0000', website: null };
  expect(hrefs(await show({ network }))).toContain('tel:+917900000000');
});

test('AC-27: both coordinates, also negative ones, are the destination', async () => {
  const link = hrefs(await show({ lat: -1.234567, lon: 72.5 })).find((href) =>
    href.startsWith('https://www.google.com/maps/'),
  );
  expect(new URL(link!).searchParams.get('destination')).toBe('-1.234567,72.5');
});

test('AC-28: coordinates are shown to six decimal places', async () => {
  expect(words(await show({ lat: 23.022512, lon: 72.571365 }))).toContain('23.022512, 72.571365');
});

test.each([
  [false, false],
  [true, true],
])('AC-23: outOfDate %s decides about the warning', async (outOfDate, warns) => {
  const text = words(await show({ outOfDate }));
  expect(text.includes('This information may be out of date')).toBe(warns);
});

test('AC-115: a note of 120 characters is whole, and markup in it stays text', async () => {
  const findingNote = `<b>Gate 2</b> & left ${'x'.repeat(98)}.`;
  expect(findingNote).toHaveLength(120);
  const site = await show({ findingNote });
  expect(words(site)).toContain(findingNote);
  expect(words(site)).toContain('Finding the charger');
});

test('AC-117: a name with & ? # and Hindi letters is whole in the subject', async () => {
  const name = 'A & B? #1 चार्जर 100%';
  const site = await show({ name });
  await vi.waitFor(() => expect(site.get('main').find('a[href^="mailto:"]').exists()).toBe(true));
  const link = new URL(site.get('main').get('a[href^="mailto:"]').attributes('href')!);
  expect(link.searchParams.get('subject')).toBe(`${name} (station ID QA-1)`);
  expect([...link.searchParams.keys()]).toEqual(['subject']);
});

test('AC-106: each direction has its own words', async () => {
  const road = (direction: 'both' | 'unknown') => ({ name: 'NH-48', direction, towards: null });
  expect(words(await show({ road: road('both') }))).toContain('NH-48, both directions');
  expect(words(await show({ road: road('unknown') }))).toContain('NH-48, direction not known');
});

test('design gap 1: the number of charging points is not shown', async () => {
  expect(words(await show())).not.toContain('888');
});

test('AC-61: one type with two powers has two rows, and an unknown quantity says so', async () => {
  const site = await show({
    connectors: [
      { code: 'CCS2', label: 'CCS2', powerKw: 120, quantity: 1 },
      { code: 'CCS2', label: 'CCS2', powerKw: 60, quantity: null },
      { code: 'TYPE_2', label: 'Type 2', powerKw: null, quantity: 3 },
    ],
  });
  const rows = site.findAll('main tbody tr');
  expect(rows.map((row) => row.findAll('th, td').map((cell) => cell.text()))).toEqual([
    ['CCS2', '120 kW', '1'],
    ['CCS2', '60 kW', 'Not known'],
    ['Type 2', 'Not known', '3'],
  ]);
});

test('AC-20, 21: hours, price, access and operator are left out when not recorded', async () => {
  const text = words(await show());
  for (const label of ['Opening hours', 'Price', 'Access', 'Operator']) {
    expect(text).not.toContain(label);
  }
});

test('AC-20: a price is shown with the date it was seen, not the date of the check', async () => {
  const site = await show({ price: { text: '₹18 per kWh', seenOn: '2026-11-02' } });
  expect(words(site)).toContain('₹18 per kWh, seen on 2 November 2026');
});

test.each([
  ['in_person', 'Checked in person on 13 December 2026', 'Confirmed by the operator'],
  ['operator', 'Confirmed by the operator on 13 December 2026', 'Checked in person'],
] as const)('AC-79: %s has its own words', async (kind, shown, absent) => {
  const text = words(await show({ confirmation: { kind, on: '2026-12-13' } }));
  expect(text).toContain(shown);
  expect(text).not.toContain(absent);
});

test('AC-24: without a date the warning is there even if outOfDate says otherwise', async () => {
  const text = words(await show({ confirmation: { kind: 'source', on: null }, outOfDate: false }));
  expect(text).toContain('Date last confirmed: not known');
  expect(text).toContain('This information may be out of date');
});
