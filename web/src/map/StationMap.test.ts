import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, type MapSettings, type StationSummary } from '../app/api/client.ts';
import { openPart, setUpPageTests } from '../app/testing.ts';
import type { MapOptions } from './engine.ts';
import StationMap from './StationMap.vue';

// Without WebGL there is no real map in a test, so this one only remembers where it was moved to.
const fake = vi.hoisted(() => ({
  opened: [] as { options: MapOptions; removed: boolean }[],
  fails: false,
  view: { x: 0, y: 0, zoom: 0 },
  /** Moves the map to this view, which it reports at once, as a real one does */
  moveTo: (() => undefined) as (view: { x: number; y: number; zoom: number }) => void,
  /** The part of a real map that moves the markers, for tests that say where things are */
  panBy: (() => undefined) as (right: number, down: number) => void,
}));
vi.mock('./engine.ts', () => ({
  openMap: (options: MapOptions) => {
    if (fake.fails) return Promise.reject(new Error('No map file'));
    const map = { options, removed: false };
    fake.opened.push(map);
    let view = options.start;
    const tell = (): void => {
      fake.view = view;
      options.onCamera({ ...view, width: 800, height: 600 });
    };
    const moveTo = (next: typeof view): void => {
      view = next;
      tell();
    };
    fake.moveTo = moveTo;
    tell();
    const layer = document.createElement('div');
    options.container.append(layer);
    return Promise.resolve({
      layer,
      moveTo,
      zoomBy: (levels: number) => moveTo({ ...view, zoom: view.zoom + levels }),
      panBy: (right: number, down: number) => fake.panBy(right, down),
      lastZoom: 15,
      resize: tell,
      remove: () => {
        map.removed = true;
        layer.remove();
      },
    });
  },
}));

