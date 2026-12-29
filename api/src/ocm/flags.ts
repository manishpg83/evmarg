// What a person should look at. Flags are worked out each time and never stored.
import { distanceKm, type Point } from '../domain/distance.ts';
import { networkKey } from '../domain/text.ts';
import { stateSays, type Region } from './region.ts';
import type { Lead } from './rules.ts';

export interface OwnStation extends Point {
  /** Our station ID. */
  id: string;
  /** Network slug. Null means "Network not known". */
  network: string | null;
}

export interface Flags {
  stateToCheck: boolean;
  /** IDs of other leads that may be the same place. Each names the other (AC-127). At most 200. */
  likelyDuplicates: string[];
  /** There are more than the 200 named. Then a lead may be named by one that it does not name. */
  moreDuplicates: boolean;
  /** Our stations that may be this place: "May already be in our own list". */
  ownStations: string[];
}

type Placed = Pick<Lead, 'ref' | 'lat' | 'lon' | 'state' | 'operatorId' | 'operator'>;

const sameNetworkKm = 0.2;
const unknownNetworkKm = 0.05;
// More degrees of latitude than 200 m. It saves working out most distances.
const nearLatitude = 0.002;
const duplicateKm = 0.05;
// The same for 50 m.
const duplicateLatitude = 0.0005;
// Anybody can add records, so 10,000 of them could name each other: 100 million names.
const mostNamed = 200;

/** Fills in the likely duplicates. It never refuses, because all leads are kept (AC-127). */
function flagDuplicates(leads: Placed[], flags: Map<string, Flags>): void {
  // The ID decides between equal latitudes, so that the same leads always give the same names.
  const sorted = leads.toSorted((a, b) => a.lat - b.lat || Number(a.ref) - Number(b.ref));
  for (const [index, lead] of sorted.entries()) {
    const shrink = Math.cos((lead.lat * Math.PI) / 180);
    const found: string[] = [];
    // Both ways from the lead, and never further than one name above the limit.
    for (const step of [1, -1]) {
      for (let at = index + step; found.length <= mostNamed; at += step) {
        const other = sorted[at];
        if (!other || Math.abs(other.lat - lead.lat) > duplicateLatitude) break;
        const known = lead.operatorId !== null && other.operatorId !== null;
        if (known && lead.operatorId !== other.operatorId) continue;
        // Saves working out most distances.
        if (Math.abs(other.lon - lead.lon) * shrink > duplicateLatitude) continue;
        if (distanceKm(lead, other) <= duplicateKm) found.push(other.ref);
      }
    }
    const flag = flags.get(lead.ref)!;
    flag.moreDuplicates = found.length > mostNamed;
    flag.likelyDuplicates = found.slice(0, mostNamed).sort((a, b) => Number(a) - Number(b));
  }
}

/**
 * The flags of every lead, by its ID. Give all leads, also those with a mark, and our own stations
 * without the ones that have the status Removed. networks holds slugs by networkKey(), from
 * network_alias.
 */
export function flagLeads(
  leads: Placed[],
  context: { region: Region; stations: OwnStation[]; networks: Map<string, string> },
): Map<string, Flags> {
  const { region, stations, networks } = context;
  const flags = new Map<string, Flags>();
  for (const lead of leads) {
    const network = lead.operator === null ? undefined : networks.get(networkKey(lead.operator));
    const isNear = (station: OwnStation): boolean => {
      if (Math.abs(station.lat - lead.lat) > nearLatitude) return false;
      const known = network !== undefined && station.network !== null;
      if (known && station.network !== network) return false;
      return distanceKm(station, lead) <= (known ? sameNetworkKm : unknownNetworkKm);
    };
    flags.set(lead.ref, {
      stateToCheck: stateSays(region, lead.state) !== 'this',
      likelyDuplicates: [],
      moreDuplicates: false,
      ownStations: stations
        .filter(isNear)
        .map(({ id }) => id)
        .sort(),
    });
  }
  flagDuplicates(leads, flags);
  return flags;
}
