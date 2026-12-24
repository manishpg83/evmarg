// The parts of an answer that a list card and the details page share.
import type { SchemaStationSummary } from '../contract/types.ts';
import { isOutOfDate } from '../domain/dates.ts';
import { compareNames } from '../domain/text.ts';

export interface ConnectorRow {
  code: string;
  label: string;
  powerKw: number | null;
  quantity: number | null;
}

export interface CommonRow {
  id: string;
  name: string;
  lat: number;
  lon: number;
  status: SchemaStationSummary['status'];
  vehicleFit: SchemaStationSummary['vehicleFit'];
  confirmedOn: string | null;
  ownList: boolean;
  method: 'in_person' | 'operator' | null;
  areaType: 'city' | 'highway';
  areaName: string;
  roadName: string | null;
  direction: 'towards' | 'both' | 'unknown' | null;
  towards: string | null;
  sourceName: string;
  licenceName: string | null;
  licenceUrl: string | null;
  networkSlug: string | null;
  networkName: string | null;
  connectors: ConnectorRow[];
}

/** Start of a query whose rows are CommonRow. $1 is today. Add columns, or WHERE, after it. */
export const commonColumns = `
  s.public_id AS id, r.name, r.lat, r.lon, r.status, v.vehicle_fit AS "vehicleFit",
  r.confirmed_on AS "confirmedOn", v.own_list AS "ownList",
  (SELECT k.method FROM station_check k
    WHERE k.record_id = r.id AND k.checked_on = r.confirmed_on) AS method,
  a.type AS "areaType", a.name AS "areaName",
  r.road_name AS "roadName", r.direction, r.towards,
  src.name AS "sourceName", src.licence_name AS "licenceName", src.licence_url AS "licenceUrl",
  n.slug AS "networkSlug", n.name AS "networkName",
  v.connectors`;

export const commonTables = `
  visible_station($1::date) v
  JOIN station s ON s.id = v.station_id
  JOIN station_record r ON r.id = v.record_id
  JOIN area a ON a.id = v.area_id
  JOIN source src ON src.id = r.source_id
  LEFT JOIN network n ON n.id = r.network_id`;

/** Highest known power first, then by label. */
export function sortConnectors(connectors: ConnectorRow[]): ConnectorRow[] {
  return connectors.toSorted(
    (a, b) => (b.powerKw ?? 0) - (a.powerKw ?? 0) || compareNames(a.label, b.label),
  );
}

export function commonParts(row: CommonRow, today: string) {
  const road: SchemaStationSummary['road'] =
    row.areaType === 'highway'
      ? {
          // Our own list always has a road there. An outside record may not.
          name: row.roadName ?? row.areaName,
          direction: row.direction ?? 'unknown',
          towards: row.towards,
        }
      : null;
  const confirmation: SchemaStationSummary['confirmation'] = {
    // Only our own checks may say how a station was checked (AC-111).
    kind: (row.ownList && row.method) || 'source',
    on: row.confirmedOn,
  };
  return {
    id: row.id,
    name: row.name,
    lat: row.lat,
    lon: row.lon,
    status: row.status,
    vehicleFit: row.vehicleFit,
    road,
    confirmation,
    outOfDate: isOutOfDate(row.confirmedOn, today),
    uncheckedSource: row.ownList
      ? null
      : {
          name: row.sourceName,
          // The database refuses to show an outside source without them.
          licenceName: row.licenceName ?? '',
          licenceUrl: row.licenceUrl ?? '',
        },
    live: { state: 'none' },
  };
}
