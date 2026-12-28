import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RouteLocationNormalized } from 'vue-router';
import appSource from './App.vue?raw';
import { scrollBehavior } from './scroll.ts';
import { openPage, setUpPageTests } from './testing.ts';

setUpPageTests();

const gestures = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
const position = { left: 0, top: 2000 };
const place = (path: string, hash = '') => ({ path, hash }) as RouteLocationNormalized;

/** Opens a page, and returns a function that is called with the answer when the wait is over. */
function go(to: RouteLocationNormalized, saved: typeof position | null = null) {
  const done = vi.fn();
  // vue-router types "this" as the router, which this function does not use.
  const answer = Reflect.apply(scrollBehavior, undefined, [to, place('/from'), saved]);
  void (answer as Promise<unknown>).then(done);
  return done;
}
const goBack = () => go(place('/to'), position);
const pass = (time: number) => vi.advanceTimersByTimeAsync(time);

const setHeight = (height: number) =>
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height);

/** The main part of a page, with this in it. */
function show(html: string): HTMLElement {
  const main = document.body.appendChild(document.createElement('main'));
  main.innerHTML = html;
  return main;
}
const blocks = '<div data-loading>Loading</div>';

const watchListeners = () => ({
  added: vi.spyOn(globalThis, 'addEventListener').mock,
  removed: vi.spyOn(globalThis, 'removeEventListener').mock,
});
let listeners: ReturnType<typeof watchListeners>;
/** The names of the gestures that are still listened for. */
const listening = (): string[] =>
  listeners.added.calls
    .filter(([name, use]) => !listeners.removed.calls.some(([n, u]) => n === name && u === use))
    .map(([name]) => name)
    .filter((name) => gestures.includes(name));

beforeEach(() => {
  vi.useFakeTimers();
  listeners = watchListeners();
});

