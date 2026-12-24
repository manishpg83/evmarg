import { sessionRef } from './session.ts';

export type SearchOrigin =
  | { kind: 'device'; lat: number; lon: number }
  /** "name" is the one the driver chose. Headings and messages use it (AC-119). */
  | { kind: 'place'; placeId: string; name: string };

/**
 * Where /search measures from. Home sets it and then opens the route "search". It is never put in
 * the address, so that it cannot reach a log. Without it, /search goes to Home.
 */
export const searchOrigin = sessionRef<SearchOrigin | null>('origin', () => null);
