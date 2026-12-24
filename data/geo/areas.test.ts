import { readFileSync } from 'node:fs';
import { expect, describe, test } from 'vitest';
import { kilometres } from '../places/rows.ts';

type Position = [lon: number, lat: number];
type Shape =
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };
interface Feature {
  type: string;
  properties: Record<string, unknown> & {
    slug: string;
    road_line?: { type: 'MultiLineString'; coordinates: Position[][] };
  };
  geometry: Shape;
}

const file = JSON.parse(readFileSync(new URL('areas.geojson', import.meta.url), 'utf8')) as {
  type: string;
  features: Feature[];
};

const at = ([lon, lat]: Position) => ({ lat, lon });
const polygons = (shape: Shape) =>
  shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates;
const sides = (line: Position[]) =>
  line.slice(1).map((to, i): [Position, Position] => [line[i]!, to]);

/** Twice the area. Above 0 when the ring runs anticlockwise. */
const turn = (ring: Position[]) =>
  sides(ring).reduce((sum, [a, b]) => sum + a[0] * b[1] - b[0] * a[1], 0);

const isLeft = (a: Position, b: Position, p: Position) =>
  Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
const cross = ([a, b]: [Position, Position], [c, d]: [Position, Position]) =>
  isLeft(a, b, c) * isLeft(a, b, d) < 0 && isLeft(c, d, a) * isLeft(c, d, b) < 0;

const inRing = (ring: Position[], [x, y]: Position) =>
  sides(ring).filter(
    ([a, b]) => a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0],
  ).length %
    2 ===
  1;
const inside = (shape: Shape, point: Position) =>
  polygons(shape).some(
    ([outer = [], ...holes]) => inRing(outer, point) && !holes.some((hole) => inRing(hole, point)),
  );

/** Goes from west to east and compares only sides that overlap, so a long coastline stays quick. */
function crossesItself(all: [Position, Position][]) {
  const west = ([a, b]: [Position, Position]) => Math.min(a[0], b[0]);
  const sorted = all.toSorted((one, two) => west(one) - west(two));
  return sorted.some((side, i) => {
    const east = Math.max(side[0][0], side[1][0]);
    for (let next = i + 1; next < sorted.length && west(sorted[next]!) <= east; next++) {
      if (cross(side, sorted[next]!)) return true;
    }
    return false;
  });
}

/** What is wrong with a boundary. Nothing, for a valid one. */
function problems(shape: Shape): string[] {
  return polygons(shape).flatMap((rings) =>
    rings.flatMap((ring, index) => {
      const found: string[] = [];
      const all = sides(ring);
      if (ring.length < 4) found.push('too few points');
      if (String(ring[0]) !== String(ring.at(-1))) found.push('not closed');
      if (all.some(([a, b]) => String(a) === String(b))) found.push('repeated point');
      if (crossesItself(all)) found.push('crosses itself');
      if (turn(ring) > 0 !== (index === 0)) found.push('wrong direction');
      if (index > 0 && !ring.every((point) => inRing(rings[0]!, point))) found.push('hole outside');
      return found;
    }),
  );
}

