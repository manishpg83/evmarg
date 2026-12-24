// The filters and the order of results. The steps are those of POST /searches in api-contract.yaml.
import type {
  SchemaSearchFilters,
  SchemaSearchResult,
  SchemaVehicleFit,
} from '../contract/types.ts';
import { compareNames } from './text.ts';

/** What the filters need to know about a station. */
export interface Filterable {
  /** Null means "Network not known". */
  networkSlug: string | null;
  connectors: { code: string; powerKw: number | null }[];
  vehicleFit: SchemaVehicleFit;
  status: string;
}

export type Omitted = SchemaSearchResult['omitted'];

/** The filter value for "Network not known". */
export const unknownNetwork = 'unknown';

type Outcome = 'return' | 'drop' | keyof Omitted;

function outcomeFor(station: Filterable, filters: SchemaSearchFilters): Outcome {
  const { networks, connectorTypes, minPowerKw } = filters;
  if (networks.length > 0 && !networks.includes(station.networkSlug ?? unknownNetwork)) {
    return 'drop';
  }
  const kept = station.connectors.filter(
    ({ code }) => connectorTypes.length === 0 || connectorTypes.includes(code),
  );
  if (kept.length === 0) return 'drop';

  // The same connector must meet both type and power (AC-15).
  const powerful =
    minPowerKw === null || kept.some(({ powerKw }) => powerKw !== null && powerKw >= minPowerKw);
  const mayBePowerful = kept.some(({ powerKw }) => powerKw === null);
  if (!powerful && !mayBePowerful) return 'drop';

  if (station.vehicleFit === 'light_only' && !filters.includeLightVehicle) {
    return 'lightVehicleOnly';
  }
  if (station.status === 'out_of_service' && filters.hideOutOfService) return 'outOfService';
  return powerful ? 'return' : 'unknownPower';
}

/** Each station is returned, dropped, or counted in exactly one of the numbers left out. */
export function applyFilters<T extends Filterable>(
  stations: T[],
  filters: SchemaSearchFilters,
): { stations: T[]; omitted: Omitted } {
  const omitted: Omitted = { lightVehicleOnly: 0, outOfService: 0, unknownPower: 0 };
  const returned = stations.filter((station) => {
    const outcome = outcomeFor(station, filters);
    if (outcome !== 'return' && outcome !== 'drop') omitted[outcome] += 1;
    return outcome === 'return';
  });
  return { stations: returned, omitted };
}

/** Nearest first, then name, then ID. Nothing else may affect it (BR-11). */
export function compareResults(
  a: { distanceKm: number; name: string; id: string },
  b: { distanceKm: number; name: string; id: string },
): number {
  return (
    a.distanceKm - b.distanceKm ||
    compareNames(a.name, b.name) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
