import type { PoolClient } from 'pg';
import type { SchemaPlace } from '../contract/types.ts';
import { isCoveredState, type State } from '../domain/areas.ts';
import { isInCoveredArea } from '../domain/coverage.ts';
import type { Point } from '../domain/distance.ts';
import { DataProblem } from '../domain/problems.ts';
import { placeKey, placeSearchText } from '../domain/text.ts';
import type { Db } from './pool.ts';

const coveredIds = (states: State[]): number[] => states.filter(isCoveredState).map((s) => s.id);

/** Null when the place was removed or is not in a covered state. */
export async function findPlace(
  db: Db,
  states: State[],
  id: string,
): Promise<(Point & { name: string }) | null> {
  const { rows } = await db.query<Point & { name: string }>(
    'SELECT name, lat, lon FROM place WHERE id = $1 AND state_id = ANY ($2)',
    [id, coveredIds(states)],
  );
  return rows[0] ?? null;
}

/** "Ahemdabad" is 0.43 like Ahmedabad. Other common misspellings that were tried are above 0.5. */
const nearEnough = 0.4;
const most = 5;

type PlaceRow = Point & Pick<SchemaPlace, 'id' | 'name' | 'context'>;

/** POST /places/search. The text must already be trimmed and at least 3 characters long. */
export async function searchPlaces(db: Db, states: State[], text: string): Promise<SchemaPlace[]> {
  const key = placeKey(text);
  if (key === '') return [];
  const covered = coveredIds(states);
  // The marks =, - and + are explained at placeSearchText. A key never holds % or _.
  const { rows } = await db.query<PlaceRow>(
    `SELECT id, name, context, lat, lon FROM place
     WHERE state_id = ANY ($2)
       AND (search_text LIKE '%=' || $1 || '%' OR search_text LIKE '%-' || $1 || '%'
         OR search_text LIKE '%+' || $1 || '%')
     ORDER BY CASE
         WHEN search_text || ' ' LIKE '=' || $1 || ' %' THEN 1
         WHEN search_text LIKE '=' || $1 || '%' THEN 2
         WHEN search_text LIKE '%-' || $1 || '%' THEN 3
         ELSE 4
       END, rank, lower(name), id
     LIMIT $3`,
    [key, covered, most],
  );
  if (rows.length < most) {
    const near = await db.query<PlaceRow>(
      `SELECT id, name, context, lat, lon FROM (
         SELECT *, word_similarity($1, search_text) AS likeness FROM place
         WHERE state_id = ANY ($2) AND id <> ALL ($3)
       ) p
       WHERE likeness >= $4 ORDER BY rank, lower(name), id LIMIT $5`,
      [key, covered, rows.map(({ id }) => id), nearEnough, most - rows.length],
    );
    rows.push(...near.rows);
  }
  return rows.map(({ id, name, context, ...point }) => ({
    id,
    name,
    context,
    covered: isInCoveredArea(states, point),
  }));
}

export interface PlaceInput extends Point {
  id: string;
  /** State slug. */
  state: string;
  name: string;
  /** District or state. */
  context: string;
  otherNames: string[];
  /** 1 is the largest. */
  rank: number;
}

/** Replaces the whole place list. Call it inside inTransaction. */
export async function replacePlaces(client: PoolClient, places: PlaceInput[]): Promise<void> {
  const { rows } = await client.query<{ id: number; slug: string }>('SELECT id, slug FROM state');
  const states = new Map(rows.map(({ id, slug }) => [slug, id]));
  const values = places.map(({ state, otherNames, ...place }) => {
    const stateId = states.get(state);
    if (stateId === undefined) {
      throw new DataProblem(`Place ${place.id}: there is no state "${state}".`);
    }
    return { ...place, state_id: stateId, search_text: placeSearchText(place.name, otherNames) };
  });
  // DELETE, not TRUNCATE: searches go on with the old list until this is saved.
  await client.query('DELETE FROM place');
  await client.query(
    `INSERT INTO place (id, state_id, name, context, search_text, lat, lon, rank)
     SELECT id, state_id, name, context, search_text, lat, lon, rank
       FROM json_populate_recordset(NULL::place, $1)`,
    [JSON.stringify(values)],
  );
}
