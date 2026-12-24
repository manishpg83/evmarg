// States, areas and which one a point is in (BR-19).
import type { MultiPolygon, Polygon } from 'geojson';
import type { SchemaAreaRef, SchemaStateRef } from '../contract/types.ts';
import type { Point } from './distance.ts';
import { byName } from './text.ts';

export type Boundary = Polygon | MultiPolygon;

export interface Area {
  id: number;
  slug: string;
  type: SchemaAreaRef['type'];
  name: string;
  status: SchemaAreaRef['status'];
  verifiedOn: string | null;
  boundary: Boundary;
  /** Where distance is measured from when browsing the area. */
  reference: Point & { name: string };
}

export interface State {
  id: number;
  slug: string;
  name: string;
  boundary: Boundary;
  /** City areas A to Z, then highways A to Z. */
  areas: Area[];
}

export const isCovered = (area: Pick<Area, 'status'>): boolean => area.status !== 'not_covered';
export const isCoveredState = (state: State): boolean => state.areas.some(isCovered);

/** City areas A to Z, then highways A to Z. */
export const compareAreas = (a: Pick<Area, 'type' | 'name'>, b: Pick<Area, 'type' | 'name'>) =>
  a.type === b.type ? byName(a, b) : a.type === 'city' ? -1 : 1;

export const stateRef = ({ slug, name }: State): SchemaStateRef => ({ slug, name });
export const areaRef = ({ slug, name, type, status }: Area): SchemaAreaRef => ({
  slug,
  name,
  type,
  status,
});

// About 0.1 mm. Without it, a point on a slanted side could fall outside by rounding.
const onLine = 1e-9;

type Position = number[];

function isOnSide(x: number, y: number, [ax = 0, ay = 0]: Position, [bx = 0, by = 0]: Position) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
  const nearest = Math.min(1, Math.max(0, along));
  return Math.hypot(x - ax - nearest * dx, y - ay - nearest * dy) <= onLine;
}

function placeInRing({ lat: y, lon: x }: Point, ring: Position[]): 'inside' | 'outside' | 'side' {
  let inside = false;
  for (let i = 1; i < ring.length; i += 1) {
    const a = ring[i - 1]!;
    const b = ring[i]!;
    if (isOnSide(x, y, a, b)) return 'side';
    const [ax = 0, ay = 0] = a;
    const [bx = 0, by = 0] = b;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? 'inside' : 'outside';
}

/** A point on the boundary is inside, also on the edge of a hole. */
export function contains(boundary: Boundary, point: Point): boolean {
  const polygons = boundary.type === 'Polygon' ? [boundary.coordinates] : boundary.coordinates;
  return polygons.some(([outer = [], ...holes]) => {
    const place = placeInRing(point, outer);
    if (place !== 'inside') return place === 'side';
    return holes.every((hole) => placeInRing(point, hole) !== 'inside');
  });
}

const rankOf = (area: Area): number => (!isCovered(area) ? 2 : area.type === 'city' ? 0 : 1);

/**
 * The one area a point belongs to: a covered city area first, then a covered highway, then any other
 * (BR-19). Two of the same kind go by age, so the answer does not change by itself.
 */
export function areaAt(states: State[], point: Point): { state: State; area: Area } | null {
  let best: { state: State; area: Area } | null = null;
  for (const state of states) {
    for (const area of state.areas) {
      const order = best && (rankOf(area) - rankOf(best.area) || area.id - best.area.id);
      if ((order === null || order < 0) && contains(area.boundary, point)) best = { state, area };
    }
  }
  return best;
}

/** The covered state a point is in, also when it is in none of its areas. */
export function coveredStateAt(states: State[], point: Point): State | null {
  const found = areaAt(states, point)?.state;
  if (found && isCoveredState(found)) return found;
  return states.find((s) => isCoveredState(s) && contains(s.boundary, point)) ?? null;
}

/** What is wrong with a shape from a file, or null. It checks the form, not where the lines run. */
export function boundaryProblem(shape: unknown): string | null {
  const { type, coordinates } = (shape ?? {}) as { type?: unknown; coordinates?: unknown };
  if (type !== 'Polygon' && type !== 'MultiPolygon') return 'must be a Polygon or MultiPolygon';
  const polygons: unknown = type === 'Polygon' ? [coordinates] : coordinates;
  if (!Array.isArray(polygons) || polygons.length === 0) return 'has no coordinates';
  for (const rings of polygons as unknown[]) {
    if (!Array.isArray(rings) || rings.length === 0) return 'has a polygon without a ring';
    for (const ring of rings as unknown[]) {
      if (!Array.isArray(ring) || ring.length < 4) return 'has a ring of fewer than 4 points';
      const isPosition = (at: unknown): at is [number, number] =>
        Array.isArray(at) &&
        Number.isFinite(at[0]) &&
        Number.isFinite(at[1]) &&
        Math.abs(at[0] as number) <= 180 &&
        Math.abs(at[1] as number) <= 90;
      if (!ring.every(isPosition)) return 'has a point that is not [longitude, latitude]';
      const [first, last] = [ring[0]!, ring.at(-1)!];
      if (first[0] !== last[0] || first[1] !== last[1]) return 'has a ring that is not closed';
    }
  }
  return null;
}
