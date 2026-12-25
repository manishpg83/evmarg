// QA, T5 rounds 1 and 2. Written from the criteria and architecture.md section 3, not from the other tests.
import { layers, namedFlavor } from '@protomaps/basemaps';
import { featureFilter, type FilterSpecification } from '@maplibre/maplibre-gl-style-spec';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, type MapSettings, type StationSummary } from '../app/api/client.ts';
import { openPart, setUpPageTests } from '../app/testing.ts';
import type { MapOptions } from './engine.ts';
import { groupMarkers, onScreen, positionOf, type Position } from './grouping.ts';
import StationMap from './StationMap.vue';
import { mapStyle } from './style.ts';

// D1 and D4 were found in round 1. What needs a real browser is in .agency/reports/T5-r2-qa.md.

/** A map without a picture. It goes where it is told, and remembers where it was opened. */
const opened = vi.hoisted(() => [] as MapOptions[]);
vi.mock('./engine.ts', () => ({
  openMap: (options: MapOptions) => {
    opened.push(options);
    let view = options.start;
    const moveTo = (next: typeof view): void => {
      view = next;
      const { clientWidth: width, clientHeight: height } = options.container;
      options.onCamera({ ...view, width, height });
    };
    moveTo(view);
    const layer = document.createElement('div');
    options.container.append(layer);
    return Promise.resolve({
      layer,
      moveTo,
      zoomBy: (levels: number) => moveTo({ ...view, zoom: view.zoom + levels }),
      panBy: () => undefined,
      resize: () => moveTo(view),
      remove: () => layer.remove(),
    });
  },
}));

interface Layer {
  id: string;
  type: string;
  'source-layer'?: string;
  filter?: FilterSpecification;
}
const file = { tiles: 'x://tile/{z}/{x}/{y}', minZoom: 7, maxZoom: 15 };
const styleLayers = (language: string) => mapStyle(file, language).layers as Layer[];
const zooms = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];

function shows(layer: Layer, properties: Record<string, unknown>): boolean {
  if (!layer.filter) return true;
  const { filter } = featureFilter(layer.filter, 'filter');
  return [1, 2, 3].some((type) =>
    zooms.some((zoom) => filter({ zoom }, { type, properties } as never)),
  );
}

describe('no boundaries, and no country, state or district by name', () => {
  // The parts of a Protomaps file, version 4, that can carry an administrative line or name.
  const parts = ['boundaries', 'places', 'earth', 'landuse', 'landcover', 'water', 'pois'];
  const kinds = ['country', 'region', 'state', 'province', 'county', 'district', 'macroregion'];

  test.each(['en', 'hi', 'gu'])('language %s', (language) => {
    const all = styleLayers(language);
    expect(all.length).toBeGreaterThan(20);
    for (const part of parts) {
      for (const kind of kinds) {
        const labels = all.filter(
          (layer) =>
            layer['source-layer'] === part &&
            layer.type === 'symbol' &&
            shows(layer, { kind, name: 'X', min_zoom: 1 }),
        );
        expect(
          labels.map(({ id }) => id),
          `${part}/${kind}`,
        ).toEqual([]);
      }
    }
    // Whatever the level: country 2, state 4, district 5 or 6.
    const lines = all.filter((layer) => layer['source-layer'] === 'boundaries');
    expect(lines).toEqual([]);
  });

  test('the package draws lines of boundaries from one part of the file only', () => {
    // If a new version takes them from another part, the list of allowed parts must be read again.
    const all = layers('region', namedFlavor('light'), { lang: 'en' }) as Layer[];
    const named = all.filter(({ id }) => /boundar|admin|border/.test(id));
    expect([...new Set(named.map((layer) => layer['source-layer']))]).toEqual(['boundaries']);
  });

  test('"landcover" holds only filled areas without names, so leaving it out hides no check', () => {
    const all = layers('region', namedFlavor('light'), { lang: 'en' }) as Layer[];
    const cover = all.filter((layer) => layer['source-layer'] === 'landcover');
    expect(cover.map(({ type }) => type)).toEqual(['fill']);
  });
});