let onSize: () => void = () => undefined;
const disconnect = vi.fn();
let boxSize = { width: 800, height: 600 };
setUpPageTests();
beforeEach(() => {
  fake.opened.length = 0;
  fake.fails = false;
  fake.panBy = () => undefined;
  boxSize = { width: 800, height: 600 };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(listener: () => void) {
        onSize = listener;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => boxSize.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => boxSize.height);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function results(): Promise<{ settings: MapSettings; stations: StationSummary[] }> {
  const { map } = await api.getSite();
  const { stations } = await api.search({
    intent: 'new',
    origin: { kind: 'device', lat: 0, lon: 0 },
    radiusKm: 50,
    filters: {
      connectorTypes: [],
      networks: [],
      minPowerKw: null,
      hideOutOfService: true,
      includeLightVehicle: false,
    },
  });
  return { settings: map!, stations };
}
async function openStationMap(props: Record<string, unknown> = {}, locale = 'en') {
  const given = await results();
  const { part, router } = await openPart(StationMap, {
    texts: ['map'],
    locale,
    props: { ...given, ...props },
  });
  await vi.waitFor(() => expect(part.emitted('state')).toBeTruthy());
  await flushPromises();
  return { part, router, ...given };
}
const states = (part: VueWrapper): unknown[] => (part.emitted('state') ?? []).flat();
const markers = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('[data-marker]'),
];
/** Waits for the map, which is loaded by itself, and says that its first view is complete. */
async function firstView(complete = true): Promise<void> {
  await vi.waitFor(() => expect(fake.opened.length).toBeGreaterThan(0));
  fake.opened.at(-1)!.options.onFirstView(complete);
  await flushPromises();
}
/** The address of the part of the map in the middle of the view, or of one beside it */
function partInView(right = 0, zoom = Math.floor(fake.view.zoom)): string {
  const [column, row] = [fake.view.x, fake.view.y].map((at) => Math.floor(at * 2 ** zoom));
  return `evmarg-map-1://tile/${zoom}/${column! + right}/${row!}`;
}
/** The one beside it that is nearer, which a view of 800 x 600 shows as well */
function nextInView(): string {
  const across = fake.view.x * 2 ** Math.floor(fake.view.zoom);
  return partInView(across % 1 < 0.5 ? -1 : 1);
}
const far = (station: StationSummary, id: string, lat: number): StationSummary => ({
  ...station,
  id,
  name: `Test station ${id}`,
  lat,
});

test('AC-10, AC-51: a marker opens the name, the network in words and the link to the details', async () => {
  const { part, stations, router } = await openStationMap();
  await firstView();
  expect(states(part)).toEqual(['waiting', 'loading', 'ready']);
  // Close enough for the region of the mocks, which the view cannot leave.
  const alone = [far(stations[0]!, 'A1', -0.2), far(stations[0]!, 'A2', 0.2)];
  await part.setProps({ stations: alone });
  expect(markers()).toHaveLength(2);
  expect(markers()[0]!.textContent).toContain(stations[0]!.network!.name);
  markers()[0]!.click();
  await flushPromises();
  const popup = part.get('.popup');
  expect(popup.get('h3').text()).toBe('Test station A1');
  expect(popup.text()).toContain(`Network ${stations[0]!.network!.name}`);
  const link = popup.get('a');
  expect(link.attributes('href')).toBe(router.resolve('/stations/A1').href);
  expect(document.activeElement).toBe(popup.get('.close').element);
  expect(markers()[0]!.getAttribute('aria-expanded')).toBe('true');
  await popup.trigger('keydown', { key: 'Escape' });
  await flushPromises();
  expect(part.find('.popup').exists()).toBe(false);
  expect(document.activeElement).toBe(markers()[0]);
});

test('AC-52: without a network the pop-up says so', async () => {
  const { part, stations } = await openStationMap();
  await firstView();
  await part.setProps({ stations: [{ ...stations[0]!, network: null }] });
  markers()[0]!.click();
  await flushPromises();
  expect(part.get('.popup').text()).toContain('Network not known');
});

test('AC-11: a group shows its number and zooms in, or lists what no zoom can separate', async () => {
  const { part, stations } = await openStationMap();
  await firstView();
  const [first] = stations as [StationSummary];
  const group = [far(first, 'A1', 0), far(first, 'A2', 0.002), far(first, 'B', 1.5)];
  await part.setProps({ stations: group });
  expect(markers().map((marker) => marker.textContent)).toContain('2 stations');
  markers()
    .find((marker) => marker.textContent === '2 stations')!
    .click();
  await flushPromises();
  expect(part.find('.popup').exists()).toBe(false);
  expect(markers().map((marker) => marker.dataset.marker)).toEqual(['A1', 'A2']);
  expect(document.activeElement).toBe(markers()[0]);

  await part.setProps({ stations: [far(first, 'A1', 0), far(first, 'A2', 0)] });
  expect(markers().map((marker) => marker.textContent)).toEqual(['2 stations']);
  markers()[0]!.click();
  await flushPromises();
  expect(part.findAll('.popup h3').map((name) => name.text())).toEqual([
    'Test station A1',
    'Test station A2',
  ]);
});

test('AC-45: the credit is there and linked, while loading as well', async () => {
  const { part } = await openStationMap();
  const credits = () =>
    part.findAll('.credit a').map((link) => [link.text(), link.attributes('href')]);
  const expected = [
    ['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'],
    ['Protomaps', 'https://protomaps.com'],
  ];
  expect(credits()).toEqual(expected);
  await firstView();
  expect(credits()).toEqual(expected);
});

test('nothing is loaded while the page hides the map', async () => {
  boxSize = { width: 0, height: 0 };
  const { part } = await openStationMap();
  expect(states(part)).toEqual(['waiting']);
  expect(fake.opened).toHaveLength(0);
  boxSize = { width: 360, height: 480 };
  onSize();
  await firstView();
  expect(states(part)).toEqual(['waiting', 'loading', 'ready']);
  // Hidden again and shown again: it is the same map.
  boxSize = { width: 0, height: 0 };
  onSize();
  await flushPromises();
  boxSize = { width: 360, height: 480 };
  onSize();
  await flushPromises();
  expect(fake.opened).toHaveLength(1);
  expect(states(part).at(-1)).toBe('ready');
});

test('FC-6: a map that is switched off is said in words, and nothing is loaded', async () => {
  const { part } = await openStationMap({ settings: null });
  expect(states(part)).toEqual(['off']);
  expect(part.text()).toContain('Map unavailable');
  expect(part.text()).toContain('Use the list to compare stations and get directions.');
  expect(part.find('button').exists()).toBe(false);
  expect(fake.opened).toHaveLength(0);
});

test('settings that are not there yet are loading, and the map follows them', async () => {
  const { part, settings } = await openStationMap({ settings: undefined });
  expect(states(part).at(-1)).toBe('loading');
  expect(part.get('[role=status]').text()).toBe('Loading the map');
  expect(part.find('[data-loading]').exists()).toBe(false);
  await part.setProps({ settings });
  await firstView();
  expect(states(part).at(-1)).toBe('ready');
  await part.setProps({ settings: null });
  expect(states(part).at(-1)).toBe('off');
  expect(fake.opened[0]!.removed).toBe(true);
});

test('FC-6: a map file that is missing can be tried again', async () => {
  fake.fails = true;
  const { part } = await openStationMap();
  await vi.waitFor(() => expect(states(part).at(-1)).toBe('failed'));
  expect(part.text()).toContain('Map unavailable');
  fake.fails = false;
  await part.get('button').trigger('click');
  expect(document.activeElement).toBe(part.element);
  await firstView();
  expect(states(part).slice(-2)).toEqual(['loading', 'ready']);
});

test.each([
  [true, 'ready'],
  [false, 'failed'],
])('after 30 seconds, with a part of the map there: %s, it is %s', async (arrived, state) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { part } = await openStationMap();
  await vi.waitFor(() => expect(fake.opened).toHaveLength(1));
  if (arrived) fake.opened[0]!.options.onPart(true, 'a');
  vi.advanceTimersByTime(29_000);
  expect(states(part).at(-1)).toBe('loading');
  vi.advanceTimersByTime(1_000);
  await flushPromises();
  expect(states(part).at(-1)).toBe(state);
});

