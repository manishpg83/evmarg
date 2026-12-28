// Where things are on the map, and which markers become one. No map library here, so that it can be
// tested by itself.
//
// Positions are parts of the whole world, from 0 to 1: x to the east and y to the south, in the
// projection of every web map (Mercator).
export interface Position {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
/** What the map shows: its middle, how far it is zoomed in, and its size on the screen. */
export interface Camera extends Position, Size {
  zoom: number;
}
/** Markers that are drawn as one. The marker stands at its first member. */
export interface Group<T extends Position> extends Position {
  members: T[];
}

/**
 * How many zoom levels the map goes beyond the last one in the map file. That adds no detail, but
 * separates stations that are close to each other.
 */
export const closerThanFile = 3;

/** Groups change at every quarter of a zoom level. */
const zoomStep = 0.25;
/** The width of the whole world, in pixels. */
const worldSize = (zoom: number): number => 512 * 2 ** zoom;

export function positionOf({ lat, lon }: { lat: number; lon: number }): Position {
  const sine = Math.sin((lat * Math.PI) / 180);
  return { x: lon / 360 + 0.5, y: 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI) };
}

/** In pixels from the top left corner of the map. */
export function onScreen({ x, y }: Position, camera: Camera): Position {
  const size = worldSize(camera.zoom);
  return {
    x: (x - camera.x) * size + camera.width / 2,
    y: (y - camera.y) * size + camera.height / 2,
  };
}

/**
 * Whether a part of the map is one that this view needs. "part" is its address, which ends in
 * /zoom/column/row. "maxZoom" is the last zoom in the map file. Parts of another zoom do not count:
 * the map asks for those of the present one.
 */
export function isInView(part: string, camera: Camera, maxZoom: number): boolean {
  const [zoom, column, row] = part.split('/').slice(-3).map(Number) as [number, number, number];
  if (zoom !== Math.min(Math.floor(camera.zoom), maxZoom)) return false;
  const from = onScreen({ x: column / 2 ** zoom, y: row / 2 ** zoom }, camera);
  const to = onScreen({ x: (column + 1) / 2 ** zoom, y: (row + 1) / 2 ** zoom }, camera);
  return from.x < camera.width && to.x > 0 && from.y < camera.height && to.y > 0;
}

/**
 * How far something from "start" to "end" must move back to lie between "low" and "high". Without
 * room for all of it, its start goes to "low". So once it has moved, the answer is always 0.
 */
export function distanceInto(start: number, end: number, low: number, high: number): number {
  if (start < low || end - start > high - low) return start - low;
  return Math.max(end - high, 0);
}

/**
 * Joins markers that would overlap (AC-11). "box" is the room one marker needs. A group stands at its
 * first member and not in the middle, because in the middle it could overlap the next one. Moving
 * the map changes nothing, only zooming does.
 */
export function groupMarkers<T extends Position>(items: T[], zoom: number, box: Size): Group<T>[] {
  const scale = worldSize(Math.floor(zoom / zoomStep) * zoomStep);
  const groups: Group<T>[] = [];
  // Only groups in the same or the next cell can overlap.
  const cells = new Map<string, Group<T>[]>();
  for (const item of items) {
    const column = Math.floor((item.x * scale) / box.width);
    const row = Math.floor((item.y * scale) / box.height);
    let nearest: Group<T> | undefined;
    let shortest = Infinity;
    for (const c of [column - 1, column, column + 1]) {
      for (const r of [row - 1, row, row + 1]) {
        for (const group of cells.get(`${c}/${r}`) ?? []) {
          const across = Math.abs(group.x - item.x) * scale;
          const down = Math.abs(group.y - item.y) * scale;
          const distance = Math.hypot(across, down);
          if (across < box.width && down < box.height && distance < shortest) {
            nearest = group;
            shortest = distance;
          }
        }
      }
    }
    if (nearest) {
      nearest.members.push(item);
      continue;
    }
    const group = { x: item.x, y: item.y, members: [item] };
    groups.push(group);
    const cell = `${column}/${row}`;
    cells.set(cell, [...(cells.get(cell) ?? []), group]);
  }
  return groups;
}

/** The first zoom at which the markers are no longer all one, or null when there is none. */
export function zoomToSeparate(
  items: Position[],
  from: number,
  maxZoom: number,
  box: Size,
): number | null {
  for (let zoom = Math.ceil(from / zoomStep) * zoomStep; zoom <= maxZoom; zoom += zoomStep) {
    if (groupMarkers(items, zoom, box).length > 1) return zoom;
  }
  return null;
}

