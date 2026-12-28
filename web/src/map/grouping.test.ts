import { describe, expect, test } from 'vitest';
import {
  cameraFor,
  distanceInto,
  groupMarkers,
  isInView,
  onScreen,
  positionOf,
  zoomToSeparate,
  type Position,
} from './grouping.ts';

const box = { width: 148, height: 60 };
/** The same places in each run, spread over about 45 km. */
function places(count: number): Position[] {
  let seed = 11;
  const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, () =>
    positionOf({ lat: 22.85 + next() * 0.4, lon: 72.4 + next() * 0.4 }),
  );
}

test('a position is where web maps put it', () => {
  expect(positionOf({ lat: 0, lon: 0 })).toEqual({ x: 0.5, y: 0.5 });
  const north = positionOf({ lat: 85.0511287798, lon: -180 });
  expect(north.x).toBe(0);
  expect(north.y).toBeCloseTo(0, 9);
});

test.each([7, 9.3, 11.99, 14, 18])('AC-11: at zoom %s no markers overlap', (zoom) => {
  const items = places(1500);
  const groups = groupMarkers(items, zoom, box);
  const view = { x: 0.7, y: 0.4, zoom, width: 800, height: 600 };
  const spots = groups.map((group) => onScreen(group, view));
  for (const [index, a] of spots.entries()) {
    for (const b of spots.slice(index + 1)) {
      const apart = Math.abs(a.x - b.x) >= box.width || Math.abs(a.y - b.y) >= box.height;
      if (!apart) expect.fail(`${JSON.stringify(a)} overlaps ${JSON.stringify(b)}`);
    }
  }
  // AC-9: every station is in exactly one of them.
  const members = groups.flatMap((group) => group.members);
  expect(members).toHaveLength(items.length);
  expect(new Set(members).size).toBe(items.length);
});

test('stations far from each other stay alone, and the group stands at its first station', () => {
  const [a, b] = [positionOf({ lat: 23, lon: 72 }), positionOf({ lat: 23, lon: 73 })];
  expect(groupMarkers([a, b], 12, box)).toHaveLength(2);
  expect(groupMarkers([a, b], 7, { width: 400, height: 60 })).toEqual([{ ...a, members: [a, b] }]);
});

test('finds the zoom that separates a group, or that there is none', () => {
  const a = positionOf({ lat: 23, lon: 72.5 });
  const near = positionOf({ lat: 23, lon: 72.502 });
  const zoom = zoomToSeparate([a, near], 10, 18, box)!;
  expect(groupMarkers([a, near], zoom, box)).toHaveLength(2);
  expect(groupMarkers([a, near], zoom - 0.25, box)).toHaveLength(1);
  expect(zoomToSeparate([a, { ...a }], 10, 18, box)).toBeNull();
});

test('the view holds every station inside its edges', () => {
  const items = places(50);
  const size = { width: 360, height: 480 };
  const edges = { top: 120, bottom: 48, side: 80 };
  const camera = { ...cameraFor(items, size, edges, { maxZoom: 14 }), ...size };
  for (const item of items) {
    const { x, y } = onScreen(item, camera);
    expect(x).toBeGreaterThanOrEqual(edges.side - 0.01);
    expect(x).toBeLessThanOrEqual(size.width - edges.side + 0.01);
    expect(y).toBeGreaterThanOrEqual(edges.top - 0.01);
    expect(y).toBeLessThanOrEqual(size.height - edges.bottom + 0.01);
  }
  expect(cameraFor([items[0]!], size, edges, { maxZoom: 14 }).zoom).toBe(14);
});

