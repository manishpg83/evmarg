import type { Boundary, State } from '../domain/areas.ts';
import { compareAreas } from '../domain/areas.ts';
import { byName } from '../domain/text.ts';
import type { Db } from './pool.ts';

/** Every state and area we hold, covered or not. States A to Z, areas as compareAreas orders them. */
export async function loadStates(db: Db): Promise<State[]> {
  // One query, so that a change between two of them cannot give a mixture.
  const { rows } = await db.query<{
    id: number;
    slug: string;
    name: string;
    boundary: Boundary;
    areas: State['areas'];
  }>(
    `SELECT s.id, s.slug, s.name, s.boundary, coalesce((
       SELECT json_agg(json_build_object(
         'id', a.id, 'slug', a.slug, 'type', a.type, 'name', a.name, 'status', a.status,
         'verifiedOn', a.verified_on, 'boundary', a.boundary,
         'reference', json_build_object('name', a.ref_name, 'lat', a.ref_lat, 'lon', a.ref_lon)))
       FROM area a WHERE a.state_id = s.id), '[]') AS areas
     FROM state s`,
  );
  for (const state of rows) state.areas.sort(compareAreas);
  return rows.sort(byName);
}

/**
 * loadStates, read again when the last answer is older than a minute. The API calls it for each
 * request. When reading fails the request fails, and the next one tries again.
 */
export function createStatesCache(
  db: Db,
  { maxAgeMs = 60_000, now = Date.now } = {},
): () => Promise<State[]> {
  let held: { at: number; states: Promise<State[]> } | undefined;
  return () => {
    if (!held || now() - held.at >= maxAgeMs) {
      const fresh = { at: now(), states: loadStates(db) };
      held = fresh;
      fresh.states.catch(() => {
        if (held === fresh) held = undefined;
      });
    }
    return held.states;
  };
}