test('a part that fails later is told, and the markers stay', async () => {
  const { part } = await openStationMap();
  await firstView();
  const { onPart } = fake.opened[0]!.options;
  // Beside each other, and both in a view of 800 x 600.
  const [a, b, c] = [partInView(), nextInView(), 'evmarg-map-1://tile/0/0/0'];
  onPart(false, a);
  onPart(false, b);
  await flushPromises();
  expect(states(part).at(-1)).toBe('ready');
  expect(part.get('[role=status]').text()).toBe('Some of the map could not be loaded.');
  expect(markers().length).toBeGreaterThan(0);
  // Others that arrive do not close the gap.
  onPart(true, c);
  onPart(true, a);
  await flushPromises();
  expect(part.get('[role=status]').text()).toBe('Some of the map could not be loaded.');
  onPart(true, b);
  await flushPromises();
  expect(part.get('[role=status]').text()).toBe('');

  onPart(false, a);
  await flushPromises();
  await part.get('.top button').trigger('click');
  await vi.waitFor(() => expect(fake.opened).toHaveLength(2));
  await firstView();
  expect(part.get('[role=status]').text()).toBe('');
});

test('the notice about missing parts is there only while something in view is missing', async () => {
  const { part } = await openStationMap();
  await firstView();
  const { onPart, onCamera } = fake.opened[0]!.options;
  const notice = () => part.get('[role=status]').text();
  const tryAgain = () => part.find('.top button').exists();
  const start = fake.view;
  const size = { width: 800, height: 600 };
  onPart(false, partInView());
  await flushPromises();
  expect([notice(), tryAgain()]).toEqual(['Some of the map could not be loaded.', true]);
  // Two whole parts to the east.
  onCamera({ ...start, x: start.x + 4 / 2 ** Math.floor(start.zoom), ...size });
  await flushPromises();
  expect([notice(), tryAgain()]).toEqual(['', false]);
  // Closer in, the map asks for other parts, and those have arrived.
  onCamera({ ...start, zoom: start.zoom + 1, ...size });
  await flushPromises();
  expect([notice(), tryAgain()]).toEqual(['', false]);
  // Back at the gap, which nothing has closed.
  onCamera({ ...start, ...size });
  await flushPromises();
  expect([notice(), tryAgain()]).toEqual(['Some of the map could not be loaded.', true]);
});

