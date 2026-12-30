import { http, HttpResponse } from 'msw';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { searchOrigin } from '../../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../../app/testing.ts';
import StationMap, { type MapState } from '../../map/StationMap.vue';
import { filters, firstFilters, forgetLastResult } from './search.ts';

// The messages above the list: where the list is after Back and a reload, and how long the message
// about the map stays.
vi.mock('../../map/engine.ts', () => ({ openMap: () => Promise.reject(new Error('No map file')) }));

setUpPageTests();

const wait = { timeout: 5000 };
const slow = { timeout: 20_000 };
const noMap = 'The map is unavailable';
const old = 'Your last results are still shown';

/** There is no layout in a test. Here each message is 124 pixels high, as on a wide screen. */
const messageHeight = 124;
/** What the ResizeObservers of the page would call. */
let resized: (() => void)[] = [];
/** Firefox gives another tiny fraction at each place of the page. */
let fraction = (): number => 0;
const isList = (el: Element): boolean => el.matches('div.list');
const px = (value: string): number => parseFloat(value) || 0;

beforeEach(() => {
  filters.value = firstFilters();
  forgetLastResult();
  resized = [];
  fraction = () => 0;
  scrollTo(0, 0);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly tell: () => void;
      constructor(tell: () => void) {
        this.tell = tell;
      }
      observe(): void {
        if (!resized.includes(this.tell)) resized.push(this.tell);
      }
      disconnect(): void {
        resized = resized.filter((one) => one !== this.tell);
      }
    },
  );
  const original = Reflect.get(Element.prototype, 'getBoundingClientRect') as () => DOMRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.pane')) return new DOMRect(0, 60 - scrollY, 400, 9000);
    if (!isList(this)) return original.call(this);
    const messages = document.querySelectorAll('.messages .message').length;
    const margin = px((this as HTMLElement).style.marginTop);
    const top = 260 + messages * messageHeight + margin + fraction();
    return new DOMRect(0, top - scrollY, 400, 8000);
  });
  const rects = Reflect.get(Element.prototype, 'getClientRects') as () => DOMRectList;
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return isList(this) ? ([new DOMRect(0, 0, 1, 1)] as unknown as DOMRectList) : rects.call(this);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const text = (site: VueWrapper): string => site.get('main').text();
/** Where the first card is on the screen. */
function cards(site: VueWrapper): number {
  const list = site.get<HTMLElement>('div.list').element;
  return list.getBoundingClientRect().top + px(list.style.paddingTop);
}
async function open() {
  searchOrigin.value = { kind: 'device', lat: 0, lon: 0 };
  const opened = await openPage('/search');
  await vi.waitFor(() => expect(opened.site.findAll('.card')).toHaveLength(3), wait);
  return opened;
}
type Opened = Awaited<ReturnType<typeof open>>;
function scroll(top: number): void {
  scrollTo(0, top);
  dispatchEvent(new Event('scroll'));
}
async function leave({ site, router }: Opened): Promise<void> {
  await router.push('/stations/T1');
  await vi.waitFor(() => expect(site.find('.pane').exists()).toBe(false), wait);
}
async function back({ site, router }: Opened): Promise<void> {
  router.back();
  await vi.waitFor(() => expect(site.find('.pane').exists()).toBe(true), wait);
}
/** Loads the site again at the same entry of the history. */
async function reload({ site, router }: Opened): Promise<Opened> {
  const { history } = router.options;
  const state = structuredClone(history.state);
  site.unmount();
  forgetLastResult();
  vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(performance.timeOrigin + 60_000);
  const { createMemoryHistory } = await import('vue-router');
  const { createAppRouter } = await import('../../app/router.ts');
  const { mount } = await import('@vue/test-utils');
  const { i18n } = await import('../../i18n/index.ts');
  const { default: App } = await import('../../app/App.vue');
  const next = createMemoryHistory();
  const again = createAppRouter(next);
  await again.push('/search');
  next.replace('/search', state);
  const page = mount(App, { global: { plugins: [i18n, again] }, attachTo: document.body });
  await vi.waitFor(() => expect(page.findAll('.card')).toHaveLength(3), wait);
  return { site: page, router: again };
}
async function tell(site: VueWrapper, state: MapState): Promise<void> {
  site.getComponent(StationMap).vm.$emit('state', state);
  await flushPromises();
}
async function failedChange(site: VueWrapper): Promise<void> {
  mockApi.play('server-error');
  await site.get('[data-radius]').setValue('25');
  await vi.waitFor(() => expect(text(site)).toContain(old), wait);
}
function siteFails(): () => void {
  let down = true;
  mockApi.use(
    http.get('*/api/v1/site', () => {
      if (!down) return undefined;
      const error = { code: 'internal_error', message: 'x', fields: [], requestId: '1' };
      return HttpResponse.json({ error }, { status: 500 });
    }),
  );
  return () => (down = false);
}

