import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openMap, type MapOptions } from './engine.ts';
import { positionOf } from './grouping.ts';
import { testMapFile } from './testing-tiles.ts';

// MapLibre needs WebGL, which a test does not have. What it is asked to do is checked here, and
// that it does it is checked in a browser.
const lib = vi.hoisted(() => ({
  maps: [] as FakeMap[],
  protocols: new Map<
    string,
    (request: { url: string }, stop: AbortController) => Promise<unknown>
  >(),
  broken: false,
}));
interface FakeMap {
  options: Record<string, unknown>;
  listeners: Record<string, (event?: unknown) => void>;
  removed: boolean;
}
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: '/worker.js' }));
vi.mock('maplibre-gl', async () => {
  const { positionOf: at } = await import('./grouping.ts');
  class MercatorCoordinate {
    static fromLngLat = ({ lng, lat }: { lng: number; lat: number }) => at({ lat, lon: lng });
    toLngLat = () => ({ lng: 72.5, lat: 23 });
  }
  class Map {
    listeners: FakeMap['listeners'] = {};
    removed = false;
    touchZoomRotate = { disableRotation: vi.fn() };
    keyboard = { disableRotation: vi.fn() };
    options: Record<string, unknown>;
    constructor(options: Record<string, unknown>) {
      this.options = options;
      if (lib.broken) throw new Error('No WebGL');
      lib.maps.push(this);
    }
    on(name: string, listener: () => void) {
      this.listeners[name] = listener;
    }
    once(name: string, listener: () => void) {
      this.listeners[name] = listener;
    }
    getCenter = () => ({ lng: 72.5, lat: 23 });
    getZoom = () => 11;
    getCanvasContainer = () => document.createElement('div');
    resize = vi.fn();
    remove = () => (this.removed = true);
  }
  return {
    Map,
    MercatorCoordinate,
    setWorkerUrl: vi.fn(),
    addProtocol: (name: string, load: never) => lib.protocols.set(name, load),
    removeProtocol: (name: string) => lib.protocols.delete(name),
  };
});

const file = testMapFile([71.8, 21.4, 73.8, 23.9]);
let failing = false;
const requests: string[] = [];
beforeEach(() => {
  lib.maps.length = 0;
  lib.protocols.clear();
  lib.broken = false;
  failing = false;
  requests.length = 0;
  vi.stubGlobal('fetch', (url: string, { headers, signal }: RequestInit) => {
    signal?.throwIfAborted();
    requests.push(url);
    if (failing) return Promise.resolve(new Response(null, { status: 503 }));
    const [from, to] = new Headers(headers).get('range')!.slice(6).split('-').map(Number);
    return Promise.resolve(new Response(file.slice(from, to! + 1), { status: 206 }));
  });
});
afterEach(() => vi.unstubAllGlobals());

function options(changes: Partial<MapOptions> = {}) {
  return {
    container: document.createElement('div'),
    settings: {
      tilesUrl: '/tiles/test.pmtiles',
      minZoom: 7,
      maxZoom: 15,
      bounds: [71.8, 21.4, 73.8, 23.9],
      credits: [],
    },
    start: { ...positionOf({ lat: 23, lon: 72.5 }), zoom: 11 },
    language: 'en',
    texts: { label: 'L', zoomWithCtrl: 'C', zoomWithCommand: 'M', moveWithTwoFingers: 'T' },
    signal: new AbortController().signal,
    onCamera: vi.fn(),
    onFirstView: vi.fn(),
    onPart: vi.fn(),
    ...changes,
  };
}
const askTile = async (): Promise<unknown> => {
  const [[name, load]] = [...lib.protocols] as [
    [string, (request: { url: string }, stop: AbortController) => Promise<unknown>],
  ];
  return load({ url: `${name}://tile/11/1436/886` }, new AbortController());
};

test('the map stays in the region, leaves scrolling to the page and shows no credit of its own', async () => {
  const given = options();
  await openMap(given);
  expect(lib.maps[0]!.options).toMatchObject({
    maxBounds: [71.8, 21.4, 73.8, 23.9],
    minZoom: 7,
    maxZoom: 18,
    cooperativeGestures: true,
    attributionControl: false,
    locale: { 'CooperativeGesturesHandler.MobileHelpText': 'T' },
  });
  expect(given.onCamera).toHaveBeenCalledWith(expect.objectContaining({ zoom: 11 }));
});

test('the last zoom is the one of the file, whatever the settings say', async () => {
  const settings = { ...options().settings, maxZoom: 14 };
  expect((await openMap(options({ settings }))).lastZoom).toBe(15);
});

test('tiles come from our own file', async () => {
  const given = options();
  await openMap(given);
  const { data } = (await askTile()) as { data: ArrayBuffer };
  expect(new TextDecoder().decode(data)).toContain('TEST-TOWN');
  expect(given.onPart).toHaveBeenLastCalledWith(true, expect.stringMatching(/11\/1436\/886$/));
  expect(new Set(requests)).toEqual(new Set([`${location.origin}/tiles/test.pmtiles`]));
  lib.maps[0]!.listeners.load!();
  expect(given.onFirstView).toHaveBeenCalledWith(true);
});

test('a request to another company is refused, whatever asks for it', async () => {
  const settings = { ...options().settings, tilesUrl: 'https://tiles.example/x.pmtiles' };
  await expect(openMap(options({ settings }))).rejects.toThrow('not on our server');
  expect(requests).toEqual([]);
  await openMap(options());
  const transform = lib.maps[0]!.options.transformRequest as (url: string) => { url: string };
  expect(() => transform('https://fonts.example/a.pbf')).toThrow('not on our server');
});

test('a part that failed is told, and is asked for again later', async () => {
  const given = options();
  await openMap(given);
  failing = true;
  await expect(askTile()).rejects.toThrow();
  expect(given.onPart).toHaveBeenLastCalledWith(false, expect.any(String));
  const [, part] = vi.mocked(given.onPart).mock.lastCall!;
  lib.maps[0]!.listeners.load!();
  expect(given.onFirstView).toHaveBeenCalledWith(false);
  failing = false;
  await expect(askTile()).resolves.toBeTruthy();
  // By the same address, so that the page knows which gap is closed.
  expect(given.onPart).toHaveBeenLastCalledWith(true, part);
});

test('a missing file or WebGL is an error, and nothing is left behind', async () => {
  failing = true;
  await expect(openMap(options())).rejects.toThrow('503');
  failing = false;
  lib.broken = true;
  await expect(openMap(options())).rejects.toThrow('No WebGL');
  expect(lib.protocols.size).toBe(0);
});

test('removing the map stops its requests', async () => {
  const stop = new AbortController();
  const engine = await openMap(options({ signal: stop.signal }));
  stop.abort();
  await expect(askTile()).rejects.toThrow();
  engine.remove();
  expect(lib.maps[0]!.removed).toBe(true);
  expect(lib.protocols.size).toBe(0);
});
