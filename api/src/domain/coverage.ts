// Which stations a search may return, and which message goes with it (AC-95 to AC-103).
import type { SchemaSearchResult } from '../contract/types.ts';
import {
  areaAt,
  areaRef,
  coveredStateAt,
  isCovered,
  stateRef,
  type Area,
  type State,
} from './areas.ts';
import type { Point } from './distance.ts';

export type Coverage = SchemaSearchResult['coverage'];

/** A visible station this near lets a search run from outside the areas, whatever the radius. */
export const outsideLimitKm = 50;

export interface Decision {
  coverage: Coverage;
  /** False: the answer holds no stations. */
  showStations: boolean;
  /** Where the daily totals count it (AC-91). */
  bucket: string;
}

export const restBucket = (state: Pick<State, 'slug'>): string => `rest:${state.slug}`;

function inCoveredArea(state: State, area: Area): Coverage {
  return {
    case: area.status === 'verified' ? 'none' : 'partly_covered',
    state: stateRef(state),
    area: areaRef(area),
  };
}

export function coverageOfArea(state: State, area: Area): Decision {
  if (isCovered(area)) {
    return { coverage: inCoveredArea(state, area), showStations: true, bucket: area.slug };
  }
  return {
    coverage: { case: 'area_not_covered', state: stateRef(state), area: areaRef(area) },
    showStations: false,
    bucket: area.slug,
  };
}

export function coverageOfRest(state: State): Decision {
  return {
    coverage: { case: 'rest_of_state', state: stateRef(state), area: null },
    showStations: false,
    bucket: restBucket(state),
  };
}

export function isInCoveredArea(states: State[], point: Point): boolean {
  const found = areaAt(states, point);
  return found !== null && isCovered(found.area);
}

/**
 * For a point. The second argument says whether a visible station, ignoring filters, is within 50 km.
 * It only matters when the point is in no covered area.
 */
export function coverageOfPoint(states: State[], point: Point, stationNearby: boolean): Decision {
  const found = areaAt(states, point);
  if (found && isCovered(found.area)) {
    return {
      coverage: inCoveredArea(found.state, found.area),
      showStations: true,
      bucket: found.area.slug,
    };
  }
  const state = coveredStateAt(states, point);
  const bucket = !state ? 'outside' : found?.state === state ? found.area.slug : restBucket(state);
  const ref = state && stateRef(state);
  if (stationNearby) {
    return {
      coverage: { case: 'outside_areas', state: ref, area: null },
      showStations: true,
      bucket,
    };
  }
  return {
    coverage: {
      case: state ? 'state_part_not_covered' : 'state_not_covered',
      state: ref,
      area: null,
    },
    showStations: false,
    bucket,
  };
}
