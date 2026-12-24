import { sessionRef } from '../session.ts';
import { mockApi } from './fetch.ts';
import { isScenario, type Scenario } from './scenarios.ts';

/** Latitudes for "Use my location". Longitude is 0. */
const places: Partial<Record<Scenario, number>> = {
  'location-highway': 0.3,
  'location-outside': 0.6,
  'location-uncovered': -1,
  'location-other-state': 3,
};

/** Replaces the device's own location, which is far away from all test data. */
function mockLocation(chosen: Scenario[]): void {
  const codes = { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as const;
  const problem = { ...codes, message: '' };
  const latitude = chosen.map((scenario) => places[scenario]).find((lat) => lat !== undefined) ?? 0;
  const getCurrentPosition: Geolocation['getCurrentPosition'] = (found, failed) => {
    setTimeout(() => {
      if (chosen.includes('location-refused')) failed?.({ ...problem, code: 1 });
      else if (chosen.includes('location-not-found')) failed?.({ ...problem, code: 3 });
      else {
        const coords = { latitude, longitude: 0, accuracy: 20 } as GeolocationCoordinates;
        found({ coords, timestamp: Date.now() } as GeolocationPosition);
      }
    }, 800);
  };
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  });
}

/** For "npm run dev:mocks". Reads ?mock= (see scenarios.ts). */
export function startMocks(): void {
  const kept = sessionRef<Scenario[]>('mock', () => []);
  const asked = new URLSearchParams(location.search).get('mock');
  if (asked !== null) kept.value = asked.split(',').filter(isScenario);
  mockApi.start(...kept.value);
  mockLocation(kept.value);
}