/** The part of the world that the map may show, from its north-west to its south-east corner. */
export interface Region {
  from: Position;
  to: Position;
}
export interface Limits {
  maxZoom: number;
  /** Goes before showing everything */
  minZoom?: number;
  /** Not used for items outside it, which cannot be shown. The map library then stays inside it. */
  region?: Region;
  /**
   * Keeps the first item inside the edges when there is no room for all. Without this, that is only
   * done when the map would otherwise be empty.
   */
  keepFirst?: boolean;
}

const clamp = (value: number, low: number, high: number): number =>
  low > high ? (low + high) / 2 : Math.min(Math.max(value, low), high);

/**
 * The middle and zoom that show all of "items" inside the edges, which other things cover. When the
 * limits do not allow that, as much as they allow.
 */
export function cameraFor(
  items: Position[],
  size: Size,
  edges: { top: number; bottom: number; side: number },
  limits: Limits,
): Position & { zoom: number } {
  const { width, height } = size;
  const { maxZoom, minZoom = -Infinity, region: allowed, keepFirst = false } = limits;
  const first = items[0]!;
  const xs = items.map(({ x }) => x);
  const ys = items.map(({ y }) => y);
  const [west, east] = [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b))];
  const [north, south] = [ys.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.max(a, b))];
  const inside =
    allowed &&
    west >= allowed.from.x &&
    east <= allowed.to.x &&
    north >= allowed.from.y &&
    south <= allowed.to.y;
  const region = inside ? allowed : undefined;
  // A map that is smaller than its edges still has to show something.
  const free = {
    width: Math.max(width - 2 * edges.side, 40),
    height: Math.max(height - edges.top - edges.bottom, 40),
  };
  // Without a distance between the items, dividing by 0 gives Infinity, and maxZoom is used.
  const widest = Math.min(free.width / (east - west), free.height / (south - north)) / 512;
  // Further out, the map would show more than the region.
  const whole = region
    ? Math.log2(
        Math.max(width / (region.to.x - region.from.x), height / (region.to.y - region.from.y)) /
          512,
      )
    : -Infinity;
  const lowest = Math.max(Math.min(Math.log2(widest), maxZoom), minZoom, whole);

  /** The view at this zoom, and by how many pixels the items are outside its edges */
  function viewAt(zoom: number): { view: Position & { zoom: number }; outside: number } {
    // Pixels become parts of the world at this zoom, and not at the one that would show everything.
    const world = worldSize(zoom);
    const across = Math.max(width / 2 - edges.side, 0) / world;
    const down = Math.max(height - edges.top - edges.bottom, 0) / 2 / world;
    const lower = (edges.top - edges.bottom) / 2 / world;
    let x = (west + east) / 2;
    let y = (north + south) / 2;
    if (keepFirst) {
      x = clamp(x, first.x - across, first.x + across);
      y = clamp(y, first.y - down, first.y + down);
    }
    y -= lower;
    if (region) {
      const [halfWidth, halfHeight] = [width / 2 / world, height / 2 / world];
      x = clamp(x, region.from.x + halfWidth, region.to.x - halfWidth);
      y = clamp(y, region.from.y + halfHeight, region.to.y - halfHeight);
    }
    const middle = y + lower;
    const outside =
      Math.max(x - across - west, 0) +
      Math.max(east - x - across, 0) +
      Math.max(middle - down - north, 0) +
      Math.max(south - middle - down, 0);
    return { view: { x, y, zoom }, outside: outside * world };
  }

  let best = viewAt(lowest);
  // Beside the end of the region the map cannot move over to show a whole marker. Closer in, there is
  // more room between the marker and that end.
  for (let zoom = lowest + 0.05; best.outside > 0.5 && zoom <= maxZoom; zoom += 0.05) {
    const next = viewAt(zoom);
    if (next.outside < best.outside - 0.5) best = next;
  }
  const { view } = best;
  const seen = items.some((item) => {
    const { x, y } = onScreen(item, { ...view, ...size });
    return x >= 0 && x <= width && y >= edges.top && y <= height - edges.bottom;
  });
  return seen || keepFirst ? view : cameraFor(items, size, edges, { ...limits, keepFirst: true });
}