test('closer than the map file, its own last zoom tells what is missing, and not the settings', async () => {
  const { settings } = await results();
  const { part } = await openStationMap({ settings: { ...settings, maxZoom: 14 } });
  await firstView();
  fake.moveTo({ ...fake.view, zoom: 16 });
  fake.opened[0]!.options.onPart(false, partInView(0, 15));
  await flushPromises();
  expect(part.get('[role=status]').text()).toBe('Some of the map could not be loaded.');
});

test('FC-6: a page in the background does not say "Map unavailable", and waits once it is seen', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const show = (seen: boolean): void => {
    hidden.mockReturnValue(!seen);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const { part } = await openStationMap();
  await vi.waitFor(() => expect(fake.opened).toHaveLength(1));
  vi.advanceTimersByTime(300_000);
  await flushPromises();
  expect(states(part).at(-1)).toBe('loading');
  // Seen for a while, hidden again, and then seen: the whole wait starts again.
  show(true);
  vi.advanceTimersByTime(29_000);
  show(false);
  vi.advanceTimersByTime(300_000);
  show(true);
  vi.advanceTimersByTime(29_000);
  await flushPromises();
  expect(states(part).at(-1)).toBe('loading');
  vi.advanceTimersByTime(1_000);
  await flushPromises();
  expect(states(part).at(-1)).toBe('failed');
  // Nothing is left to wait for.
  show(false);
  show(true);
  expect(vi.getTimerCount()).toBe(0);
});

test('a map that works is left alone when the page is hidden and seen again', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { part } = await openStationMap();
  await firstView();
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(60_000);
  await flushPromises();
  expect(states(part)).toEqual(['waiting', 'loading', 'ready']);
  part.unmount();
  document.dispatchEvent(new Event('visibilitychange'));
  expect(vi.getTimerCount()).toBe(0);
});

