// AC-78: stations of one source that may be the same place.
import { distanceKm, type Point } from '../domain/distance.ts';
import { BadFile } from './text.ts';

const nearKm = 0.05;
// 50 m is about 0.00045 degrees of latitude.
const nearLatitude = 0.0005;
const maxPairs = 5_000;

export interface Placed extends Point {
  id: string;
  /** Slug or new spelling. Null means "Network not known". */
  network: string | null;
}

export interface Pair {
  /** Station IDs, in order. */
  ids: [string, string];
  metres: number;
  /** False when the network of one or both is not known, so that only a person can tell. */
  sameNetwork: boolean;
}

export const pairKey = (a: string, b: string): string => [a, b].sort().join(' ');

/** Every two stations within 50 m that have the same network, or where a network is not known. */
export function nearPairs(stations: Placed[]): Pair[] {
  const sorted = stations.toSorted((a, b) => a.lat - b.lat);
  const pairs: Pair[] = [];
  for (const [index, a] of sorted.entries()) {
    for (let next = index + 1; next < sorted.length; next += 1) {
      const b = sorted[next]!;
      if (b.lat - a.lat > nearLatitude) break;
      if (a.network !== null && b.network !== null && a.network !== b.network) continue;
      const km = distanceKm(a, b);
      if (km > nearKm) continue;
      if (pairs.length === maxPairs) {
        throw new BadFile('Thousands of stations are in the same place. The positions look wrong.');
      }
      pairs.push({
        ids: a.id < b.id ? [a.id, b.id] : [b.id, a.id],
        metres: Math.round(km * 1000),
        sameNetwork: a.network !== null && b.network !== null,
      });
    }
  }
  return pairs.sort((x, y) => (pairKey(...x.ids) < pairKey(...y.ids) ? -1 : 1));
}
