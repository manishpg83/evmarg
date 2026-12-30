// Changes by a maintainer, except stations (records.ts) and places (places.ts).
// Call each inside inTransaction. Each writes who, when, what and why to the audit log.
import type { LineString, MultiLineString } from 'geojson';
import type { PoolClient } from 'pg';
import { areaAt, type Area, type Boundary } from '../domain/areas.ts';
import { dateInIndia, isDate } from '../domain/dates.ts';
import type { Point } from '../domain/distance.ts';
import { DataProblem } from '../domain/problems.ts';
import type { Change } from '../domain/records.ts';
import { networkKey, slugFrom } from '../domain/text.ts';
import { printable } from '../import/text.ts';
import { beforeCommit } from './pool.ts';
import { loadStates } from './states.ts';

export interface By {
  /** staff.id of the maintainer. Null only when the person is not known, as in a refused try. */
  staffId: number | null;
  reason: string;
}

/** For 'place' and 'import' the ID is free text, such as the place file or the source code. */
export type Entity =
  'station' | 'area' | 'state' | 'network' | 'source' | 'setting' | 'staff' | 'place' | 'import';

/**
 * One line for each change, so an empty list writes nothing. A refused try needs a transaction of its
 * own, because the refused one is undone. Never put a staff name or code in a value: after 24 months
 * nothing may name them (section 7).
 */