describe('a view that cannot show everything', () => {
  const size = { width: 360, height: 480 };
  const edges = { top: 128, bottom: 48, side: 96 };
  const at = (lat: number, lon: number): Position => positionOf({ lat, lon });

  test('the shift for the buttons is right for a zoom closer than the one that fits', () => {
    // As with text at 200%: a marker leaves almost no room beside it.
    const wide = { top: 158, bottom: 48, side: 174 };
    const items = [at(23.03, 72.52), at(23.03, 72.6)];
    const camera = {
      ...cameraFor(items, size, wide, { maxZoom: 18, minZoom: 13, keepFirst: true }),
      ...size,
    };
    expect(camera.zoom).toBe(13);
    const [first, second] = items.map((item) => onScreen(item, camera)) as [Position, Position];
    // The first one is whole, on the side where the other one is.
    expect(first.x).toBeCloseTo(wide.side, 6);
    expect(second.x).toBeGreaterThan(first.x);
    for (const { y } of [first, second]) expect(y).toBeCloseTo((158 + 480 - 48) / 2, 6);
  });

  const region = { from: at(23.9, 71.8), to: at(21.4, 73.8) };
  const limits = { maxZoom: 14, minZoom: 7, region };
  const around = (lat: number, lon: number): Position[] =>
    [
      [0, 0],
      [0.445, 0],
      [-0.445, 0],
      [0, 0.48],
      [0, -0.48],
    ].map(([north, east]) => at(lat + north!, lon + east!));
  /** How far each item is outside the edges, in pixels */
  function outside(items: Position[], view: Position & { zoom: number }, box = size): number[] {
    return items.map((item) => {
      const { x, y } = onScreen(item, { ...view, ...box });
      return Math.max(
        edges.side - x,
        x - (box.width - edges.side),
        edges.top - y,
        y - (box.height - edges.bottom),
        0,
      );
    });
  }

  test.each([
    ['Ahmedabad', around(23.03, 72.58)],
    ['Karjan', around(22.05, 73.12)],
  ])(
    '50 km around %s on a phone: closer in, less is cut off at the end of the region',
    (_, items) => {
      const view = cameraFor(items, size, edges, limits);
      // The other choice, as far out as the settings allow: the whole region fills the box.
      const plain = {
        x: (region.from.x + region.to.x) / 2,
        y: (region.from.y + region.to.y) / 2,
        zoom: limits.minZoom,
      };
      const sum = (all: number[]): number => all.reduce((a, b) => a + b, 0);
      expect(view.zoom).toBeGreaterThan(plain.zoom);
      expect(sum(outside(items, view))).toBeLessThan(sum(outside(items, plain)) - 10);
      expect(outside(items, view)[0]).toBe(0);
    },
  );

  test('stations at both ends of the region: the first one is shown, and not an empty map', () => {
    const wide = { width: 1480, height: 850 };
    const ends = [at(23.7, 72.6), at(21.6, 72.9)];
    const view = cameraFor(ends, wide, edges, limits);
    expect(outside(ends, view, wide)[0]).toBeCloseTo(0, 6);
  });

  test.each([
    [360, 480],
    [740, 420],
    [1480, 850],
    [3000, 1300],
  ])('%i x %i: the view never asks for more than the region', (width, height) => {
    const { zoom, x, y } = cameraFor(around(23.03, 72.58), { width, height }, edges, limits);
    const view = { x, y, zoom, width, height };
    const [from, to] = [onScreen(region.from, view), onScreen(region.to, view)];
    expect(zoom).toBeGreaterThanOrEqual(7);
    expect(from.x).toBeLessThan(0.01);
    expect(from.y).toBeLessThan(0.01);
    expect(to.x).toBeGreaterThan(width - 0.01);
    expect(to.y).toBeGreaterThan(height - 0.01);
  });
});

test.each([
  ['before the room', 10, 50, -54],
  ['inside', 70, 110, 0],
  ['after it', 170, 210, 50],
  ['longer than the room, and before it', 10, 150, -54],
  ['longer than the room, and after it', 90, 230, 26],
])('distanceInto, %s: moved once, it stays', (_, start, end, distance) => {
  expect(distanceInto(start, end, 64, 160)).toBe(distance);
  expect(distanceInto(start - distance, end - distance, 64, 160)).toBe(0);
});

describe('isInView: which parts of the map a view needs', () => {
  // The middle of part 11/1436/886. At zoom 11 a part is 512 pixels wide.
  const middle = { x: 1436.5 / 2048, y: 886.5 / 2048 };
  const phone = { ...middle, zoom: 11, width: 360, height: 480 };
  const inView = (part: string, view = phone): boolean => isInView(`m://tile/${part}`, view, 15);

  test('only the parts that touch the view', () => {
    expect(inView('11/1436/886')).toBe(true);
    expect(inView('11/1437/886')).toBe(false);
    expect(inView('11/1436/885')).toBe(false);
    // 76 pixels from the middle of the part to the edge of the view and beyond.
    const east = { ...phone, x: middle.x + 77 / 512 / 2048 };
    expect(inView('11/1437/886', east)).toBe(true);
    expect(inView('11/1435/886', east)).toBe(false);
    const south = { ...phone, y: middle.y + 17 / 512 / 2048 };
    expect(inView('11/1436/887', south)).toBe(true);
  });

  test('only parts of the present zoom, and beyond the file those of its last one', () => {
    expect(inView('11/1436/886', { ...phone, zoom: 11.99 })).toBe(true);
    expect(inView('11/1436/886', { ...phone, zoom: 12 })).toBe(false);
    expect(inView('10/718/443')).toBe(false);
    const last = { ...phone, x: 22980.5 / 2 ** 15, y: 14180.5 / 2 ** 15 };
    expect(inView('15/22980/14180', { ...last, zoom: 18 })).toBe(true);
    expect(inView('15/22981/14180', { ...last, zoom: 18 })).toBe(false);
  });
});