describe('AC-18: the list is at the same place after Back', () => {
  test('when the message about old results comes later', slow, async () => {
    const opened = await open();
    const { site } = opened;
    await failedChange(site);
    scroll(1000);
    const before = cards(site);
    await leave(opened);
    mockApi.play('never-answers');
    await back(opened);
    expect(text(site)).not.toContain(old);
    // Or the browser would scroll as well, when a message comes in the meantime.
    const anchor = () =>
      site.get<HTMLElement>('.results').element.style.getPropertyValue('overflow-anchor');
    expect(anchor()).toBe('none');
    // As the router does. It must be right at once, and when the list has gone to its real place.
    scrollTo(0, 1000);
    expect(cards(site)).toBe(before);
    dispatchEvent(new Event('scroll'));
    expect(site.get('div.list').attributes('style') ?? '').toBe('');
    expect(cards(site)).toBe(before);
    expect(scrollY).toBe(1000 - messageHeight);
    expect(anchor()).toBe('');
  });

  test('when the map settings are there again (q1)', slow, async () => {
    const siteWorks = siteFails();
    const opened = await open();
    const { site } = opened;
    await vi.waitFor(() => expect(text(site)).toContain(noMap), wait);
    scroll(1000);
    const before = cards(site);
    await leave(opened);
    siteWorks();
    await back(opened);
    await vi.waitFor(() => expect(text(site)).not.toContain(noMap), wait);
    scrollTo(0, 1000);
    expect(cards(site)).toBe(before);
    dispatchEvent(new Event('scroll'));
    expect(cards(site)).toBe(before);
  });

  test('when there is a message that was not there before', slow, async () => {
    const opened = await open();
    const { site } = opened;
    scroll(1000);
    const before = cards(site);
    await leave(opened);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await back(opened);
    expect(text(site)).toContain('You appear to be offline');
    scrollTo(0, 1000);
    expect(cards(site)).toBe(before);
    dispatchEvent(new Event('scroll'));
    expect(cards(site)).toBe(before);
    expect(scrollY).toBe(1000 + messageHeight);
  });

  test.each([
    ['no position is set', 1000, 'padding-top'],
    ['the page was at its top', 0, ''],
  ])('and leaves no gap when %s', slow, async (_, top, first) => {
    const opened = await open();
    const { site } = opened;
    await failedChange(site);
    scroll(1000);
    scroll(top);
    await leave(opened);
    mockApi.play('never-answers');
    await back(opened);
    const style = () => site.get('div.list').attributes('style') ?? '';
    if (first) expect(style()).toContain(first);
    else expect(style()).toBe('');
    await vi.waitFor(() => expect(style()).toBe(''), wait);
  });
});

