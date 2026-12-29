import { flushPromises } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { defineComponent, h, ref, type VNode } from 'vue';
import { api, ApiError, type StationSummary } from '../api/client.ts';
import type { Scenario } from '../mocks/scenarios.ts';
import { mockApi, openPart, setUpPageTests } from '../testing.ts';
import BaseButton from './BaseButton.vue';
import BaseMessage from './BaseMessage.vue';
import ContactEmail from './ContactEmail.vue';
import CoverageLabel from './CoverageLabel.vue';
import DirectionsButton from './DirectionsButton.vue';
import LoadFailure from './LoadFailure.vue';
import LoadingBlocks from './LoadingBlocks.vue';
import StationFacts from './StationFacts.vue';

setUpPageTests();

test('BaseButton is a link to a page, a link elsewhere, or a button', async () => {
  const page = await openPart(BaseButton, { props: { to: { name: 'states' }, main: true } });
  expect(page.part.element.tagName).toBe('A');
  expect(page.part.attributes('href')).toBe('/states');
  expect(page.part.classes()).toContain('main');
  const elsewhere = await openPart(BaseButton, { props: { href: 'https://n1.example' } });
  expect(elsewhere.part.attributes('href')).toBe('https://n1.example');
  const { part } = await openPart(BaseButton, { props: { disabled: true } });
  expect(part.element.tagName).toBe('BUTTON');
  expect(part.attributes()).toMatchObject({ type: 'button', disabled: '' });
});

test('only an error is announced by itself', async () => {
  const error = await openPart(BaseMessage, { props: { kind: 'error' } });
  expect(error.part.attributes('role')).toBe('alert');
  const warning = await openPart(BaseMessage, { props: { kind: 'warning' } });
  expect(warning.part.attributes('role')).toBeUndefined();
});

test.each([
  [{ status: 'verified' }, 'Verified'],
  [{ status: 'verified', verifiedOn: '2026-12-15' }, 'Verified on 15 December 2026'],
  [{ status: 'partly_covered' }, 'Partly covered'],
  [{ status: 'not_covered' }, 'Not yet covered'],
  // A status that a later API may send
  [{ status: 'being_checked' }, 'Not yet covered'],
  [{ status: 'being_checked', verifiedOn: '2026-12-15' }, 'Not yet covered'],
])('CoverageLabel says %o in words, with an icon', async (props, words) => {
  const { part } = await openPart(CoverageLabel, { props });
  expect(part.text()).toBe(words);
  expect(part.findAll('svg[aria-hidden=true] > *').length).toBeGreaterThan(0);
});

test('LoadingBlocks says what is loading', async () => {
  const { part } = await openPart(LoadingBlocks, { props: { label: 'Loading areas', count: 2 } });
  expect(part.get('[role=status]').text()).toBe('Loading areas');
  expect(part.findAll('.block')).toHaveLength(2);
});

test.each([
  [new ApiError('offline'), 'You appear to be offline.'],
  [new ApiError('rate_limited', 429), 'Too many requests in a short time. Try again shortly.'],
  [new ApiError('internal_error', 500, { message: 'SQL' }), 'No areas'],
  [new ApiError('invalid_request', 400, { badAddress: true }), 'Page not found'],
])('LoadFailure explains %s and offers to try again', async (error, words) => {
  const { part } = await openPart(LoadFailure, { props: { error, failedText: 'No areas' } });
  expect(part.get('[role=alert]').text()).toBe(words);
  await part.get('button').trigger('click');
  expect(part.emitted('retry')).toHaveLength(1);
});

/** A section with a failure that goes away when it is tried again. */
async function tryAgainIn(parts: (failure: VNode | null) => (VNode | null)[]): Promise<void> {
  const failed = ref(true);
  const retry = (): void => void (failed.value = false);
  const page = defineComponent(() => () => [
    h('h1', 'Outside'),
    h(
      'section',
      { 'aria-label': 'Section' },
      parts(
        failed.value ? h(LoadFailure, { error: new ApiError('offline'), onRetry: retry }) : null,
      ),
    ),
  ]);
  const { part } = await openPart(page);
  const again = part.get<HTMLElement>('button');
  again.element.focus();
  await again.trigger('click');
  await flushPromises();
  expect(part.find('button').exists()).toBe(false);
}