describe('WCAG 2.4.11: a marker that gets the focus is in sight', () => {
  // happy-dom has no layout, so this says where things are. Each is [left, top, width, height] in a
  // map of 360 x 480.
  type Place = [left: number, top: number, width: number, height: number];
  let places: Record<'marker' | 'notice' | 'popup', Place>;
  /** How far the map can still move, up and down */
  let room: { up: number; down: number };
  let creditHeight: number;
  const pans = vi.fn();
  beforeEach(() => {
    places = { marker: [40, 200, 156, 44], notice: [8, 64, 298, 90], popup: [8, 180, 344, 260] };
    room = { up: 1000, down: 1000 };
    creditHeight = 27;
    pans.mockClear();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const { classList } = this;
      if (this.dataset.marker) return new DOMRect(...places.marker);
      if (classList.contains('top')) return new DOMRect(...places.notice);
      if (classList.contains('popup')) return new DOMRect(...places.popup);
      return new DOMRect(0, 0, 360, 480);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('credit') ? creditHeight : 0;
    });
    fake.panBy = (right, down) => {
      pans(right, down);
      places.marker[0] -= right;
      places.marker[1] -= Math.min(Math.max(down, -room.up), room.down);
    };
    // Whether the focus came from the keyboard is not known here.
    const matches = HTMLElement.prototype.matches;
    vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
      this: HTMLElement,
      selector: string,
    ) {
      return selector === ':focus-visible' ? true : matches.call(this, selector);
    });
  });

  async function open() {
    const { part, stations } = await openStationMap();
    await firstView();
    await part.setProps({
      stations: [far(stations[0]!, 'A1', -0.2), far(stations[0]!, 'A2', 0.2)],
    });
    return part;
  }
  async function failPart(): Promise<void> {
    fake.opened[0]!.options.onPart(false, partInView());
    await flushPromises();
  }
  async function focus(index: number): Promise<void> {
    markers()[index]!.focus();
    await flushPromises();
  }
  /** happy-dom does not know which focus came from the keyboard. */
  function findFocused(): void {
    const find = HTMLElement.prototype.querySelector;
    vi.spyOn(HTMLElement.prototype, 'querySelector').mockImplementation(function (
      this: HTMLElement,
      selector: string,
    ) {
      return find.call(this, selector.replace(':focus-visible', ':focus'));
    });
  }
  const top = () => places.marker[1];
  /** As in a browser: a marker is where Vue has drawn it, and so only moves at the next redraw. */
  function moveWhenDrawn(): void {
    const [left, start, width, height] = places.marker;
    const drawnAt = (marker: HTMLElement) =>
      marker.style.transform.match(/-?[\d.]+(?=px)/g)!.map(Number) as [number, number];
    const [x, y] = drawnAt(markers()[0]!);
    const spy = vi.mocked(HTMLElement.prototype.getBoundingClientRect);
    const measure = spy.getMockImplementation()!;
    spy.mockImplementation(function (this: HTMLElement) {
      if (!this.dataset.marker) return measure.call(this);
      const [nowX, nowY] = drawnAt(this);
      places.marker = [left + nowX - x, start + nowY - y, width, height];
      return new DOMRect(...places.marker);
    });
  }

  test('the map moves it below the notice', async () => {
    const part = await open();
    await failPart();
    places.marker = [40, 80, 156, 44];
    await focus(0);
    expect(top()).toBe(64 + 90 + 8);
    expect(part.get('.top').classes()).not.toContain('aside');
  });

  test('without a notice, or beside it, the map stays', async () => {
    await open();
    places.marker = [40, 80, 156, 44];
    await focus(0);
    expect(pans).not.toHaveBeenCalled();
    markers()[0]!.blur();
    await failPart();
    places.marker = [310, 80, 30, 44];
    await focus(1);
    expect(pans).not.toHaveBeenCalled();
  });

  test('a notice that comes while a marker has the focus does not cover it either', async () => {
    await open();
    places.marker = [40, 80, 156, 44];
    await focus(0);
    findFocused();
    await failPart();
    expect(top()).toBe(64 + 90 + 8);
  });

  test('the notice makes way when the map cannot move, and comes back afterwards', async () => {
    const part = await open();
    await failPart();
    places.marker = [40, 80, 156, 44];
    room.up = 0;
    await focus(0);
    expect(part.get('.top').classes()).toContain('aside');
    expect(part.get('[role=status]').text()).toBe('Some of the map could not be loaded.');
    markers()[0]!.blur();
    await flushPromises();
    expect(part.get('.top').classes()).not.toContain('aside');
  });

  test('the pop-up of another station closes when the map cannot move the marker above it', async () => {
    const part = await open();
    markers()[0]!.click();
    await flushPromises();
    places.marker = [40, 300, 156, 44];
    room.down = 0;
    await focus(1);
    expect(part.find('.popup').exists()).toBe(false);
    expect(document.activeElement).toBe(markers()[1]);
  });

  test.each([
    ['at once', false],
    ['at the next redraw', true],
  ])(
    'without room above the pop-up, the map moves no further than needed (%s)',
    async (_, drawn) => {
      const part = await open();
      const [station] = (await results()).stations as [StationSummary];
      await part.setProps({ stations: [far(station, 'A1', -0.1), far(station, 'A2', -0.3)] });
      markers()[1]!.click();
      await flushPromises();
      findFocused();
      // The missing part ends at the equator, 39 pixels above the view. It comes into view when the
      // map moves down for the marker, and would leave it when the map moves up again.
      const world = 512 * 2 ** 10;
      fake.moveTo({ x: 0.5, y: 0.5 + (600 / 2 + 39) / world, zoom: 10 });
      fake.opened[0]!.options.onPart(false, 'evmarg-map-1://tile/10/512/511');
      await flushPromises();
      const notice = () => part.get('[role=status]').text();
      expect(notice()).toBe('');
      // 150 pixels high, with room for 96 between the buttons and the pop-up.
      places.marker = [40, 20, 156, 150];
      pans.mockClear();
      if (drawn) moveWhenDrawn();
      fake.panBy = (right, down) => {
        pans(right, down);
        // Without this, a map that never stops would take the test down with it.
        if (pans.mock.calls.length > 20) return;
        if (!drawn) {
          places.marker[0] -= right;
          places.marker[1] -= down;
        }
        const { x, y, zoom } = fake.view;
        fake.moveTo({ x: x + right / world, y: y + down / world, zoom });
      };
      await focus(0);
      expect(notice()).toBe('Some of the map could not be loaded.');
      // Below the buttons, and then below the notice once the pop-up has made way.
      expect(pans.mock.calls).toEqual([
        [0, -44],
        [0, -98],
      ]);
      markers()[0]!.getBoundingClientRect();
      expect(top()).toBeCloseTo(64 + 90 + 8);
      expect(part.find('.popup').exists()).toBe(false);
      expect(document.activeElement).toBe(markers()[0]);
      // The map still follows a new search.
      await part.setProps({ stations: [far(station, 'NEW', 0.1)] });
      expect(markers().map((marker) => marker.dataset.marker)).toEqual(['NEW']);
    },
  );

  test('the place is measured without the scrolling of the browser, which MapLibre undoes', async () => {
    const part = await open();
    const canvas = part.get('.canvas').element;
    // Below the view of 480, and scrolled into sight by the browser.
    places.marker = [40, 500 - 130, 156, 44];
    canvas.scrollTop = 130;
    vi.spyOn(canvas, 'scrollTo').mockImplementation(() => {
      places.marker[1] += canvas.scrollTop;
      canvas.scrollTop = 0;
    });
    await focus(0);
    expect(canvas.scrollTop).toBe(0);
    expect(top()).toBe(480 - 48 - 20 - 44);
    expect(pans).toHaveBeenCalledTimes(1);
  });

  test('a notice that goes does not move the map', async () => {
    await open();
    await failPart();
    places.marker = [40, 200, 156, 44];
    await focus(0);
    findFocused();
    places.marker = [40, 20, 156, 44];
    fake.opened[0]!.options.onPart(true, partInView());
    await flushPromises();
    expect(pans).not.toHaveBeenCalled();
  });

  test('the pop-up stays when the map can move', async () => {
    const part = await open();
    markers()[0]!.click();
    await flushPromises();
    places.marker = [40, 300, 156, 44];
    await focus(1);
    expect(top()).toBe(180 - 20 - 44);
    expect(part.find('.popup').exists()).toBe(true);
  });

  describe('closing the pop-up', () => {
    const scrolls = vi.fn();
    /** Where the map starts in the window. The other places are counted from there. */
    let mapTop: number;
    beforeEach(() => {
      mapTop = 0;
      scrolls.mockClear();
      vi.stubGlobal('innerHeight', 360);
      vi.stubGlobal('scrollBy', (right: number, down: number) => {
        scrolls(right, down);
        mapTop -= down;
      });
    });
    /** Opening it moves the map. Afterwards the marker is where "places" had it. */
    async function openPopup(drawn = false): Promise<void> {
      const place: Place = [...places.marker];
      await open();
      markers()[0]!.click();
      await flushPromises();
      places.marker = place;
      pans.mockClear();
      if (drawn) moveWhenDrawn();
      const spy = vi.mocked(HTMLElement.prototype.getBoundingClientRect);
      const measure = spy.getMockImplementation()!;
      spy.mockImplementation(function (this: HTMLElement) {
        const { x, y, width, height } = measure.call(this);
        return new DOMRect(x, y + mapTop, width, height);
      });
    }
    async function closeWith(how: 'Enter' | 'Escape'): Promise<void> {
      if (how === 'Enter') document.querySelector<HTMLElement>('.popup .close')!.click();
      else document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await flushPromises();
      expect(document.querySelector('.popup')).toBeNull();
      expect(document.activeElement).toBe(markers()[0]);
    }
    const inWindow = () => mapTop + top();

    test.each([
      ['above the window', -272, 8],
      ['partly above the window', -210, 8],
      ['below the window', 200, 360 - 8 - 44],
    ])('scrolls the page to its marker %s', async (_, start, end) => {
      await openPopup();
      mapTop = start;
      await closeWith('Enter');
      expect(inWindow()).toBe(end);
      expect(scrolls).toHaveBeenCalledTimes(1);
      expect(pans).not.toHaveBeenCalled();
    });

    test('also when the marker has kept the focus', async () => {
      await openPopup();
      await focus(0);
      places.marker = [40, 200, 156, 44];
      mapTop = -272;
      await closeWith('Escape');
      expect(inWindow()).toBe(8);
    });

    test.each([
      ['at the top edge', -200],
      ['at the bottom edge', 360 - 200 - 44],
      ['in the middle', -50],
    ])('does not scroll when its marker is in sight %s', async (_, start) => {
      await openPopup();
      mapTop = start;
      await closeWith('Enter');
      expect(scrolls).not.toHaveBeenCalled();
    });

    test('scrolls to where the marker is after the map has moved for it', async () => {
      // Under the buttons, which the map moves it away from.
      places.marker = [40, 10, 156, 44];
      await openPopup(true);
      fake.panBy = (right, down) => {
        pans(right, down);
        const world = 512 * 2 ** fake.view.zoom;
        const { x, y, zoom } = fake.view;
        fake.moveTo({ x: x + right / world, y: y + down / world, zoom });
      };
      mapTop = -100;
      await closeWith('Enter');
      expect(pans.mock.calls).toEqual([[0, 10 - 64]]);
      expect(scrolls).toHaveBeenCalledTimes(1);
      expect(inWindow()).toBeCloseTo(8);
    });

    test('does not scroll for what the edge of the map cuts off', async () => {
      await openPopup();
      room = { up: 0, down: 0 };
      places.marker = [40, -20, 156, 44];
      await closeWith('Enter');
      expect(scrolls).not.toHaveBeenCalled();
    });
  });

  test('AC-45: the map moves it above the credit, however high that is', async () => {
    await open();
    creditHeight = 130;
    places.marker = [40, 340, 156, 44];
    await focus(0);
    expect(top()).toBe(480 - 130 - 20 - 44);
  });
});

