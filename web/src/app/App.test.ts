import { flushPromises } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { searchOrigin } from './search-origin.ts';
import { openPage, setUpPageTests } from './testing.ts';

setUpPageTests();
afterEach(() => vi.restoreAllMocks());

const addresses = [
  ['/', 'home'],
  ['/states', 'states'],
  ['/in/test-state', 'state'],
  ['/in/test-state/test-city', 'area'],
  ['/in/test-state/rest', 'area'],
  ['/stations/T1', 'station'],
  ['/networks', 'networks'],
  ['/about-data', 'about'],
  ['/privacy', 'privacy'],
  ['/nothing/here', 'notFound'],
] as const;

test.each(addresses)('%s opens with the header and the four links of AC-46', async (path, name) => {
  const { site, router } = await openPage(path);
  expect(router.currentRoute.value.name).toBe(name);
  const logo = site.get('header a');
  expect(logo.attributes()).toMatchObject({ href: '/', 'aria-label': 'EVMarg' });
  expect(site.get('header nav a').attributes('href')).toBe('/states');
  expect(site.findAll('footer a').map((link) => [link.text(), link.attributes('href')])).toEqual([
    ['About the data', '/about-data'],
    ['Networks we cover', '/networks'],
    ['Browse by state', '/states'],
    ['Privacy', '/privacy'],
  ]);
});

test('an address gives its values to the page', async () => {
  const { router } = await openPage('/in/test-state/test-city');
  expect(router.currentRoute.value.params).toEqual({ state: 'test-state', area: 'test-city' });
});

test.each(['/no/such/page', '/in/Test%20State', '/in/test-state/%3Cb%3E', '/stations/a_b'])(
  '%s is not found, without a technical message',
  async (path) => {
    const { site, router } = await openPage(path);
    expect(router.currentRoute.value.name).toBe('notFound');
    expect(site.get('main h1').text()).toBe('Page not found');
    expect(document.title).toBe('Page not found - EVMarg');
  },
);

test('/search without a search goes to Home', async () => {
  const { router } = await openPage('/search');
  expect(router.currentRoute.value.path).toBe('/');
});

test('/search opens after a search, and the address does not say where', async () => {
  searchOrigin.value = { kind: 'device', lat: 12.5, lon: 77.5 };
  const { router } = await openPage('/search');
  expect(router.currentRoute.value.fullPath).toBe('/search');
  expect(JSON.parse(sessionStorage.getItem('evmarg-origin')!)).toEqual(searchOrigin.value);
});

test('opening another page names it, and moves the focus to its start', async () => {
  const { site, router } = await openPage('/states');
  const spoken = (): string => site.findAll('[role=status]').at(-1)!.text();
  expect(document.title).toBe('Browse by state - EVMarg');
  expect(spoken()).toBe('');
  expect(document.activeElement).toBe(document.body);

  await router.push('/privacy');
  await flushPromises();
  expect(document.title).toBe('Privacy - EVMarg');
  expect(spoken()).toBe('Privacy');
  expect(document.activeElement).toBe(site.get('main').element);
});

test('the skip link moves the focus to the page and leaves the address alone', async () => {
  const { site, router } = await openPage('/networks');
  const skip = site.get('a');
  expect(skip.text()).toBe('Skip to content');
  await skip.trigger('click');
  expect(document.activeElement).toBe(site.get('main').element);
  expect(router.currentRoute.value.fullPath).toBe('/networks');
});

test('a page that cannot be downloaded leaves the old one, with a message', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { site, router } = await openPage('/no-page');
  router.addRoute({ path: '/broken', component: () => Promise.reject(new Error('chunk')) });
  await router.push('/broken').catch(() => undefined);
  await flushPromises();
  expect(site.get('main [role=alert]').text()).toBe(
    'We could not open the page. Try again in a moment.',
  );
  expect(site.get('main').text()).toContain('Try again');
  expect(site.get('main h1').text()).toBe('Page not found');
  expect(log).toHaveBeenCalled();
  log.mockRestore();

  await router.push('/states');
  await flushPromises();
  expect(site.find('main [role=alert]').exists()).toBe(false);
});

test.each(['/in/a-b/c1-2-d', `/in/${'a'.repeat(60)}`])('%s can be a place', async (path) => {
  const { router } = await openPage(path);
  expect(router.currentRoute.value.name).toMatch(/^(state|area)$/);
});

test.each([`/in/${'a'.repeat(61)}`, '/in/a--b/c', '/in/-a', '/in/a/b-'])(
  '%s cannot be a place',
  async (path) => {
    const { site } = await openPage(path);
    expect(site.get('main h1').text()).toBe('Page not found');
  },
);

test('Try again while offline answers each press, and loads the page when online', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const load = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
  const { site, router } = await openPage('/no-page');
  router.addRoute({ path: '/broken', component: () => Promise.reject(new Error('chunk')) });
  await router.push('/broken').catch(() => undefined);
  await flushPromises();
  const message = (): string => site.get('main [role=alert]').text();
  const again = site.get('main button');
  expect(message()).toBe('You appear to be offline.');

  vi.useFakeTimers();
  for (const press of [1, 2]) {
    await again.trigger('click');
    expect(message(), `press ${press}`).toBe('Loading page');
    await vi.advanceTimersByTimeAsync(600);
    expect(message(), `press ${press}`).toBe('You appear to be offline.');
  }
  // A second press while the first is still answered gets its full time too.
  await again.trigger('click');
  await vi.advanceTimersByTimeAsync(400);
  await again.trigger('click');
  await vi.advanceTimersByTimeAsync(400);
  expect(message()).toBe('Loading page');
  await vi.advanceTimersByTimeAsync(200);
  expect(message()).toBe('You appear to be offline.');
  vi.useRealTimers();
  expect(load).not.toHaveBeenCalled();

  online.mockReturnValue(true);
  await again.trigger('click');
  expect(load).toHaveBeenCalledExactlyOnceWith('/broken');
});

test('a page that takes long to open says so', async () => {
  const { site, router } = await openPage('/no-page');
  let open: () => void = () => undefined;
  const waiting = new Promise<void>((resolve) => (open = resolve));
  router.beforeResolve(() => waiting);
  vi.useFakeTimers();
  const opening = router.push('/privacy');
  await vi.advanceTimersByTimeAsync(600);
  expect(site.get('main [role=status]').text()).toBe('Loading page');
  open();
  await vi.advanceTimersByTimeAsync(0);
  await opening;
  vi.useRealTimers();
  await flushPromises();
  expect(site.find('main [role=status]').exists()).toBe(false);
});

test('the Hindi test text fills the shell', async () => {
  const { site } = await openPage('/nothing', { locale: 'hi-test' });
  expect(document.documentElement.lang).toBe('hi');
  expect(site.get('main h1').text()).toBe('पेज नहीं मिला');
  expect(site.get('footer').text()).toContain('गोपनीयता');
  // Only the brand stays in Latin letters.
  expect(site.text().replaceAll('EVMarg', '')).not.toMatch(/[A-Za-z]{2}/);
});
