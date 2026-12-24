import type {
  SchemaSearchRequest,
  SchemaSearchResult,
  SchemaStationSummary,
} from '../contract/types.ts';
import { isCoveredState, type State } from '../domain/areas.ts';
import {
  coverageOfArea,
  coverageOfPoint,
  coverageOfRest,
  isInCoveredArea,
  outsideLimitKm,
  type Decision,
} from '../domain/coverage.ts';
import { boxAround, distanceKm, type Point } from '../domain/distance.ts';
import { applyFilters, compareResults } from '../domain/filters.ts';
import { NotFound } from '../domain/problems.ts';
import { findPlace } from './places.ts';
import type { Db } from './pool.ts';
import {
  commonColumns,
  commonParts,
  commonTables,
  sortConnectors,
  type CommonRow,
} from './station-parts.ts';
import type { Total } from './totals.ts';

type Found = CommonRow & { distanceKm: number };

const withDistance = (rows: CommonRow[], from: Point): Found[] =>
  rows.map((row) => ({ ...row, distanceKm: distanceKm(from, row) }));

async function stationsWithin(db: Db, today: string, from: Point, km: number): Promise<Found[]> {
  const { south, north, west, east } = boxAround(from, km);
  const { rows } = await db.query<CommonRow>(
    `SELECT ${commonColumns} FROM ${commonTables}
     WHERE r.lat BETWEEN $2 AND $3 AND r.lon BETWEEN $4 AND $5`,
    [today, south, north, west, east],
  );
  return withDistance(rows, from).filter((station) => station.distanceKm <= km);
}

async function stationsInArea(db: Db, today: string, id: number, from: Point): Promise<Found[]> {
  const { rows } = await db.query<CommonRow>(
    `SELECT ${commonColumns} FROM ${commonTables} WHERE v.area_id = $2`,
    [today, id],
  );
  return withDistance(rows, from);
}

function toSummary(station: Found, today: string): SchemaStationSummary {
  const sorted = sortConnectors(station.connectors);
  const types = new Map(sorted.map(({ code, label }) => [code, { code, label }]));
  return {
    ...commonParts(station, today),
    distanceKm: station.distanceKm,
    network:
      station.networkSlug !== null && station.networkName !== null
        ? { slug: station.networkSlug, name: station.networkName }
        : null,
    connectorTypes: [...types.values()],
    maxPowerKw: sorted[0]?.powerKw ?? null,
  };
}

export interface SearchAnswer {
  /** The body of the 200 answer. */
  result: SchemaSearchResult;
  /** For addTotals. Empty when the request says "refine". */
  totals: Total[];
}

/**
 * POST /searches. The request must already have passed the contract's schema.
 * Throws NotFound. Saves nothing: pass the totals to addTotals.
 */
export async function search(
  db: Db,
  states: State[],
  today: string,
  request: SchemaSearchRequest,
): Promise<SearchAnswer> {
  const { origin, filters } = request;
  let centre: SchemaSearchResult['centre'] = null;
  let decision: Decision;
  let candidates: Found[] = [];

  if (origin.kind === 'area') {
    const state = states.find(({ slug }) => slug === origin.state);
    if (!state || !isCoveredState(state)) throw new NotFound('state_not_found');
    if (origin.area === 'rest') {
      decision = coverageOfRest(state);
    } else {
      const area = state.areas.find(({ slug }) => slug === origin.area);
      if (!area) throw new NotFound('area_not_found');
      const { name, lat, lon } = area.reference;
      centre = { lat, lon, label: name };
      decision = coverageOfArea(state, area);
      if (decision.showStations) candidates = await stationsInArea(db, today, area.id, centre);
    }
  } else {
    const radius = request.radiusKm;
    if (radius === null) throw new TypeError('A search from a point needs a radius.');
    let point: Point;
    if (origin.kind === 'place') {
      const place = await findPlace(db, states, origin.placeId);
      if (!place) throw new NotFound('place_not_found');
      centre = { lat: place.lat, lon: place.lon, label: place.name };
      point = place;
    } else {
      point = origin;
    }
    // Outside the covered areas, a station within 50 km decides, whichever radius is chosen (AC-101).
    const reach = isInCoveredArea(states, point) ? radius : Math.max(radius, outsideLimitKm);
    const near = await stationsWithin(db, today, point, reach);
    decision = coverageOfPoint(states, point, near.length > 0);
    if (decision.showStations) candidates = near.filter((s) => s.distanceKm <= radius);
  }

  const { stations, omitted } = applyFilters(candidates, filters);
  stations.sort(compareResults);
  const networks = new Set(stations.map(({ networkSlug }) => networkSlug));
  networks.delete(null);
  const result: SchemaSearchResult = {
    coverage: decision.coverage,
    centre,
    total: stations.length,
    networkCount: networks.size,
    omitted,
    stations: stations.map((station) => toSummary(station, today)),
  };
  return { result, totals: request.intent === 'new' ? totalsFor(request, decision, result) : [] };
}

/** AC-36, AC-66 and AC-91. */
function totalsFor(
  request: SchemaSearchRequest,
  { bucket }: Decision,
  { total, networkCount }: SchemaSearchResult,
): Total[] {
  if (request.origin.kind === 'area') return [{ metric: 'area_opened', bucket }];
  const totals: Total[] = [{ metric: 'search', bucket }];
  if (total === 0) totals.push({ metric: 'search_no_results', bucket });
  if (networkCount >= 2) totals.push({ metric: 'search_several_networks', bucket });
  return totals;
}