afterEach(() => {
  // Ends a wait that a failed test left behind.
  go(place('/end'));
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test('the wait ends a little after 15 seconds, also when the page never stops loading', async () => {
  show(blocks);
  setHeight(innerHeight);
  const done = goBack();
  await pass(15_000);
  expect(done).not.toHaveBeenCalled();
  await pass(1000);
  expect(done).toHaveBeenCalledExactlyOnceWith(position);
});

test('loading that starts again and again does not make the wait longer', async () => {
  const main = show(blocks);
  setHeight(innerHeight);
  const done = goBack();
  for (let time = 0; time < 16_000; time += 1000) {
    main.innerHTML = main.innerHTML ? '' : blocks;
    await pass(1000);
  }
  expect(done).toHaveBeenCalledExactlyOnceWith(position);
});

test('a wait for a part of a page has the same limit', async () => {
  show(blocks);
  const done = go(place('/to', '#coverage'));
  await pass(15_000);
  expect(done).not.toHaveBeenCalled();
  await pass(1000);
  expect(done).toHaveBeenCalledExactlyOnceWith(false);
});

test.each([
  ['hidden themselves', '<div data-loading style="display: none"></div>'],
  ['inside something hidden', `<div style="display: none">${blocks}</div>`],
  ['outside the main part', ''],
])('loading blocks %s do not count', async (where, html) => {
  show(html);
  if (where.startsWith('outside')) document.body.insertAdjacentHTML('beforeend', blocks);
  setHeight(innerHeight);
  const done = goBack();
  await pass(2900);
  expect(done).not.toHaveBeenCalled();
  await pass(200);
  expect(done).toHaveBeenCalledExactlyOnceWith(position);
});

test('hidden blocks do not hide that others are displayed', async () => {
  show(`<div style="display: none">${blocks}</div>${blocks}`);
  setHeight(innerHeight);
  const done = goBack();
  await pass(10_000);
  expect(done).not.toHaveBeenCalled();
});

test('the 3 seconds start again when loading starts again', async () => {
  const main = show('');
  setHeight(innerHeight);
  const done = goBack();
  await pass(2000);
  main.innerHTML = blocks;
  await pass(2000);
  main.innerHTML = '';
  await pass(2900);
  expect(done).not.toHaveBeenCalled();
  await pass(200);
  expect(done).toHaveBeenCalledExactlyOnceWith(position);
});

/** A busy phone: the page is looked at once in 400 ms, however often that was asked for. */
function lookRarely(): void {
  const { setInterval: repeat } = globalThis;
  vi.spyOn(globalThis, 'setInterval').mockImplementation(((use: () => void) =>
    repeat(use, 400)) as typeof setInterval);
}

test('on a busy phone the limits are the same in time', async () => {
  lookRarely();
  setHeight(innerHeight);
  const short = goBack();
  await pass(3500);
  expect(short).toHaveBeenCalledExactlyOnceWith(position);

  // Just short of the position: over when the height has stood still for half a second.
  setHeight(position.top + innerHeight - 60);
  const almost = goBack();
  await pass(400);
  expect(almost).not.toHaveBeenCalled();
  await pass(1200);
  expect(almost).toHaveBeenCalledExactlyOnceWith(position);

  show(blocks);
  setHeight(innerHeight);
  const loading = goBack();
  await pass(16_000);
  expect(loading).toHaveBeenCalledExactlyOnceWith(position);
});

test('a page that keeps growing has not settled', async () => {
  const height = setHeight(position.top + 100);
  const done = goBack();
  for (let more = 0; more < 5; more += 1) {
    await pass(400);
    height.mockReturnValue(position.top + 110 + more);
  }
  expect(done).not.toHaveBeenCalled();
});

test.each([
  ['much shorter than the position', 1769],
  ['only a little higher than the window', innerHeight + 1],
])('a list that is now %s does not move long after it has loaded', async (_what, height) => {
  const main = show(blocks);
  setHeight(innerHeight);
  const done = goBack();
  await pass(4000);
  expect(done).not.toHaveBeenCalled();
  main.innerHTML = '';
  setHeight(height);
  await pass(400);
  expect(done).not.toHaveBeenCalled();
  await pass(300);
  expect(done).toHaveBeenCalledExactlyOnceWith(position);
});

test.each<[string, () => unknown]>([
  ['the page is long enough', () => setHeight(5000)],
  ['the page has settled', () => setHeight(position.top + innerHeight - 60)],
  ['3 seconds have passed', () => pass(3100)],
  ['the driver touches the page', () => dispatchEvent(new Event('touchstart'))],
  ['the driver opens another page', () => go(place('/other'))],
])('no timer or listener is left when %s', async (_when, end) => {
  setHeight(innerHeight);
  const done = goBack();
  await pass(100);
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  expect(listening()).toEqual(gestures);
  await end();
  // Looked at as soon as the wait is over: a timer left behind must not have the time to run out.
  for (let looks = 0; looks < 20 && !done.mock.calls.length; looks += 1) await pass(50);
  expect(done).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  expect(listening()).toEqual([]);
});

test('no timer or listener is left after the longest wait', async () => {
  show(blocks);
  setHeight(innerHeight);
  goBack();
  await pass(15_400);
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  expect(listening()).toEqual(gestures);
  await pass(100);
  expect(vi.getTimerCount()).toBe(0);
  expect(listening()).toEqual([]);
});

describe('the message that a page is slow to open', () => {
  // happy-dom has no layout, so this checks the reason, not the position: with any height, the message
  // makes the browser move the page below it, and the router saves the position it moved to.
  test('takes no height in the page that is being left', async () => {
    const styles = document.head.appendChild(document.createElement('style'));
    styles.textContent = /<style scoped>(.*)<\/style>/s.exec(appSource)![1]!;
    vi.useRealTimers();
    const { site, router } = await openPage('/no-page');
    vi.useFakeTimers();
    router.beforeResolve(() => new Promise(() => undefined));
    void router.push('/privacy');
    await pass(400);
    // Without its text at first, because some screen readers only read out what changes in a status.
    const message = site.get<HTMLElement>('main > [role=status]');
    expect(message.element.childElementCount).toBe(0);
    await pass(200);
    expect(site.get('main > [role=status]').element).toBe(message.element);
    expect(message.text()).toBe('Loading page');
    expect(getComputedStyle(message.element)).toMatchObject({
      display: 'block',
      position: 'sticky',
      height: '0px',
    });
    expect(getComputedStyle(message.get('p').element).position).toBe('absolute');
    styles.remove();
  });
});

describe('the message that a page could not be opened', () => {
  const height = 166;

  /** A page with the message, scrolled to 420. happy-dom has no layout, so this gives it one. */
  async function openWithMessage() {
    vi.useRealTimers();
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    const { site, router } = await openPage('/before');
    // A second page, so that Back has somewhere to go.
    await router.push('/no-page');
    router.addRoute({ path: '/broken', component: () => Promise.reject(new Error('no file')) });
    await router.push('/broken').catch(() => undefined);
    await flushPromises();
    const message = site.get<HTMLElement>('main > .wrap').element;
    expect(message.textContent).toContain('Try again');
    let top = 420;
    const shown = (): boolean => message.isConnected && !message.hidden;
    const page = site.get('main').element.lastElementChild!;
    vi.spyOn(page, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, (shown() ? height : 0) - top),
    );
    vi.spyOn(globalThis, 'scrollBy').mockImplementation(((_x: number, y: number) => {
      top += y;
    }) as typeof scrollBy);
    /** What the router would save now. */
    const look = vi.fn(() => ({ top, shown: shown() }));
    return { site, router, look };
  }
  const without = { top: 420 - height, shown: false };

  test('is gone, with its height, when a link saves the position', async () => {
    const { router, look } = await openWithMessage();
    const { push } = router.options.history;
    vi.spyOn(router.options.history, 'push').mockImplementation((...to) => {
      look();
      push(...to);
    });
    await router.push('/privacy');
    expect(look).toHaveReturnedWith(without);
  });

  test('is gone, with its height, when Back saves the position', async () => {
    const { router, look } = await openWithMessage();
    router.options.history.listen(look);
    router.options.history.go(-1);
    expect(look).toHaveReturnedWith(without);
  });

  test('is gone, with its height, when the site is left', async () => {
    // The router listens before App.vue is on the page. Without "capture", as browsers ignore it here.
    const early = vi.fn();
    addEventListener('pagehide', early);
    const { look } = await openWithMessage();
    early.mockImplementation(look);
    dispatchEvent(new Event('pagehide'));
    removeEventListener('pagehide', early);
    expect(look).toHaveReturnedWith(without);
  });

  test('stays where it is while the next page loads, and when that fails too', async () => {
    const { site, router, look } = await openWithMessage();
    let fail = (): void => undefined;
    const file = new Promise<never>((_resolve, reject) => {
      fail = () => reject(new Error('no file'));
    });
    router.addRoute({ path: '/broken-too', component: () => file });
    const opened = router.push('/broken-too').catch(() => undefined);
    await flushPromises();
    expect(look()).toEqual({ top: 420, shown: true });
    fail();
    await opened;
    await flushPromises();
    expect(look()).toEqual({ top: 420, shown: true });
    expect(site.find('main [role=alert]').exists()).toBe(true);
  });
});