test('FC-6: a map that failed stays "failed" while the page hides it, and then tries again', async () => {
  fake.fails = true;
  const { part, settings } = await openStationMap();
  await vi.waitFor(() => expect(states(part).at(-1)).toBe('failed'));
  const hide = async (hidden: boolean): Promise<void> => {
    boxSize = hidden ? { width: 0, height: 0 } : { width: 360, height: 480 };
    onSize();
    await flushPromises();
  };
  await hide(true);
  expect(states(part)).toEqual(['waiting', 'loading', 'failed']);
  fake.fails = false;
  await hide(false);
  await firstView();
  expect(states(part).slice(-2)).toEqual(['loading', 'ready']);
  // Only a failure stays, and not one of other settings.
  await hide(true);
  expect(states(part).at(-1)).toBe('waiting');
  fake.fails = true;
  await part.setProps({ settings: { ...settings, tilesUrl: '/tiles/other.pmtiles' } });
  await hide(false);
  await vi.waitFor(() => expect(states(part).at(-1)).toBe('failed'));
  await hide(true);
  await part.setProps({ settings });
  expect(states(part).at(-1)).toBe('waiting');
});

test('an equal copy of the settings leaves the map as it is, and other settings open it again', async () => {
  const { part, settings } = await openStationMap();
  await firstView();
  await part.setProps({ settings: structuredClone(settings) });
  await flushPromises();
  expect(fake.opened).toHaveLength(1);
  expect(fake.opened[0]!.removed).toBe(false);
  expect(states(part)).toEqual(['waiting', 'loading', 'ready']);
  await part.setProps({ settings: { ...settings, tilesUrl: '/tiles/other.pmtiles' } });
  await vi.waitFor(() => expect(fake.opened).toHaveLength(2));
  expect(fake.opened[0]!.removed).toBe(true);
});