export async function writeAudit(
  client: PoolClient,
  by: By,
  entity: Entity,
  entityId: string,
  changes: Change[],
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log (staff_id, reason, entity, entity_id, field, old_value, new_value)
     SELECT $1, $2, $3, $4, field, old_value, new_value
       FROM unnest($5::text[], $6::text[], $7::text[]) AS c (field, old_value, new_value)`,
    [
      by.staffId,
      by.reason,
      entity,
      entityId,
      changes.map(({ field }) => field),
      changes.map(({ oldValue }) => oldValue),
      changes.map(({ newValue }) => newValue),
    ],
  );
}

/**
 * Whether this person may still change data from this account. The first check of a command is made
 * before it reads its file and waits for its turn, so make this one first inside inTransaction: by then
 * every earlier change is saved, also one that took away the right.
 */
export async function isStillMaintainer(
  client: PoolClient,
  staffId: number,
  account: string | null,
): Promise<boolean> {
  const { rowCount } = await client.query(
    `SELECT 1 FROM staff
     WHERE id = $1 AND os_user = $2 AND is_maintainer AND disabled_at IS NULL`,
    [staffId, account],
  );
  return rowCount === 1;
}

export interface Reassigned {
  moved: { station: string; from: string; to: string }[];
  /** Every station that is in no area. Drivers do not see them (BR-5): tell the maintainer. */
  outside: string[];
  /** Were in no area and are in one again, so drivers can see them again. */
  returned: string[];
}

/**
 * Puts every station in the area that BR-19 gives it now. setAreaStatus does this itself. Call it
 * once after saveArea, when all areas are saved, and tell the maintainer what it returns. Without
 * that call inTransaction does it before saving, but then nobody is told.
 */
export async function reassignStations(client: PoolClient, by: By): Promise<Reassigned> {
  beforeCommit(client, null);
  const states = await loadStates(client);
  const { rows } = await client.query<
    Point & { id: number; publicId: string; from: string; inArea: boolean }
  >(
    `SELECT s.id, s.public_id AS "publicId", a.slug AS "from", s.in_area AS "inArea", r.lat, r.lon
     FROM station s JOIN station_record r ON r.station_id = s.id JOIN area a ON a.id = s.area_id
     ORDER BY s.public_id`,
  );
  const result: Reassigned = { moved: [], outside: [], returned: [] };
  for (const { id, publicId, from, inArea, ...point } of rows) {
    const area = areaAt(states, point)?.area;
    const changes: Change[] = [];
    if (!area) result.outside.push(publicId);
    else if (area.slug !== from) {
      changes.push({ field: 'area', oldValue: from, newValue: area.slug });
      result.moved.push({ station: publicId, from, to: area.slug });
    }
    if (inArea !== Boolean(area)) {
      changes.push({ field: 'inArea', oldValue: String(inArea), newValue: String(!inArea) });
      if (area) result.returned.push(publicId);
    }
    if (changes.length === 0) continue;
    await client.query(
      'UPDATE station SET area_id = coalesce($2, area_id), in_area = $3 WHERE id = $1',
      [id, area?.id, Boolean(area)],
    );
    await writeAudit(client, by, 'station', publicId, changes);
  }
  return result;
}

/**
 * Changes an area's status, then assigns stations in overlapping areas again (BR-19). It does not
 * judge whether the status is allowed: check AC-108 first. The date is for "verified" only, and is
 * refused when it is after today.
 */
export async function setAreaStatus(
  client: PoolClient,
  by: By,
  slug: string,
  status: Area['status'],
  verifiedOn: string | null = null,
  today: string = dateInIndia(),
): Promise<Reassigned> {
  const { rows } = await client.query<{ status: string; verifiedOn: string | null }>(
    'SELECT status, verified_on AS "verifiedOn" FROM area WHERE slug = $1',
    [slug],
  );
  const held = rows[0];
  if (!held) throw new DataProblem(`There is no area "${slug}".`);
  if ((status === 'verified') !== (verifiedOn !== null)) {
    throw new DataProblem('A verified area needs the date it was verified. No other area has one.');
  }
  if (verifiedOn !== null && !isDate(verifiedOn)) {
    throw new DataProblem(`"${verifiedOn}" is not a date written YYYY-MM-DD.`);
  }
  if (verifiedOn !== null && verifiedOn > today) {
    throw new DataProblem('An area cannot be verified on a date in the future.');
  }
  await client.query('UPDATE area SET status = $2, verified_on = $3 WHERE slug = $1', [
    slug,
    status,
    verifiedOn,
  ]);
  const changes = [
    { field: 'status', oldValue: held.status, newValue: status },
    { field: 'verifiedOn', oldValue: held.verifiedOn, newValue: verifiedOn },
  ].filter(({ oldValue, newValue }) => oldValue !== newValue);
  await writeAudit(client, by, 'area', slug, changes);
  return reassignStations(client, by);
}

export interface StateInput {
  slug: string;
  name: string;
  boundary: Boundary;
}

export type Saved = 'added' | 'changed' | 'unchanged';

async function saveShape(
  client: PoolClient,
  by: By,
  table: 'state' | 'area',
  slug: string,
  columns: Record<string, string | number | null>,
): Promise<Saved> {
  const names = Object.keys(columns);
  const values = Object.values(columns);
  const shapes = new Set(['boundary', 'road_line']);
  const param = (name: string, index: number): string =>
    `$${index + 2}${shapes.has(name) ? '::jsonb' : ''}`;
  const { rows } = await client.query<Record<string, unknown>>(
    `SELECT ${names.map((name, i) => `${name} IS NOT DISTINCT FROM ${param(name, i)} AS ${name}`)}
     FROM ${table} WHERE slug = $1`,
    [slug, ...values],
  );
  const same = rows[0];
  if (!same) {
    await client.query(`INSERT INTO ${table} (slug, ${names}) VALUES ($1, ${names.map(param)})`, [
      slug,
      ...values,
    ]);
    await writeAudit(client, by, table, slug, [
      { field: 'added', oldValue: null, newValue: String(columns.name) },
    ]);
    return 'added';
  }
  const changed = names.filter((name) => !same[name]);
  if (changed.length === 0) return 'unchanged';
  const { rows: old } = await client.query<Record<string, unknown>>(
    `SELECT ${names} FROM ${table} WHERE slug = $1`,
    [slug],
  );
  await client.query(
    `UPDATE ${table} SET ${names.map((name, i) => `${name} = ${param(name, i)}`)} WHERE slug = $1`,
    [slug, ...values],
  );
  // A boundary can have thousands of points, so the log only says that it changed.
  const text = (name: string, value: unknown): string | null =>
    shapes.has(name) || value === null || value === undefined ? null : String(value);
  await writeAudit(
    client,
    by,
    table,
    slug,
    changed.map((name) => ({
      field: name,
      oldValue: text(name, old[0]?.[name]),
      newValue: text(name, columns[name]),
    })),
  );
  return 'changed';
}

/**
 * Adds a state, or changes the one with this slug. Check the shape first with boundaryProblem().
 * No station changes area by this: only the shapes and status of areas decide that.
 */
export async function saveState(client: PoolClient, by: By, state: StateInput): Promise<Saved> {
  const { slug, name, boundary } = state;
  return saveShape(client, by, 'state', slug, { name, boundary: JSON.stringify(boundary) });
}

export interface AreaInput extends StateInput {
  /** State slug. */
  state: string;
  type: Area['type'];
  /** For a highway stretch only. */
  roadLine: LineString | MultiLineString | null;
  reference: Point & { name: string };
}

/**
 * Refuses all of these areas when one would get another type than we hold, while it is covered or has
 * any coverage check on record (AC-108, BR-21). Cities and highways have different checks, so an area
 * could otherwise be Verified by a check that is not valid for it. Names every such area.
 */
export async function refuseTypeChanges(
  client: PoolClient,
  areas: Pick<AreaInput, 'slug' | 'type'>[],
): Promise<void> {
  const { rows } = await client.query<{
    slug: string;
    name: string;
    covered: boolean;
    checks: string[];
  }>(
    `SELECT a.slug, a.name, a.status <> 'not_covered' AS covered,
       ARRAY(SELECT c.checked_on::text FROM coverage_check c
             WHERE c.area_id = a.id ORDER BY c.checked_on, c.id) AS checks
     FROM area a JOIN unnest($1::text[], $2::text[]) AS f (slug, type) ON f.slug = a.slug
     WHERE f.type <> a.type
       AND (a.status <> 'not_covered'
         OR EXISTS (SELECT 1 FROM coverage_check c WHERE c.area_id = a.id))
     ORDER BY a.slug`,
    [areas.map(({ slug }) => slug), areas.map(({ type }) => type)],
  );
  if (rows.length === 0) return;
  throw new DataProblem(
    [
      'The type of an area cannot change while it is covered or has a coverage check on record ' +
        '(AC-108). Nothing was changed.',
      ...rows.map(({ slug, name, covered, checks }) => {
        const reasons = [
          ...(covered ? ['it is covered'] : []),
          ...(checks.length > 0 ? [`it has a coverage check of ${checks.join(', ')}`] : []),
        ];
        return `${printable(name, 150)} (${slug}): ${reasons.join(', and ')}.`;
      }),
      'If the new type is right, first set the area to not-covered with "evmarg area set-status", ' +
        'and take back each of its checks with "evmarg area withdraw-check".',
    ].join('\n  '),
  );
}

/**
 * Adds an area as Not yet covered, or changes the one with this slug. It never changes the status, and
 * refuses a new type as refuseTypeChanges says. For several areas call that first, with all of them.
 * Call reassignStations when all areas are saved.
 */
export async function saveArea(client: PoolClient, by: By, area: AreaInput): Promise<Saved> {
  const { rows } = await client.query<{ id: number }>('SELECT id FROM state WHERE slug = $1', [
    area.state,
  ]);
  if (!rows[0]) throw new DataProblem(`Area ${area.slug}: there is no state "${area.state}".`);
  await refuseTypeChanges(client, [area]);
  const saved = await saveShape(client, by, 'area', area.slug, {
    state_id: rows[0].id,
    type: area.type,
    name: area.name,
    boundary: JSON.stringify(area.boundary),
    road_line: area.roadLine && JSON.stringify(area.roadLine),
    ref_name: area.reference.name,
    ref_lat: area.reference.lat,
    ref_lon: area.reference.lon,
  });
  if (saved !== 'unchanged') beforeCommit(client, () => reassignStations(client, by));
  return saved;
}

/** Null removes the setting. Names in use: contact_email, map_on ("false" switches the map off). */
export async function setSetting(
  client: PoolClient,
  by: By,
  name: 'contact_email' | 'map_on',
  value: string | null,
): Promise<void> {
  const { rows } = await client.query<{ value: string }>(
    'SELECT value FROM app_setting WHERE name = $1',
    [name],
  );
  const oldValue = rows[0]?.value ?? null;
  if (oldValue === value) return;
  if (value === null) await client.query('DELETE FROM app_setting WHERE name = $1', [name]);
  else {
    await client.query(
      `INSERT INTO app_setting (name, value) VALUES ($1, $2)
       ON CONFLICT (name) DO UPDATE SET value = excluded.value`,
      [name, value],
    );
  }
  await writeAudit(client, by, 'setting', name, [{ field: 'value', oldValue, newValue: value }]);
}

export interface NetworkFound {
  slug: string;
  name: string;
  /** True for a spelling not seen before: list it in the import report. */
  isNew: boolean;
}

/**
 * The network that a spelling means. A new spelling gets a network of its own, named as supplied,
 * until a maintainer maps it with mapSpelling (BR-17). Do not call it for "Network not known".
 */
export async function networkForSpelling(
  client: PoolClient,
  by: By,
  spelling: string,
): Promise<NetworkFound> {
  const key = networkKey(spelling);
  if (key === '') throw new DataProblem('A network needs a name.');
  const { rows } = await client.query<{ slug: string; name: string }>(
    `SELECT n.slug, n.name FROM network_alias a JOIN network n ON n.id = a.network_id
     WHERE a.spelling = $1`,
    [key],
  );
  if (rows[0]) return { ...rows[0], isNew: false };

  const { rows: used } = await client.query<{ slug: string }>('SELECT slug FROM network');
  const taken = new Set(['unknown', ...used.map(({ slug }) => slug)]);
  const base = slugFrom(spelling) || 'network';
  let slug = base;
  for (let number = 2; taken.has(slug); number += 1) slug = `${base}-${number}`;
  const name = spelling.replace(/\s+/g, ' ').trim();
  await client.query(
    `WITH added AS (INSERT INTO network (slug, name) VALUES ($1, $2) RETURNING id)
     INSERT INTO network_alias (spelling, network_id) SELECT $3, id FROM added`,
    [slug, name, key],
  );
  await writeAudit(client, by, 'network', slug, [
    { field: 'added', oldValue: null, newValue: name },
  ]);
  return { slug, name, isNew: true };
}

/**
 * Says that a spelling means this network. Stations supplied with that spelling move to it, and the
 * network they had is deleted when nothing uses it any more. Returns the stations that moved.
 */
export async function mapSpelling(
  client: PoolClient,
  by: By,
  spelling: string,
  networkSlug: string,
): Promise<string[]> {
  const key = networkKey(spelling);
  if (key === '') throw new DataProblem('A spelling cannot be empty.');
  const { rows: networks } = await client.query<{ id: number }>(
    'SELECT id FROM network WHERE slug = $1',
    [networkSlug],
  );
  const target = networks[0]?.id;
  if (target === undefined) throw new DataProblem(`There is no network "${networkSlug}".`);

  const { rows: aliases } = await client.query<{ id: number; slug: string }>(
    `SELECT n.id, n.slug FROM network_alias a JOIN network n ON n.id = a.network_id
     WHERE a.spelling = $1`,
    [key],
  );
  const old = aliases[0];
  if (old?.id === target) return [];
  await client.query(
    `INSERT INTO network_alias (spelling, network_id) VALUES ($1, $2)
     ON CONFLICT (spelling) DO UPDATE SET network_id = excluded.network_id`,
    [key, target],
  );
  await writeAudit(client, by, 'network', networkSlug, [
    { field: `spelling "${key}"`, oldValue: old?.slug ?? null, newValue: networkSlug },
  ]);

  const { rows: records } = await client.query<{ id: number; station: string; supplied: string }>(
    `SELECT r.id, s.public_id AS station, r.network_as_supplied AS supplied
     FROM station_record r JOIN station s ON s.id = r.station_id
     WHERE r.network_as_supplied IS NOT NULL AND r.network_id IS DISTINCT FROM $1
     ORDER BY s.public_id`,
    [target],
  );
  const moving = records.filter(({ supplied }) => networkKey(supplied) === key);
  await client.query('UPDATE station_record SET network_id = $1 WHERE id = ANY ($2)', [
    target,
    moving.map(({ id }) => id),
  ]);
  for (const { station } of moving) {
    await writeAudit(client, by, 'station', station, [
      { field: 'network', oldValue: old?.slug ?? null, newValue: networkSlug },
    ]);
  }
  if (old) {
    const { rowCount } = await client.query(
      `DELETE FROM network n WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM network_alias WHERE network_id = n.id)
         AND NOT EXISTS (SELECT 1 FROM network_contact WHERE network_id = n.id)
         AND NOT EXISTS (SELECT 1 FROM station_record WHERE network_id = n.id)`,
      [old.id],
    );
    if (rowCount) {
      await writeAudit(client, by, 'network', old.slug, [
        { field: 'removed', oldValue: old.slug, newValue: null },
      ]);
    }
  }
  return moving.map(({ station }) => station);
}

/**
 * Requirements section 7: who made or reviewed something is kept for 24 months. The change itself
 * stays. For the daily job. It writes nothing to the audit log, because nothing was changed there.
 */
export async function clearOldStaffLinks(client: PoolClient, today: string): Promise<number> {
  const audit = await client.query(
    `UPDATE audit_log SET staff_id = NULL
     WHERE staff_id IS NOT NULL
       AND (at AT TIME ZONE 'Asia/Kolkata')::date < $1::date - interval '24 months'`,
    [today],
  );
  const checks = await client.query(
    `UPDATE station_check SET collector_id = NULL, reviewer_id = NULL
     WHERE (collector_id IS NOT NULL OR reviewer_id IS NOT NULL)
       AND reviewed_on < $1::date - interval '24 months'`,
    [today],
  );
  return (audit.rowCount ?? 0) + (checks.rowCount ?? 0);
}
