// QA tests for T19, round 1: the limits of the wait after Back, and what is left when it is over.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { RouteLocationNormalized } from 'vue-router';
import { scrollBehavior } from './scroll.ts';

const saved = { left: 0, top: 2000 };
const place = (path: string, hash = '') => ({ path, hash }) as RouteLocationNormalized;
const pass = (time: number) => vi.advanceTimersByTimeAsync(time);
const setHeight = (height: number) =>
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height);

function open(to: RouteLocationNormalized, position: typeof saved | null) {
  const done = vi.fn();
  const answer = Reflect.apply(scrollBehavior, undefined, [to, place('/from'), position]);
  void (answer as Promise<unknown>).then(done);
  return done;
}
const goBack = () => open(place('/to'), saved);

/** Gesture listeners on the window: added and not removed. */
let listeners: Set<unknown>[];
const listening = () => listeners.reduce((sum, { size }) => sum + size, 0);
let main: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  const names = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  listeners = names.map(() => new Set());
  const { addEventListener: add, removeEventListener: remove } = globalThis;
  vi.spyOn(globalThis, 'addEventListener').mockImplementation(((...all: Parameters<typeof add>) => {
    listeners[names.indexOf(all[0])]?.add(all[1]);
    add(...all);
  }) as typeof add);
  vi.spyOn(globalThis, 'removeEventListener').mockImplementation(((
    ...all: Parameters<typeof remove>
  ) => {
    listeners[names.indexOf(all[0])]?.delete(all[1]);
    remove(...all);
  }) as typeof remove);
  main = document.body.appendChild(document.createElement('main'));
  setHeight(innerHeight);
});

afterEach(() => {
  open(place('/end'), null);
  main.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test('going back again and again during a wait leaves one wait, and then none', async () => {
  main.innerHTML = '<div data-loading></div>';
  const first = goBack();
  await pass(300);
  const timers = vi.getTimerCount();
  for (let i = 0; i < 5; i += 1) {
    goBack();
    await pass(300);
  }
  expect(first).toHaveBeenCalledExactlyOnceWith(false);
  expect(vi.getTimerCount()).toBe(timers);
  expect(listening()).toBe(4);
  const last = goBack();
  await pass(15_600);
  expect(last).toHaveBeenCalledExactlyOnceWith(saved);
  expect(vi.getTimerCount()).toBe(0);
  expect(listening()).toBe(0);
});

test('a link to a part of a page ends the wait after Back', async () => {
  main.innerHTML = '<div data-loading></div>';
  const back = goBack();
  await pass(300);
  const link = open(place('/other', '#part'), null);
  await pass(100);
  expect(back).toHaveBeenCalledExactlyOnceWith(false);
  main.innerHTML = '<p id="part"></p>';
  await pass(100);
  expect(link).toHaveBeenCalledExactlyOnceWith({ el: document.getElementById('part') });
  expect(vi.getTimerCount()).toBe(0);
  expect(listening()).toBe(0);
});

test('a page just short of the position has not settled while blocks are displayed', async () => {
  main.innerHTML = '<div data-loading></div>';
  setHeight(saved.top + innerHeight - 60);
  const done = goBack();
  await pass(5000);
  expect(done).not.toHaveBeenCalled();
  main.innerHTML = '';
  await pass(700);
  expect(done).toHaveBeenCalledExactlyOnceWith(saved);
});

test('the longest wait does not depend on the page being looked at', async () => {
  main.innerHTML = '<div data-loading></div>';
  // Stands for a page that is so busy that the looks never come.
  vi.spyOn(globalThis, 'setInterval').mockReturnValue(0 as never);
  const done = goBack();
  await pass(15_000);
  expect(done).not.toHaveBeenCalled();
  await pass(1000);
  expect(done).toHaveBeenCalledExactlyOnceWith(saved);
  expect(vi.getTimerCount()).toBe(0);
});

test('blocks that become hidden stop counting at that moment', async () => {
  main.innerHTML = '<div data-loading></div>';
  const done = goBack();
  await pass(5000);
  (main.firstElementChild as HTMLElement).style.display = 'none';
  await pass(2900);
  expect(done).not.toHaveBeenCalled();
  await pass(200);
  expect(done).toHaveBeenCalledExactlyOnceWith(saved);
});

test('a turn of the wheel counts only after the first 200 ms', async () => {
  main.innerHTML = '<div data-loading></div>';
  const done = goBack();
  await pass(150);
  dispatchEvent(Object.assign(new Event('wheel'), { deltaX: 0, deltaY: 40 }));
  await pass(20);
  expect(done).not.toHaveBeenCalled();
  await pass(60);
  dispatchEvent(Object.assign(new Event('wheel'), { deltaX: 0, deltaY: 40 }));
  await pass(20);
  expect(done).toHaveBeenCalledExactlyOnceWith(false);
});