describe('AC-18: browsers limit how often a page may write to the history', () => {
  test('so scrolling writes the start of the list once, also in Firefox', slow, async () => {
    fraction = () => ((scrollY * 7) % 5) * 0.0001 - 0.0002;
    const opened = await open();
    const { site, router } = opened;
    const { history } = router.options;
    const replace = vi.spyOn(history, 'replace');
    const kept = () => (history.state.results as { listStart?: number }).listStart;
    const read = (from: number): void => {
      for (let step = 0; step < 100; step++) scroll(from + step * 7);
    };
    read(300);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(kept()).toBeCloseTo(200, 2);
    // A real change is still kept, once.
    await tell(site, 'failed');
    replace.mockClear();
    read(300);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(kept()).toBeCloseTo(200 + messageHeight, 2);
    const before = cards(site);
    const place = scrollY;
    await leave(opened);
    await back(opened);
    scrollTo(0, place);
    dispatchEvent(new Event('scroll'));
    expect(cards(site)).toBeCloseTo(before, 2);
  });
});

test(
  'A list that comes after "No station matches" on return has no gap above it',
  slow,
  async () => {
    const opened = await open();
    const { site } = opened;
    await failedChange(site);
    scroll(1000);
    await leave(opened);
    // The kept results are gone, and now nothing matches.
    mockApi.play();
    forgetLastResult();
    filters.value = { ...firstFilters(), connectorTypes: ['TYPE_2'], minPowerKw: 100 };
    await back(opened);
    await vi.waitFor(() => expect(text(site)).toContain('No station matches'), wait);
    filters.value = firstFilters();
    await vi.waitFor(() => expect(site.findAll('.card').length).toBeGreaterThan(0), wait);
    expect(site.get('div.list').attributes('style') ?? '').toBe('');
  },
);

test('A browser that does not keep the list in place gets help while the driver reads it', async () => {
  const { site } = await open();
  const layout = (): void => resized.forEach((one) => one());
  layout();
  await tell(site, 'failed');
  layout();
  // At the top the driver has to see the message.
  expect(scrollY).toBe(0);
  scroll(1000);
  const before = cards(site);
  await tell(site, 'ready');
  layout();
  expect(cards(site)).toBe(before);
  await tell(site, 'failed');
  layout();
  expect(cards(site)).toBe(before);
  // Most browsers scroll the page by themselves. Then it must not be done twice.
  await tell(site, 'ready');
  scrollTo(0, scrollY - messageHeight);
  layout();
  expect(cards(site)).toBe(before);
});

describe('FC-6: on a phone "The map is unavailable" (r1)', () => {
  test('is gone after a reload, and the list is at the same place', slow, async () => {
    const opened = await open();
    await tell(opened.site, 'loading');
    await tell(opened.site, 'failed');
    expect(text(opened.site)).toContain(noMap);
    scroll(1000);
    const before = cards(opened.site);
    const { site } = await reload(opened);
    expect(text(site)).not.toContain(noMap);
    scrollTo(0, 1000);
    dispatchEvent(new Event('scroll'));
    expect(cards(site)).toBe(before);
  });

  test('goes when the driver leaves the map before it is drawn, until it fails', slow, async () => {
    const opened = await open();
    const { site } = opened;
    await tell(site, 'failed');
    await leave(opened);
    await back(opened);
    expect(text(site)).toContain(noMap);
    await tell(site, 'loading');
    expect(text(site)).toContain(noMap);
    await tell(site, 'waiting');
    expect(text(site)).not.toContain(noMap);
    await tell(site, 'failed');
    expect(text(site)).toContain(noMap);
  });
});

test(
  'A change while the browser is at another entry already is not written there',
  slow,
  async () => {
    const { site, router } = await open();
    const { history } = router.options;
    const replace = vi.spyOn(history, 'replace');
    await tell(site, 'failed');
    expect(replace).toHaveBeenCalledTimes(1);
    vi.spyOn(history, 'state', 'get').mockReturnValue({ position: 7 });
    await tell(site, 'ready');
    expect(replace).toHaveBeenCalledTimes(1);
  },
);