test('switched off together with a new result: no error, and the new result is there later', async () => {
  const { part, stations, settings } = await openStationMap();
  await firstView();
  const onError = vi.fn();
  part.vm.$.appContext.config.errorHandler = onError;
  await part.setProps({ settings: null, stations: [far(stations[0]!, 'NEW', 1)] });
  await flushPromises();
  expect(onError).not.toHaveBeenCalled();
  expect(states(part).at(-1)).toBe('off');
  await part.setProps({ settings });
  await vi.waitFor(() => expect(fake.opened).toHaveLength(2));
  await firstView();
  expect(markers().map((marker) => marker.dataset.marker)).toEqual(['NEW']);
});

test('AC-70: our own words may use two lines, and markers are as wide as the widest of them', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(182);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50);
  const { part, stations } = await openStationMap({}, 'hi-test');
  await firstView();
  const [first] = stations as [StationSummary];
  await part.setProps({
    stations: [
      { ...far(first, 'A1', -0.2), network: null, maxPowerKw: null },
      far(first, 'A2', 0.2),
    ],
  });
  expect(width).toHaveBeenCalled();
  expect(markers().map((marker) => marker.style.width)).toEqual(['183px', '183px']);
  const whole = markers().map((marker) => marker.querySelectorAll('.whole').length);
  // The name of a network is not one of our own words.
  expect(whole).toEqual([2, 1]);
  expect(part.findAll('.sample .whole').map((it) => it.text())).toEqual([
    'नेटवर्क की जानकारी नहीं है',
    'पावर की जानकारी नहीं है',
  ]);
});

