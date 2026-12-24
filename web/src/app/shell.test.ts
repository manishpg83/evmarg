import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { RouteLocationNormalized } from 'vue-router';
import { i18n } from '../i18n/index.ts';
import LoadingBlocks from './components/LoadingBlocks.vue';
import { useFormat } from './format.ts';
import pageFiles from './page-files.json';
import { usePageTitle } from './page-title.ts';
import { scrollBehavior } from './scroll.ts';
import { sessionRef } from './session.ts';
import { useStationText } from './station-text.ts';
import { openPage, setUpPageTests } from './testing.ts';

setUpPageTests();
const root = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

/** Runs something that needs a component around it. */
function inside<T>(use: () => T): T {
  let result!: T;
  mount(
    defineComponent(() => {
      result = use();
      return () => h('i');
    }),
    { global: { plugins: [i18n] } },
  );
  return result;
}

test('the logo in the header and the tab is the artwork of the client', async () => {
  const artwork = read('brand/icon.svg');
  expect(read('web/public/icon.svg')).toBe(artwork);
  const paths = [...artwork.matchAll(/ d="([^"]+)" fill="([^"]+)"/g)].map(([, d, fill]) => ({
    d,
    fill,
  }));
  const { site } = await openPage('/nothing');
  expect(site.findAll('header svg path').map((path) => path.attributes())).toMatchObject(paths);
  expect(paths).toHaveLength(2);
});

test('every icon that index.html and the manifest name exists', () => {
  const named = [read('web/index.html'), read('web/public/manifest.webmanifest')]
    .join()
    .matchAll(/"\/((?:icon|manifest)[^"]+)"/g);
  const files = [...named].map(([, file]) => file);
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) expect(() => read(`web/public/${file}`)).not.toThrow();
});

test('page-files.json names the page files that the router looks for', () => {
  const inRouter = [...read('web/src/app/router.ts').matchAll(/'\.\.\/(pages\/[^']+)'/g)];
  expect(inRouter.map(([, file]) => file).sort()).toEqual(Object.values(pageFiles).sort());
});

test('dates and numbers are written for people in India', () => {
  const { date, distance, number } = inside(useFormat);
  expect(date('2026-12-05')).toBe('5 December 2026');
  expect(distance(1.1119)).toBe('1.1');
  expect(distance(3)).toBe('3.0');
  expect(number(3.3)).toBe('3.3');
  expect(number(50)).toBe('50');
  i18n.global.locale.value = 'hi-test';
  expect(date('2026-12-05')).toContain('दिसंबर');
});

test('the date of a check says who confirmed it', () => {
  const { confirmation, power } = inside(useStationText);
  const on = '2026-12-13';
  expect(confirmation({ kind: 'in_person', on })).toBe('Checked in person on 13 December 2026');
  expect(confirmation({ kind: 'operator', on })).toBe(
    'Confirmed by the operator on 13 December 2026',
  );
  expect(confirmation({ kind: 'source', on })).not.toMatch(/Checked in person|operator/);
  expect(confirmation({ kind: 'source', on: null })).toBe('Date last confirmed: not known');
  expect([power(7), power(null)]).toEqual(['7 kW', 'Not known']);
});

test('a page can name itself after its data', async () => {
  const { site, router } = await openPage('/nothing');
  const name = ref<string>();
  router.addRoute({
    path: '/named',
    name: 'state',
    component: defineComponent(() => {
      usePageTitle(() => name.value);
      return () => h('h1');
    }),
  });
  await router.push('/named');
  expect(document.title).toBe('Browse by state - EVMarg');
  name.value = 'Chargers in Test State';
  await site.vm.$nextTick();
  expect(document.title).toBe('Chargers in Test State - EVMarg');
  await router.push('/privacy');
  await vi.waitFor(() => expect(document.title).toBe('Privacy - EVMarg'));
});

test('a session value lasts until the tab is closed, and survives damaged storage', () => {
  const radius = sessionRef('radius', () => ({ km: 10 }));
  radius.value.km = 25;
  expect(sessionRef('radius', () => ({ km: 10 })).value).toEqual({ km: 25 });
  sessionStorage.setItem('evmarg-radius', '{');
  expect(sessionRef('radius', () => ({ km: 10 })).value).toEqual({ km: 10 });
});

const place = (path: string, hash = '') => ({ path, hash }) as RouteLocationNormalized;
const scroll = (to: RouteLocationNormalized, saved: { left: number; top: number } | null = null) =>
  // vue-router types "this" as the router, which this function does not use.
  Reflect.apply(scrollBehavior, undefined, [to, place('/from'), saved]) as Promise<unknown>;

beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('a new page starts at the top, and a change on the same page does not move it', async () => {
  expect(await scroll(place('/to'))).toEqual({ top: 0 });
  expect(await scroll(place('/from'))).toBe(false);
});

