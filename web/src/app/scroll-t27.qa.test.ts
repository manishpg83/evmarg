// QA tests for T27, round 1: a list that is much shorter after Back, and the message "Loading page".
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { RouteLocationNormalized } from 'vue-router';
import { scrollBehavior } from './scroll.ts';
import { openPage, setUpPageTests } from './testing.ts';

setUpPageTests();

const saved = { left: 0, top: 2000 };
const place = (path: string) => ({ path, hash: '' }) as RouteLocationNormalized;
const pass = (time: number) => vi.advanceTimersByTimeAsync(time);
const setHeight = (height: number) =>
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height);

function go(position: typeof saved | null) {
  const done = vi.fn();
  const answer = Reflect.apply(scrollBehavior, undefined, [place('/to'), place('/from'), position]);
  void (answer as Promise<unknown>).then(done);
  return done;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  go(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test('a shorter list that is still growing is not taken for finished', async () => {
  const height = setHeight(innerHeight + 100);
  const done = go(saved);
  for (let step = 1; step <= 5; step += 1) {
    await pass(400);
    height.mockReturnValue(innerHeight + 100 + step * 100);
  }
  expect(done).not.toHaveBeenCalled();
  height.mockReturnValue(saved.top + innerHeight);
  await pass(100);
  expect(done).toHaveBeenCalledExactlyOnceWith(saved);
});

test('a shorter list does not move when the driver touches it within the half second', async () => {
  setHeight(innerHeight + 500);
  const done = go(saved);
  await pass(300);
  dispatchEvent(new Event('touchstart'));
  await pass(5000);
  expect(done).toHaveBeenCalledExactlyOnceWith(false);
});

test('a page that only fills the window still gets the full 3 seconds', async () => {
  setHeight(innerHeight);
  const done = go(saved);
  await pass(2900);
  expect(done).not.toHaveBeenCalled();
  await pass(200);
  expect(done).toHaveBeenCalledExactlyOnceWith(saved);
});

test('the message comes after half a second, and goes when the page opens', async () => {
  vi.useRealTimers();
  const { site, router } = await openPage('/no-page');
  let open = (): void => undefined;
  router.beforeResolve(() => new Promise<void>((resolve) => (open = resolve)));
  vi.useFakeTimers();
  const opened = router.push('/another-page');
  const message = () => site.find('main > [role=status]');
  // Since T35 the status is there at once, without text: some screen readers only read out a change.
  await pass(0);
  const status = message().element;
  expect(status.textContent.trim()).toBe('');
  expect(status.childElementCount).toBe(0);
  await pass(450);
  expect(message().element).toBe(status);
  expect(status.childElementCount).toBe(0);
  expect(site.text()).not.toContain('Loading page');
  await pass(100);
  expect(message().element).toBe(status);
  expect(message().text()).toBe('Loading page');
  open();
  await opened;
  await pass(0);
  expect(message().exists()).toBe(false);
});

test('a page that opens within half a second shows no message, also not later', async () => {
  vi.useRealTimers();
  const { site, router } = await openPage('/no-page');
  router.beforeResolve(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));
  vi.useFakeTimers();
  const opened = router.push('/another-page');
  await pass(390);
  expect(site.text()).not.toContain('Loading page');
  await pass(60);
  await opened;
  await pass(5000);
  expect(site.find('main > [role=status]').exists()).toBe(false);
});

test('the message is in the language of the page and leaves the focus where it was', async () => {
  vi.useRealTimers();
  const { site, router } = await openPage('/no-page', { locale: 'hi-test' });
  router.beforeResolve(() => new Promise(() => undefined));
  const link = site.get<HTMLElement>('footer a').element;
  link.focus();
  expect(document.activeElement).toBe(link);
  vi.useFakeTimers();
  void router.push('/another-page');
  await pass(600);
  const message = site.get('main > [role=status]');
  expect(message.text()).toBe('पेज लोड हो रहा है');
  expect(message.find('a, button, [tabindex]').exists()).toBe(false);
  expect(document.activeElement).toBe(link);
});

test('a page that cannot be opened after all replaces the message', async () => {
  vi.useRealTimers();
  vi.spyOn(console, 'error').mockReturnValue(undefined);
  const { site, router } = await openPage('/no-page');
  let fail = (): void => undefined;
  router.beforeResolve(
    () => new Promise<void>((_resolve, reject) => (fail = () => reject(new Error('no file')))),
  );
  vi.useFakeTimers();
  const opened = router.push('/another-page').catch(() => undefined);
  await pass(600);
  expect(site.get('.opening').text()).toBe('Loading page');
  fail();
  await opened;
  await pass(0);
  expect(site.find('.opening').exists()).toBe(false);
  expect(site.find('main [role=alert]').exists()).toBe(true);
});