test('taking the map away stops it', async () => {
  const added = vi.spyOn(document, 'addEventListener');
  const removed = vi.spyOn(document, 'removeEventListener');
  const { part } = await openStationMap();
  await firstView();
  part.unmount();
  const listeners = added.mock.calls.filter(([name]) => name === 'visibilitychange');
  expect(listeners.length).toBeGreaterThan(0);
  for (const [name, listener] of listeners) expect(removed).toHaveBeenCalledWith(name, listener);
  expect(fake.opened[0]!.removed).toBe(true);
  expect(fake.opened[0]!.options.signal.aborted).toBe(true);
  expect(disconnect).toHaveBeenCalled();
  expect(markers()).toEqual([]);
});

test('the point of the search has a name', async () => {
  const { part } = await openStationMap({ point: { lat: 0, lon: 0 } });
  await firstView();
  const point = () => document.querySelector('.point')?.getAttribute('aria-label');
  expect(point()).toBe('Your location');
  await part.setProps({ point: { lat: 0, lon: 0, label: 'City centre' } });
  expect(point()).toBe('City centre');
});

test('the map can be moved and zoomed without dragging', async () => {
  const { part } = await openStationMap();
  await firstView();
  const names = part
    .findAll('.map-controls button')
    .map((button) => button.attributes('aria-label'));
  expect(names).toEqual(['Move left', 'Move up', 'Move down', 'Move right', 'Zoom out', 'Zoom in']);
});
