import { expect, test, vi } from 'vitest';
import { searchOrigin } from '../../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';

setUpPageTests();

async function open(...mock: 'no-email'[]) {
  const { site } = await openPage('/privacy', { mock });
  await vi.waitFor(() => expect(site.text()).not.toContain('Loading the email address'));
  return site;
}

test('AC-46: it says what is sent, kept on the device, and logged', async () => {
  const text = (await open()).get('main').text();
  expect(text).toContain('only when you press "Use my location"');
  expect(text).toContain('Your browser keeps your last search in the tab you use: your position');
  expect(text).toContain('180 days');
  expect(text).toContain('We run the map and the place search on our own server');
  expect(text).toContain('Google Maps');
  expect(text).toContain('EVMarg is run by [Legal name of the owner].');
});

test('AC-36, AC-66: it names everything that the daily totals count', async () => {
  const text = (await open()).get('main').text();
  expect(text).toContain(
    'we count searches, searches with no result, searches that find two or more networks, ' +
      'areas opened, stations opened, Directions presses and refused requests',
  );
});

test('AC-70: the Hindi test text names the same daily totals', async () => {
  const { site } = await openPage('/privacy', { locale: 'hi-test' });
  expect(site.text()).toContain('बिना नतीजे वाली खोजें, दो या ज़्यादा नेटवर्क वाली खोजें');
});

test('the position is kept in the session storage of the tab, and in no cookie, as the page says', async () => {
  searchOrigin.value = { kind: 'device', lat: 0.01, lon: 0.02 };
  await open();
  expect(JSON.stringify({ ...sessionStorage })).toContain('0.01');
  expect(localStorage).toHaveLength(0);
  expect(document.cookie).toBe('');
});

test('AC-117: the contact address opens a new email', async () => {
  const site = await open();
  expect(site.get('main a[href^="mailto:"]').attributes('href')).toBe(
    'mailto:contact@evmarg.example',
  );
  expect(site.text()).toContain(
    'To report a mistake or ask for a station to be removed, email contact@evmarg.example',
  );
});

test('AC-118: without an address the placeholder is text and not a link', async () => {
  const site = await open('no-email');
  expect(site.text()).toContain('email [CONTACT EMAIL NOT YET SUPPLIED]');
  expect(site.find('main a[href^="mailto:"]').exists()).toBe(false);
});

test('the text stays when the contact address cannot be loaded, which can be asked for again', async () => {
  const { site } = await openPage('/privacy', { mock: ['server-error'] });
  await vi.waitFor(() => expect(site.text()).toContain('We could not load the email address.'));
  expect(site.text()).toContain('Security logs');
  mockApi.play();
  await site.get('main button').trigger('click');
  await vi.waitFor(() => expect(site.find('main a[href^="mailto:"]').exists()).toBe(true));
});
