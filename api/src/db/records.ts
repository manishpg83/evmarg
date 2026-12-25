// Reading and saving stations as their source describes them. For the import and the commands.
import type { PoolClient } from 'pg';
import { contains, type Boundary } from '../domain/areas.ts';
import { addDays, dateInIndia, isDate, recheckAfterDays } from '../domain/dates.ts';
import { DataProblem } from '../domain/problems.ts';
import {
  stationChanges,
  type Change,
  type StationConnector,
  type StationRecord,
} from '../domain/records.ts';
import { writeAudit, type By, type Saved } from './changes.ts';
import type { Db } from './pool.ts';

export interface HeldStation extends StationRecord {
  recordId: number;
  /** A maintainer has hidden it (AC-87). An import does not change that. */
  hidden: boolean;
  /** False when no area holds it any more. It is not visible, and its area is the last one. */
  inArea: boolean;
}

/** Every record we hold from one source, visible or not, by station ID. Or only one source ID. */
export async function heldStations(
  db: Db,
  sourceCode: string,
  sourceRef: string | null = null,
): Promise<HeldStation[]> {
  const { rows } = await db.query<HeldStation>(
    `SELECT r.id AS "recordId", s.hidden_at IS NOT NULL AS hidden,
       s.in_area AS "inArea",
       s.public_id AS id, r.source_ref AS "sourceRef", a.slug AS area, r.name, r.address,
       r.pin_code AS "pinCode", r.lat, r.lon, r.road_name AS "roadName", r.direction, r.towards,
       n.slug AS network, r.network_as_supplied AS "networkAsSupplied", r.operator,
       r.charging_points AS "chargingPoints", r.status, r.access,
       r.opening_hours AS "openingHours", r.price_text AS "priceText",
       r.price_seen_on AS "priceSeenOn", r.network_station_ref AS "networkStationRef",
       r.vehicles_served AS "vehiclesServed", r.finding_note AS "findingNote", r.licence,
       r.confirmed_on AS "confirmedOn",
       (SELECT coalesce(json_agg(json_build_object(
           'type', c.type_code, 'typeAsSupplied', c.type_as_supplied,
           'powerKw', c.power_kw, 'quantity', c.quantity) ORDER BY c.id), '[]')
         FROM connector c WHERE c.record_id = r.id) AS connectors,
       (SELECT json_build_object(
           'checkedOn', k.checked_on, 'method', k.method,
           'collector', collector.code, 'reviewer', reviewer.code,
           'reviewedOn', k.reviewed_on, 'permissionRef', k.permission_ref,
           'evidenceRef', k.evidence_ref)
         FROM station_check k
         LEFT JOIN staff collector ON collector.id = k.collector_id
         LEFT JOIN staff reviewer ON reviewer.id = k.reviewer_id
         WHERE k.record_id = r.id AND k.checked_on = r.confirmed_on) AS "check"
     FROM station_record r
     JOIN source src ON src.id = r.source_id
     JOIN station s ON s.id = r.station_id
     JOIN area a ON a.id = s.area_id
     LEFT JOIN network n ON n.id = r.network_id
     WHERE src.code = $1 AND ($2::text IS NULL OR r.source_ref = $2)
     ORDER BY s.public_id`,
    [sourceCode, sourceRef],
  );
  return rows;
}

async function idOf(client: PoolClient, sql: string, value: string, what: string): Promise<number> {
  const { rows } = await client.query<{ id: number }>(sql, [value]);
  if (!rows[0]) throw new DataProblem(`There is no ${what} "${value}".`);
  return rows[0].id;
}

const recordColumns = [
  'source_id',
  'source_ref',
  'name',
  'address',
  'pin_code',
  'lat',
  'lon',
  'road_name',
  'direction',
  'towards',
  'network_id',
  'network_as_supplied',
  'operator',
  'charging_points',
  'status',
  'access',
  'opening_hours',
  'price_text',
  'price_seen_on',
  'network_station_ref',
  'vehicles_served',
  'finding_note',
  'licence',
  'confirmed_on',
];

async function saveConnectors(
  client: PoolClient,
  recordId: number,
  connectors: StationConnector[],
): Promise<void> {
  await client.query('DELETE FROM connector WHERE record_id = $1', [recordId]);
  for (const { type, typeAsSupplied, powerKw, quantity } of connectors) {
    await client.query(
      `INSERT INTO connector (record_id, type_code, type_as_supplied, power_kw, quantity)
       VALUES ($1, $2, $3, $4, $5)`,
      [recordId, type, typeAsSupplied, powerKw, quantity],
    );
  }
}