test('after "Try again" the keyboard goes on from the heading above LoadFailure', async () => {
  await tryAgainIn((failure) => [h('h2', 'First'), h('h2', 'Above'), failure, h('h2', 'Below')]);
  expect(document.activeElement?.textContent).toBe('Above');
});

test('without a heading above, the keyboard goes on from the section', async () => {
  await tryAgainIn((failure) => [failure, h('h2', 'Below')]);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Section');
});

test('LoadFailure leaves the keyboard to a page that takes the heading away too', async () => {
  // As on the station page
  await tryAgainIn((failure) => [failure && h('div', [h('h2', 'Failed'), failure])]);
  expect(document.activeElement).toBe(document.body);
});

test('LoadFailure does not take the keyboard from elsewhere', async () => {
  const failed = ref(true);
  const page = defineComponent(() => () => [
    h('section', [
      h('h2', 'Above'),
      h('input'),
      failed.value ? h(LoadFailure, { error: new ApiError('offline') }) : null,
    ]),
  ]);
  const { part } = await openPart(page);
  part.get<HTMLElement>('input').element.focus();
  failed.value = false;
  await flushPromises();
  expect(document.activeElement).toBe(part.get('input').element);
});

test('ContactEmail opens a new email with the subject', async () => {
  const { part } = await openPart(ContactEmail, {
    props: { subject: 'Test station T1 (station ID T1)' },
  });
  await vi.waitFor(() => expect(part.text()).toBe('contact@evmarg.example'));
  const link = new URL(part.attributes('href')!);
  expect(link.pathname).toBe('contact@evmarg.example');
  // Email programs do not read "+" as a space.
  expect(link.search).not.toContain('+');
  expect(link.searchParams.get('subject')).toBe('Test station T1 (station ID T1)');
});

test('ContactEmail shows the placeholder as text while no address is set', async () => {
  const { part } = await openPart(ContactEmail, { mock: ['no-email'] });
  await vi.waitFor(() => expect(part.text()).toBe('[CONTACT EMAIL NOT YET SUPPLIED]'));
  expect(part.element.tagName).toBe('B');
});

test('ContactEmail does not show the placeholder when loading fails', async () => {
  const { part } = await openPart(ContactEmail, { mock: ['server-error'] });
  await vi.waitFor(() => expect(part.text()).toContain('We could not load the email address.'));
  mockApi.play();
  await part.get('button').trigger('click');
  await vi.waitFor(() => expect(part.text()).toBe('contact@evmarg.example'));
});

test.each([
  ['the address', [], 'contact@evmarg.example'],
  ['the placeholder', ['no-email'], '[CONTACT EMAIL NOT YET SUPPLIED]'],
] as [string, Scenario[], string][])(
  'after "Try again" for the email address the keyboard goes on from %s',
  async (_what, mock, words) => {
    // Inside a page, because the component itself changes from one element to another.
    const page = defineComponent(() => () => h('p', [h(ContactEmail)]));
    const { part } = await openPart(page, { mock: ['server-error'] });
    await vi.waitFor(() => expect(part.find('button').exists()).toBe(true));
    const again = part.get<HTMLElement>('button');
    again.element.focus();
    const asked = mockApi.requests.length;
    await again.trigger('click');
    await vi.waitFor(() => expect(mockApi.requests.length).toBeGreaterThan(asked));
    await flushPromises();
    // It failed again, so the button is still there.
    expect(document.activeElement).toBe(again.element);
    mockApi.play(...mock);
    await again.trigger('click');
    await vi.waitFor(() => expect(part.text()).toBe(words));
    // Not by its text: without a focus this is the body, which has the same text.
    expect(document.activeElement).toBe(part.get('p > *').element);
    // Browsers focus nothing else, but happy-dom does.
    expect(document.activeElement!.matches('a[href], [tabindex]')).toBe(true);
  },
);