describe('AC-11: groups', () => {
  const box = { width: 168, height: 64 };
  const at = (lat: number, lon: number): Position => positionOf({ lat, lon });
  const overlap = (a: Position, b: Position): boolean =>
    Math.abs(a.x - b.x) < box.width - 1e-6 && Math.abs(a.y - b.y) < box.height - 1e-6;

  test.each(zooms)('worst case, a tight grid of stations, at zoom %i', (zoom) => {
    const items = Array.from({ length: 900 }, (_, i) =>
      at(22.9 + Math.floor(i / 30) * 0.004, 72.4 + (i % 30) * 0.004),
    );
    for (const order of [items, [...items].reverse()]) {
      const groups = groupMarkers(order, zoom, box);
      expect(groups.reduce((sum, { members }) => sum + members.length, 0)).toBe(900);
      const camera = { ...at(23, 72.5), zoom, width: 1280, height: 740 };
      const spots = groups.map((group) => onScreen(group, camera));
      const hits = spots.flatMap((a, i) => spots.slice(i + 1).filter((b) => overlap(a, b)));
      expect(hits).toEqual([]);
    }
  });

  test('none, one and the same place', () => {
    expect(groupMarkers([], 10, box)).toEqual([]);
    expect(groupMarkers([at(23, 72)], 10, box)).toHaveLength(1);
    expect(groupMarkers(Array(40).fill(at(23, 72)), 18, box).map((g) => g.members.length)).toEqual([
      40,
    ]);
  });
});

describe('the map with stations', () => {
  setUpPageTests();
  let marker = { width: 156, height: 40 };
  beforeEach(() => {
    opened.length = 0;
    marker = { width: 156, height: 40 };
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const size = (name: string, value: () => number) =>
      vi.spyOn(HTMLElement.prototype, name as 'clientWidth', 'get').mockImplementation(value);
    size('clientWidth', () => 360);
    size('clientHeight', () => 480);
    size('offsetWidth', () => marker.width);
    size('offsetHeight', () => marker.height);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function openMapWith(places: [lat: number, lon: number][]) {
    const settings: MapSettings = (await api.getSite()).map!;
    const { stations: found } = await api.search({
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
    const stations: StationSummary[] = places.map(([lat, lon], i) => ({
      ...found[0]!,
      id: `Q${i}`,
      name: `Station ${i}`,
      lat,
      lon,
    }));
    const { part } = await openPart(StationMap, { texts: ['map'], props: { settings, stations } });
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    opened[0]!.onFirstView(true);
    await flushPromises();
    return { part, stations, settings };
  }
  const markers = () => [...document.querySelectorAll<HTMLElement>('[data-marker]')];

  test('AC-10, AC-11, AC-51: at one place, the group lists each station, its network and link', async () => {
    const { part, stations } = await openMapWith(Array(12).fill([23, 72.5]));
    expect(markers().map((it) => it.textContent)).toEqual(['12 stations']);
    markers()[0]!.click();
    await flushPromises();
    const listed = part.findAll('.popup article');
    expect(listed.map((it) => it.get('h3').text())).toEqual(stations.map(({ name }) => name));
    expect(listed.map((it) => it.get('a').attributes('href'))).toEqual(
      stations.map(({ id }) => `/stations/${id}`),
    );
    for (const it of listed) expect(it.text()).toContain(`Network ${stations[0]!.network!.name}`);
  });

  test('a pressed group comes apart on a phone, and the focus stays on the map', async () => {
    await openMapWith([
      [23.03, 72.58],
      [23.03, 72.584],
      [23.4, 72.58],
    ]);
    markers()
      .find((it) => it.textContent === '2 stations')!
      .click();
    await flushPromises();
    expect(markers()).toHaveLength(2);
    expect(markers()).toContain(document.activeElement);
  });

  test('D1: the same with text at 200%, where a marker is 312 px wide', async () => {
    marker = { width: 312, height: 74 };
    await openMapWith([
      [23.03, 72.52],
      [23.03, 72.6],
    ]);
    expect(markers().map((it) => it.textContent)).toEqual(['2 stations']);
    markers()[0]!.click();
    await flushPromises();
    expect(markers().length).toBeGreaterThan(0);
    expect(markers()).toContain(document.activeElement);
  });

  test('FC-6: the map is switched off, and later on again', async () => {
    const { part, settings } = await openMapWith([[23, 72.5]]);
    await part.setProps({ settings: null });
    expect(part.text()).toContain('Map unavailable');
    expect(markers()).toEqual([]);
    await part.setProps({ settings });
    await vi.waitFor(() => expect(opened).toHaveLength(2));
    await flushPromises();
    expect(markers()).toHaveLength(1);
  });

  test('D4: the map is switched off together with a new result, without an error', async () => {
    const { part, stations } = await openMapWith([[23, 72.5]]);
    const onError = vi.fn();
    part.vm.$.appContext.config.errorHandler = onError;
    await part.setProps({ settings: null, stations: [{ ...stations[0]!, id: 'NEW' }] });
    await flushPromises();
    expect(onError).not.toHaveBeenCalled();
  });
});