/**
 * Adds a station, or changes the one we hold from this source under the same source ID. Saving the
 * same record twice changes nothing (AC-30). Call it inside inTransaction, after checking the row:
 * this refuses what would break the data, not everything that BR-7 and BR-18 ask for. Find the area
 * with areaAt(): this refuses one that does not hold the position, but not one of lower rank (BR-19).
 * A station that is already in no area can still get other changes, and stays hidden.
 *
 * Pass the held record that the new one was made from. When somebody changed the station after that
 * was read, this refuses, so that their change is not undone.
 */
export async function saveStation(
  client: PoolClient,
  by: By,
  sourceCode: string,
  record: StationRecord,
  held?: HeldStation,
  today: string = dateInIndia(),
): Promise<{ saved: Saved; changes: Change[] }> {
  const { id, connectors, check } = record;
  const { rows: sources } = await client.query<{ id: number; kind: string }>(
    'SELECT id, kind FROM source WHERE code = $1',
    [sourceCode],
  );
  const source = sources[0];
  if (!source) throw new DataProblem(`There is no source "${sourceCode}".`);
  if (connectors.length === 0) throw new DataProblem(`${id}: a station needs a connector.`);
  if ((source.kind === 'own') !== (check !== null)) {
    throw new DataProblem(`${id}: our own list needs a check, and only our own list has one.`);
  }
  if (check && (check.collector === null || check.reviewer === null)) {
    throw new DataProblem(`${id}: a check needs a collector and a reviewer.`);
  }
  if (check && check.checkedOn !== record.confirmedOn) {
    throw new DataProblem(`${id}: the confirmed date must be the date of the check.`);
  }
  const checkDates = [record.confirmedOn, check?.reviewedOn ?? null];
  for (const date of [...checkDates, record.priceSeenOn]) {
    // Compared as text below, so another form of a later day would pass.
    if (date !== null && !isDate(date)) {
      throw new DataProblem(`${id}: "${date}" is not a date written YYYY-MM-DD.`);
    }
  }
  if (checkDates.some((date) => date !== null && date > today)) {
    throw new DataProblem(`${id}: a check cannot have a date in the future.`);
  }
  if (record.priceSeenOn !== null && record.priceSeenOn > today) {
    throw new DataProblem(`${id}: a price cannot have a date in the future.`);
  }

  const sourceRef = held?.sourceRef ?? record.sourceRef;
  const [before] = await heldStations(client, sourceCode, sourceRef);
  if (
    held &&
    (before?.recordId !== held.recordId ||
      before.inArea !== held.inArea ||
      stationChanges(held, before).length > 0)
  ) {
    throw new DataProblem(`${id}: somebody changed this station after it was read. Read it again.`);
  }
  if (before && before.id !== id) {
    throw new DataProblem(`${id}: ${sourceCode} already uses "${sourceRef}" for ${before.id}.`);
  }
  if (record.sourceRef !== sourceRef) {
    const [other] = await heldStations(client, sourceCode, record.sourceRef);
    if (other) {
      throw new DataProblem(
        `${id}: ${sourceCode} already uses "${record.sourceRef}" for ${other.id}.`,
      );
    }
  }
  const changes = before ? stationChanges(before, record) : [];
  if (before && changes.length === 0) return { saved: 'unchanged', changes };

  const { rows: areas } = await client.query<{ id: number; boundary: Boundary }>(
    'SELECT id, boundary FROM area WHERE slug = $1',
    [record.area],
  );
  const area = areas[0];
  if (!area) throw new DataProblem(`There is no area "${record.area}".`);
  // Another change, such as a new note, must not show a station that is in no area.
  const moved = changes.some(({ field }) => ['area', 'lat', 'lon'].includes(field));
  if ((!before || before.inArea || moved) && !contains(area.boundary, record)) {
    throw new DataProblem(`${id}: the area "${record.area}" does not hold its position.`);
  }
  if (before && !before.inArea && moved) {
    changes.push({ field: 'inArea', oldValue: 'false', newValue: 'true' });
  }
  const networkId =
    record.network === null
      ? null
      : await idOf(client, 'SELECT id FROM network WHERE slug = $1', record.network, 'network');
  const values = [
    source.id,
    record.sourceRef,
    record.name,
    record.address,
    record.pinCode,
    record.lat,
    record.lon,
    record.roadName,
    record.direction,
    record.towards,
    networkId,
    record.networkAsSupplied,
    record.operator,
    record.chargingPoints,
    record.status,
    record.access,
    record.openingHours,
    record.priceText,
    record.priceSeenOn,
    record.networkStationRef,
    record.vehiclesServed,
    record.findingNote,
    record.licence,
    record.confirmedOn,
  ];

  let recordId = before?.recordId;
  if (recordId === undefined) {
    const taken = await client.query('SELECT 1 FROM station WHERE public_id = $1', [id]);
    if (taken.rowCount)
      throw new DataProblem(`${id}: another record already uses this station ID.`);
    const { rows } = await client.query<{ id: number }>(
      `WITH added AS (INSERT INTO station (public_id, area_id) VALUES ($1, $2) RETURNING id)
       INSERT INTO station_record (station_id, ${recordColumns})
       SELECT added.id, ${recordColumns.map((_, i) => `$${i + 3}`)} FROM added RETURNING id`,
      [id, area.id, ...values],
    );
    recordId = rows[0]!.id;
  } else {
    await client.query(
      `UPDATE station_record SET ${recordColumns.map((name, i) => `${name} = $${i + 2}`)}
       WHERE id = $1`,
      [recordId, ...values],
    );
    // A new check on or after the day of a report answers it (BR-20).
    const checkedAgain = record.confirmedOn !== before?.confirmedOn;
    await client.query(
      `UPDATE station SET area_id = $2, in_area = in_area OR $5,
         recheck_requested_on = CASE WHEN answered THEN NULL ELSE recheck_requested_on END,
         recheck_reason = CASE WHEN answered THEN NULL ELSE recheck_reason END
       FROM (SELECT id, $3 AND recheck_requested_on <= $4::date AS answered
               FROM station WHERE public_id = $1) report
       WHERE station.id = report.id`,
      [id, area.id, checkedAgain, record.confirmedOn, moved],
    );
  }

  if (!before || changes.some(({ field }) => field === 'connectors')) {
    await saveConnectors(client, recordId, connectors);
  }
  if (check) {
    const staff = 'SELECT id FROM staff WHERE code = $1';
    await client.query(
      `INSERT INTO station_check (record_id, checked_on, method, collector_id, reviewer_id,
         reviewed_on, permission_ref, evidence_ref)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (record_id, checked_on) DO UPDATE SET
         method = excluded.method, collector_id = excluded.collector_id,
         reviewer_id = excluded.reviewer_id, reviewed_on = excluded.reviewed_on,
         permission_ref = excluded.permission_ref, evidence_ref = excluded.evidence_ref`,
      [
        recordId,
        check.checkedOn,
        check.method,
        await idOf(client, staff, check.collector!, 'person with code'),
        await idOf(client, staff, check.reviewer!, 'person with code'),
        check.reviewedOn,
        check.permissionRef,
        check.evidenceRef,
      ],
    );
  }
  await writeAudit(
    client,
    by,
    'station',
    id,
    before ? changes : [{ field: 'added', oldValue: null, newValue: record.name }],
  );
  return { saved: before ? 'changed' : 'added', changes };
}