test('going back waits until the page is long enough again', async () => {
  const height = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(100);
  const position = { left: 0, top: 2000 };
  const done = vi.fn();
  void scroll(place('/to'), position).then(done);
  await vi.advanceTimersByTimeAsync(500);
  expect(done).not.toHaveBeenCalled();
  height.mockReturnValue(5000);
  await vi.advanceTimersByTimeAsync(100);
  expect(done).toHaveBeenCalledWith(position);
});

test('it stops waiting when the driver scrolls', async () => {
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(100);
  const scrolled = scroll(place('/to'), { left: 0, top: 2000 });
  await vi.advanceTimersByTimeAsync(250);
  dispatchEvent(new Event('wheel'));
  expect(await scrolled).toBe(false);
  const touched = scroll(place('/to'), { left: 0, top: 2000 });
  dispatchEvent(new Event('touchstart'));
  expect(await touched).toBe(false);
});

test('a wheel event that was meant for the page before does not count', async () => {
  const height = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(100);
  const position = { left: 0, top: 2000 };
  const back = scroll(place('/to'), position);
  // WebKit delivers these about 10 ms after the page has changed.
  dispatchEvent(new Event('wheel'));
  height.mockReturnValue(5000);
  await vi.advanceTimersByTimeAsync(100);
  expect(await back).toEqual(position);
});

test('the sideways swipe that goes back does not count as scrolling', async () => {
  const height = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(100);
  const position = { left: 0, top: 2000 };
  const back = scroll(place('/to'), position);
  await vi.advanceTimersByTimeAsync(300);
  dispatchEvent(Object.assign(new Event('wheel'), { deltaX: 40, deltaY: 3 }));
  height.mockReturnValue(5000);
  await vi.advanceTimersByTimeAsync(100);
  expect(await back).toEqual(position);
});

/** The loading blocks inside the main part of a page, as T4 to T7 use them. */
function showLoading(): () => void {
  const main = document.body.appendChild(document.createElement('main'));
  const blocks = mount(LoadingBlocks, { props: { label: 'Loading' }, attachTo: main });
  return () => {
    blocks.unmount();
    main.remove();
  };
}

test.each([900, 4000, 14_000])(
  'loading blocks that stand still for %i ms do not count as the finished page',
  async (delay) => {
    const loaded = showLoading();
    // As tall as the window at first, then a little taller, as with more blocks.
    const height = vi
      .spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(innerHeight);
    const position = { left: 0, top: 300 };
    const done = vi.fn();
    void scroll(place('/to'), position).then(done);
    await vi.advanceTimersByTimeAsync(delay / 2);
    height.mockReturnValue(innerHeight + 200);
    await vi.advanceTimersByTimeAsync(delay / 2);
    expect(done).not.toHaveBeenCalled();
    loaded();
    height.mockReturnValue(5000);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toHaveBeenCalledWith(position);
  },
);

test.each(['wheel', 'touchstart', 'keydown', 'pointerdown'])(
  'a long wait for data ends at once with %s',
  async (gesture) => {
    const loaded = showLoading();
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(innerHeight);
    const done = vi.fn();
    void scroll(place('/to'), { left: 0, top: 300 }).then(done);
    await vi.advanceTimersByTimeAsync(5000);
    expect(done).not.toHaveBeenCalled();
    dispatchEvent(new Event(gesture));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledWith(false);
    loaded();
  },
);

test('on a loaded page a little too short it goes back once the page has stopped growing', async () => {
  const position = { left: 0, top: 2000 };
  const loaded = showLoading();
  const height = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(2100);
  const done = vi.fn();
  void scroll(place('/to'), position).then(done);
  // Standing still means nothing while the page is loading.
  await vi.advanceTimersByTimeAsync(1500);
  expect(done).not.toHaveBeenCalled();
  loaded();
  height.mockReturnValue(position.top + innerHeight - 60);
  await vi.advanceTimersByTimeAsync(400);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(300);
  expect(done).toHaveBeenCalledWith(position);
});

test('on a page that is now much shorter it goes to the end after 3 seconds', async () => {
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(1500);
  const position = { left: 0, top: 2000 };
  const back = scroll(place('/to'), position);
  await vi.advanceTimersByTimeAsync(3100);
  // The browser goes no further than the end.
  expect(await back).toEqual(position);
});

test('opening another page ends the wait', async () => {
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(100);
  const back = scroll(place('/to'), { left: 0, top: 2000 });
  expect(await scroll(place('/other'))).toEqual({ top: 0 });
  expect(await back).toBe(false);
});

test('a part that never comes leaves the page where it is', async () => {
  const missing = scroll(place('/about-data', '#100%'));
  await vi.advanceTimersByTimeAsync(3100);
  expect(await missing).toBe(false);
});

test('a link to a part of a page waits for that part', async () => {
  const found = scroll(place('/about-data', '#coverage'));
  const part = document.createElement('h2');
  part.id = 'coverage';
  document.body.append(part);
  await vi.advanceTimersByTimeAsync(100);
  expect(await found).toEqual({ el: part });
  part.remove();
});