/** Kilometres from a point to the nearest part of a line. */
function fromLine(point: Position, lines: Position[][]) {
  const shrink = Math.cos((point[1] * Math.PI) / 180);
  const distances = lines.flatMap(sides).map(([a, b]) => {
    const [dx, dy] = [(b[0] - a[0]) * shrink, b[1] - a[1]];
    const along =
      ((point[0] - a[0]) * shrink * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    const near: Position = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    return kilometres(at(point), at(near));
  });
  return Math.min(...distances);
}

test('the file is a list of areas with different slugs', () => {
  expect(file.type).toBe('FeatureCollection');
  const slugs = file.features.map(({ properties }) => properties.slug);
  expect(slugs).toContain('ahmedabad-karjan-highway');
  expect(new Set(slugs).size).toBe(slugs.length);
});

const slug = expect.stringMatching(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const text = expect.stringMatching(/^\S/);

/** Fails when a feature is not as README.md says. */
function expectGood({ type, properties, geometry }: Feature, states: string[]) {
  expect(type).toBe('Feature');
  expect(problems(geometry)).toEqual([]);
  const isState = properties['kind'] === 'state';
  if (isState) {
    // Nothing else, so an area without its fields cannot pass as a state.
    expect(properties).toEqual({ kind: 'state', slug, name: text });
  } else {
    expect(properties).toMatchObject({
      kind: 'area',
      state: expect.toBeOneOf(states),
      slug,
      type: expect.stringMatching(/^(city|highway)$/),
      name: text,
      ref_name: text,
      ref_lat: expect.any(Number),
      ref_lon: expect.any(Number),
    });
    expect(properties.slug).not.toMatch(/^(rest|outside|all)$/);
    // A maintainer changes it by command, with a reason (AC-107).
    expect(properties).not.toHaveProperty('status');
    expect('road_line' in properties).toBe(properties['type'] === 'highway');
  }
  // A state reaches beyond the region of the map. An area does not.
  const [west, south, east, north] = isState ? [68, 6, 98, 38] : [71.8, 21.4, 73.8, 23.9];
  for (const [lon, lat] of polygons(geometry).flat(2)) {
    expect(lon > west! && lon < east! && lat > south! && lat < north!, `${lon}, ${lat}`).toBe(true);
  }
}

/** The states of a file. Until its boundary arrives, Gujarat is known without one. */
const statesOf = (features: Feature[]) => [
  'gujarat',
  ...features
    .filter(({ properties }) => properties['kind'] === 'state')
    .map((f) => f.properties.slug),
];

test.each(file.features)('$properties.slug is as README.md says', (feature) => {
  expectGood(feature, statesOf(file.features));
});

// The boundary of Gujarat comes later. These shapes are made up, and must never be saved as data.
describe('a state added as README.md says', () => {
  /** A ring with a jagged edge like a coastline, and an island. */
  const ring = (lon: number, lat: number, size: number, points: number): Position[] => {
    const line = Array.from({ length: points }, (_, i): Position => {
      const angle = (2 * Math.PI * i) / points;
      const far = size * (1 + 0.1 * Math.sin(angle * 40) + (i % 2) * 0.0001);
      return [lon + far * Math.cos(angle), lat + far * Math.sin(angle)];
    });
    return [...line, line[0]!];
  };
  const state = (geometry: Shape, more = {}): Feature => ({
    type: 'Feature',
    properties: { kind: 'state', slug: 'gujarat', name: 'Gujarat', ...more },
    geometry,
  });
  const made = state({
    type: 'MultiPolygon',
    coordinates: [[ring(72, 22.5, 2.5, 50_000)], [ring(69, 19.5, 0.1, 100)]],
  });

  test('passes with the areas of the file, also with 50,000 points', () => {
    const features = [made, ...file.features];
    for (const feature of features) expectGood(feature, statesOf(features));
  });

  test.each<[string, Feature]>([
    ['with a status', state(made.geometry, { status: 'verified' })],
    ['without a name', state(made.geometry, { name: '' })],
    ['far outside India', state({ type: 'Polygon', coordinates: [ring(0, 0, 1, 100)] })],
    [
      'with latitude first',
      state({
        type: 'Polygon',
        coordinates: [
          ring(72, 22.5, 2.5, 100)
            .map(([a, b]): Position => [b, a])
            .reverse(),
        ],
      }),
    ],
  ])('fails %s', (_, feature) => {
    expect(() => expectGood(feature, ['gujarat'])).toThrow();
  });

  test('does not loosen the rules for an area', () => {
    const highway = file.features.find(({ properties }) => properties['kind'] === 'area');
    const area = (more: object, geometry = highway!.geometry): Feature => ({
      ...highway!,
      properties: { ...highway!.properties, ...more },
      geometry,
    });
    expect(() => expectGood(area({}), ['gujarat'])).not.toThrow();
    for (const bad of [
      area({ slug: 'rest' }),
      area({ state: 'unknown' }),
      area({ status: 'verified' }),
      area({ ref_lat: undefined }),
      area({ kind: 'state' }),
      area({}, made.geometry),
    ]) {
      expect(() => expectGood(bad, ['gujarat'])).toThrow();
    }
  });
});

describe('the highway', () => {
  const { properties, geometry } = file.features.find(
    ({ properties }) => properties.slug === 'ahmedabad-karjan-highway',
  )!;
  const lines = properties.road_line!.coordinates;

  test('is within 2 km of its road line (BR-19), and not much less', () => {
    const edge = polygons(geometry)
      .flat()
      .flatMap(sides)
      .flatMap(([a, b]): Position[] => [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]);
    const distances = edge.map((point) => fromLine(point, lines));
    expect(Math.max(...distances)).toBeLessThanOrEqual(2);
    // The edge is nearer only where the ring road cuts the area.
    expect(distances.filter((km) => km < 1.98).length).toBeLessThan(60);
  });

  test('holds its whole road line', () => {
    const middles = lines
      .flatMap(sides)
      .map(([a, b]): Position => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    expect(middles.filter((point) => !inside(geometry, point))).toEqual([]);
  });

  test('has no jump in its road line', () => {
    const lengths = lines.map((line) =>
      sides(line).reduce((sum, [a, b]) => sum + kilometres(at(a), at(b)), 0),
    );
    expect(lengths.map(Math.round)).toEqual([143, 89]);
  });

  test('starts at its reference point', () => {
    expect(lines[0]![0]).toEqual([properties['ref_lon'], properties['ref_lat']]);
  });

  test.each<[string, boolean, Position]>([
    ['Karjan town', true, [73.12174, 22.05229]],
    ['Vadodara bypass', true, [73.2539, 22.3007]],
    ['Vadodara city centre', false, [73.19426, 22.29731]],
    ['Ahmedabad city centre', false, [72.58006, 23.02154]],
    ['Gandhinagar', false, [72.64923, 23.22329]],
    ['Surat', false, [72.83171, 21.20949]],
  ])('%s inside: %s', (_, expected, point) => {
    expect(inside(geometry, point)).toBe(expected);
  });
});

describe('the boundary check finds', () => {
  const box: Position[] = [
    [72, 22],
    [73, 22],
    [73, 23],
    [72, 23],
    [72, 22],
  ];
  const [a, b, c, d] = box as [Position, Position, Position, Position];
  const far = box.map(([lon, lat]): Position => [lon + 5, lat]).reverse();
  test.each<[string, Position[][]]>([
    ['not closed', [[a, b, c, d]]],
    ['crosses itself', [[a, c, d, b, a]]],
    ['repeated point', [[a, a, b, c, d, a]]],
    ['wrong direction', [[...box].reverse()]],
    ['hole outside', [box, far]],
  ])('%s', (problem, coordinates) => {
    expect(problems({ type: 'Polygon', coordinates: [box] })).toEqual([]);
    expect(problems({ type: 'Polygon', coordinates })).toContain(problem);
  });
});