export interface RecheckDue {
  id: string;
  name: string;
  address: string | null;
  area: { slug: string; name: string };
  /** Null means "Network not known". */
  network: string | null;
  lastCheckedOn: string;
  /** When and why someone asked for it, if they did. */
  requestedOn: string | null;
  requestReason: string | null;
}

/**
 * AC-83 and BR-20: stations of our own list last checked 150 days ago or more, or reported as wrong.
 * Oldest check first. It includes stations hidden after 365 days, but not removed ones.
 */
export async function stationsDueForRecheck(
  db: Db,
  today: string,
  areaSlug: string | null = null,
): Promise<RecheckDue[]> {
  const { rows } = await db.query<RecheckDue>(
    `SELECT s.public_id AS id, r.name, r.address,
       json_build_object('slug', a.slug, 'name', a.name) AS area, n.name AS network,
       r.confirmed_on AS "lastCheckedOn", s.recheck_requested_on AS "requestedOn",
       s.recheck_reason AS "requestReason"
     FROM station_record r
     JOIN source src ON src.id = r.source_id AND src.kind = 'own'
     JOIN station s ON s.id = r.station_id
     JOIN area a ON a.id = s.area_id
     LEFT JOIN network n ON n.id = r.network_id
     WHERE r.status <> 'removed'
       AND (r.confirmed_on <= $1 OR s.recheck_requested_on IS NOT NULL)
       AND ($2::text IS NULL OR a.slug = $2)
     ORDER BY r.confirmed_on, s.public_id`,
    [addDays(today, -recheckAfterDays), areaSlug],
  );
  return rows;
}