test.each([
  ['the address', [], 'contact@evmarg.example'],
  ['the placeholder', ['no-email'], '[CONTACT EMAIL NOT YET SUPPLIED]'],
] as [string, Scenario[], string][])(
  '%s of ContactEmail does not take the keyboard when a page is opened',
  async (_what, mock, words) => {
    const page = defineComponent(() => () => h('p', [h(ContactEmail)]));
    const { part } = await openPart(page, { mock });
    expect(document.activeElement).toBe(document.body);
    await vi.waitFor(() => expect(part.text()).toBe(words));
    await flushPromises();
    expect(document.activeElement).toBe(document.body);
  },
);

test('"Try again" for the email address leaves the keyboard where the driver has moved it', async () => {
  const page = defineComponent(() => () => h('p', [h('input'), h(ContactEmail)]));
  const { part } = await openPart(page, { mock: ['server-error'] });
  await vi.waitFor(() => expect(part.find('button').exists()).toBe(true));
  mockApi.play();
  part.get<HTMLElement>('button').element.focus();
  await part.get('button').trigger('click');
  part.get<HTMLElement>('input').element.focus();
  await vi.waitFor(() => expect(part.text()).toBe('contact@evmarg.example'));
  expect(document.activeElement).toBe(part.get('input').element);
});

test('DirectionsButton opens the map with the coordinates and counts the press', async () => {
  const station = { name: 'Test station T1', lat: 0.01, lon: -0.5 };
  const { part } = await openPart(DirectionsButton, { props: { station } });
  expect(part.text()).toBe('Directions');
  expect(part.attributes()).toMatchObject({
    href: 'https://www.google.com/maps/dir/?api=1&destination=0.01%2C-0.5',
    'aria-label': 'Directions to Test station T1',
    target: '_blank',
    rel: 'noopener noreferrer',
  });
  part.element.addEventListener('click', (event: Event) => event.preventDefault());
  await part.trigger('click');
  await flushPromises();
  expect(mockApi.requests.map(({ body }) => body)).toEqual([{ type: 'directions_pressed' }]);
});

const filters = {
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: false,
  includeLightVehicle: true,
};
async function facts(id: string, change: Partial<StationSummary> = {}): Promise<string[]> {
  mockApi.play('unchecked');
  const { stations } = await api.search({
    intent: 'new',
    origin: { kind: 'device', lat: 0, lon: 0 },
    radiusKm: 50,
    filters,
  });
  const station = { ...stations.find((one) => one.id === id)!, ...change };
  const { part } = await openPart(StationFacts, { mock: ['unchecked'], props: { station } });
  return part.findAll('p').map((line) => line.text());
}

test('StationFacts gives the wording of the reference stations', async () => {
  const operational = 'Operational at last check. No live status';
  const old = 'This information may be out of date';
  expect(await facts('T1')).toEqual(['Network N1', 'CCS2, Type 2, up to 50 kW', operational]);
  expect(await facts('T2')).toEqual(['Network N2', 'Type 2, up to 22 kW', operational, old]);
  expect(await facts('T3')).toContain('Out of service at last check. No live status');
  expect(await facts('T4')).toEqual([
    'Network N3',
    'Type 2, power not known',
    'Status unknown. No live status',
    'Not checked by EVMarg. Reported by F1',
    'Date last confirmed: not known',
    old,
  ]);
  expect(await facts('T7')).toContain('Two- and three-wheelers only');
  expect(await facts('T7')).toContain('LECCS, up to 3.3 kW');
  expect(await facts('T8')).toContain('May not suit cars. Check the connector');
  expect(await facts('T9')).toContain('NH-T, towards Test City only');
});

test('StationFacts copes with a missing network and other roads', async () => {
  expect((await facts('T1', { network: null }))[0]).toBe('Network not known');
  const road = { name: 'NH-48', towards: null };
  expect(await facts('T9', { road: { ...road, direction: 'both' } })).toContain(
    'NH-48, both directions',
  );
  expect(await facts('T9', { road: { ...road, direction: 'unknown' } })).toContain(
    'NH-48, direction not known',
  );
});
