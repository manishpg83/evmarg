// TEST DATA for the tests of the map. NOT A REAL MAP, and not part of the site.
//
// Makes the smallest map file that MapLibre can draw: one made-up tile, used for every place and
// zoom. It holds land, a road, a town called TEST-TOWN, and what must never be drawn: a boundary, a
// state and a country. The form is version 3 of https://github.com/protomaps/PMTiles, and the tile
// is a Mapbox Vector Tile. The names of the parts are those of a Protomaps file.

type Bytes = number[];

function varint(value: number): Bytes {
  const bytes: Bytes = [];
  let rest = value;
  while (rest >= 128) {
    bytes.push((rest % 128) + 128);
    rest = Math.floor(rest / 128);
  }
  return [...bytes, rest];
}
/** A field with bytes in it, in the format of Protocol Buffers */
const field = (number: number, bytes: Bytes): Bytes => [
  ...varint(number * 8 + 2),
  ...varint(bytes.length),
  ...bytes,
];
const numberField = (number: number, value: number): Bytes => [
  ...varint(number * 8),
  ...varint(value),
];
const utf8 = (text: string): Bytes => [...new TextEncoder().encode(text)];

const types = { point: 1, line: 2, area: 3 };
interface Feature {
  type: keyof typeof types;
  /** In parts of the tile, which is 4096 wide */
  points: [number, number][];
  tags: Record<string, string | number>;
}

function geometry({ type, points }: Feature): Bytes {
  const zigzag = (value: number): number => (value < 0 ? -2 * value - 1 : 2 * value);
  let [x, y] = [0, 0];
  const steps = points.map(([toX, toY]) => {
    const step = [...varint(zigzag(toX - x)), ...varint(zigzag(toY - y))];
    [x, y] = [toX, toY];
    return step;
  });
  // Commands: 1 is "move to", 2 is "line to" and 7 is "close"
  const bytes = [...varint(1 + 8), ...steps[0]!];
  if (steps.length > 1) bytes.push(...varint(2 + 8 * (steps.length - 1)), ...steps.slice(1).flat());
  if (type === 'area') bytes.push(...varint(7 + 8));
  return bytes;
}

function layer(name: string, features: Feature[]): Bytes {
  const keys: string[] = [];
  const values: Bytes[] = [];
  const written = features.map((feature) => {
    const tags = Object.entries(feature.tags).flatMap(([key, value]) => {
      keys.push(key);
      values.push(typeof value === 'number' ? numberField(4, value) : field(1, utf8(value)));
      return [...varint(keys.length - 1), ...varint(values.length - 1)];
    });
    return field(2, [
      ...field(2, tags),
      ...numberField(3, types[feature.type]),
      ...field(4, geometry(feature)),
    ]);
  });
  return field(3, [
    ...numberField(15, 2),
    ...field(1, utf8(name)),
    ...written.flat(),
    ...keys.flatMap((key) => field(3, utf8(key))),
    ...values.flatMap((value) => field(4, value)),
    ...numberField(5, 4096),
  ]);
}

const whole: [number, number][] = [
  [0, 0],
  [4096, 0],
  [4096, 4096],
  [0, 4096],
];
const testTile: Bytes = [
  ...layer('earth', [{ type: 'area', points: whole, tags: { kind: 'earth' } }]),
  ...layer('roads', [
    {
      type: 'line',
      points: [
        [0, 3000],
        [4096, 3000],
      ],
      tags: {
        kind: 'highway',
        kind_detail: 'trunk',
        name: 'TEST-ROAD',
        shield_text: 'T1',
        min_zoom: 3,
      },
    },
  ]),
  ...layer('boundaries', [
    {
      type: 'line',
      points: [
        [0, 0],
        [4096, 4096],
      ],
      tags: { kind: 'country', kind_detail: 2 },
    },
  ]),
  ...layer('places', [
    {
      type: 'point',
      points: [[1024, 1024]],
      tags: { kind: 'locality', name: 'TEST-TOWN', min_zoom: 7, population_rank: 9 },
    },
    { type: 'point', points: [[3072, 1024]], tags: { kind: 'region', name: 'TEST-STATE' } },
    { type: 'point', points: [[1024, 2048]], tags: { kind: 'country', name: 'TEST-COUNTRY' } },
  ]),
];

/** The whole file. "bounds" is west, south, east, north. */
export function testMapFile(
  bounds: [number, number, number, number],
  minZoom = 7,
  maxZoom = 15,
): Uint8Array<ArrayBuffer> {
  /** The number of the first tile of a zoom. Tiles are counted from zoom 0. */
  const firstTile = (zoom: number): number => (4 ** zoom - 1) / 3;
  const directory = [
    ...varint(1),
    ...varint(firstTile(minZoom)),
    // This many tiles after each other are the same.
    ...varint(firstTile(maxZoom + 1) - firstTile(minZoom)),
    ...varint(testTile.length),
    ...varint(1),
  ];
  const headerLength = 127;
  const metadata = utf8('{}');
  const metadataAt = headerLength + directory.length;
  const tilesAt = metadataAt + metadata.length;
  const file = new Uint8Array(tilesAt + testTile.length);
  file.set(directory, headerLength);
  file.set(metadata, metadataAt);
  file.set(testTile, tilesAt);

  const view = new DataView(file.buffer);
  file.set([...utf8('PMTiles'), 3]);
  const numbers = [
    [headerLength, directory.length],
    [metadataAt, metadata.length],
    [tilesAt, 0],
    [tilesAt, testTile.length],
    [firstTile(maxZoom + 1) - firstTile(minZoom), 1],
  ].flat();
  numbers.forEach((value, index) => view.setBigUint64(8 + 8 * index, BigInt(value), true));
  view.setBigUint64(88, 1n, true);
  // In order, not compressed (twice), and with vector tiles
  file.set([1, 1, 1, 1, minZoom, maxZoom], 96);
  bounds.forEach((degrees, index) => view.setInt32(102 + 4 * index, degrees * 1e7, true));
  file.set([minZoom], 118);
  return file;
}
