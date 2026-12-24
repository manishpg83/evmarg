// The GET answers of the API. All numbers follow BR-21 and start from visible_station().
import type {
  SchemaAboutData,
  SchemaFilters,
  SchemaNetworksPage,
  SchemaSite,
  SchemaStateDetail,
  SchemaStationDetail,
} from '../contract/types.ts';
import { areaRef, isCovered, isCoveredState, stateRef, type State } from '../domain/areas.ts';
import { dateInIndia } from '../domain/dates.ts';
import { NotFound } from '../domain/problems.ts';
import { byName, compareNames } from '../domain/text.ts';
import type { Db } from './pool.ts';
import {
  commonColumns,
  commonParts,
  commonTables,
  sortConnectors,
  type CommonRow,
} from './station-parts.ts';

/** The "states" of GET /site. */
export function coveredStates(states: State[]): SchemaSite['states'] {
  return states.filter(isCoveredState).map((state) => ({
    ...stateRef(state),
    coveredAreas: state.areas.filter(isCovered).map(areaRef),
  }));
}

export interface Settings {
  /** Null until the client supplies one (AC-118). */
  contactEmail: string | null;
  /** False switches the map off: GET /site then answers "map: null". */
  mapOn: boolean;
}

export async function getSettings(db: Db): Promise<Settings> {
  const { rows } = await db.query<{ name: string; value: string }>(
    "SELECT name, value FROM app_setting WHERE name IN ('contact_email', 'map_on')",
  );
  const values = new Map(rows.map(({ name, value }) => [name, value]));
  return {
    contactEmail: values.get('contact_email') ?? null,
    mapOn: values.get('map_on') !== 'false',
  };
}

/** GET /states/{state}. Throws NotFound. */
export async function getState(
  db: Db,
  states: State[],
  today: string,
  slug: string,
): Promise<SchemaStateDetail> {
  const state = states.find((held) => held.slug === slug);
  if (!state || !isCoveredState(state)) throw new NotFound('state_not_found');
  const { rows } = await db.query<{ id: number; stations: number; networks: number }>(
    `SELECT v.area_id AS id, count(*)::int AS stations, count(DISTINCT r.network_id)::int AS networks
     FROM visible_station($1::date) v JOIN station_record r ON r.id = v.record_id
     WHERE v.own_list AND v.vehicle_fit <> 'light_only' AND v.area_id = ANY ($2)
     GROUP BY v.area_id`,
    [today, state.areas.map(({ id }) => id)],
  );
  const counts = new Map(rows.map((row) => [row.id, row]));
  return {
    ...stateRef(state),
    areas: state.areas.map((area) => {
      const count = counts.get(area.id);
      return {
        ...areaRef(area),
        verifiedOn: area.verifiedOn,
        stationCount: isCovered(area) ? (count?.stations ?? 0) : null,
        networkCount: isCovered(area) ? (count?.networks ?? 0) : null,
      };
    }),
  };
}

/** GET /filters. */
export async function getFilters(db: Db, today: string): Promise<SchemaFilters> {
  const { rows } = await db.query<
    Pick<SchemaFilters, 'networks' | 'connectorTypes'> & { unknown: boolean; light: boolean }
  >(
    `WITH visible AS MATERIALIZED (
       SELECT v.record_id, v.vehicle_fit, r.network_id
       FROM visible_station($1::date) v JOIN station_record r ON r.id = v.record_id
     )
     SELECT
       (SELECT coalesce(json_agg(json_build_object('slug', slug, 'name', name)), '[]') FROM network
         WHERE id IN (SELECT network_id FROM visible)) AS networks,
       (SELECT coalesce(json_agg(json_build_object(
           'code', code, 'label', label, 'vehicleGroup', vehicle_group)), '[]') FROM connector_type
         WHERE code IN (
           SELECT c.type_code FROM connector c JOIN visible USING (record_id)
         )) AS "connectorTypes",
       EXISTS (SELECT 1 FROM visible WHERE network_id IS NULL) AS unknown,
       EXISTS (SELECT 1 FROM visible WHERE vehicle_fit = 'light_only') AS light`,
    [today],
  );
  const { networks, connectorTypes, unknown, light } = rows[0]!;
  const isOther = ({ code }: { code: string }): number => Number(code === 'OTHER');
  return {
    networks: networks.sort(byName),
    hasUnknownNetwork: unknown,
    connectorTypes: connectorTypes.sort(
      (a, b) => isOther(a) - isOther(b) || compareNames(a.label, b.label),
    ),
    hasLightVehicleOnlyStations: light,
  };
}

/** GET /networks. */
export async function getNetworks(
  db: Db,
  states: State[],
  today: string,
): Promise<SchemaNetworksPage> {
  const { rows } = await db.query<{ slug: string; name: string; areaId: number; count: number }>(
    `SELECT n.slug, n.name, v.area_id AS "areaId", count(*)::int AS count
     FROM visible_station($1::date) v
     JOIN station_record r ON r.id = v.record_id JOIN network n ON n.id = r.network_id
     WHERE v.own_list AND v.vehicle_fit <> 'light_only'
     GROUP BY n.id, v.area_id`,
    [today],
  );
  const areas = states.flatMap((state) =>
    state.areas.filter(isCovered).map((area) => ({ state, area })),
  );
  const bySlug = Map.groupBy(rows, ({ slug }) => slug);
  const networks = [...bySlug.values()].map((counts) => {
    const { slug, name } = counts[0]!;
    const byArea = areas.flatMap(({ state, area }) => {
      const found = counts.find(({ areaId }) => areaId === area.id);
      return found ? [{ state: state.slug, area: area.slug, stationCount: found.count }] : [];
    });
    // The sum of what is listed, also in the minute after an area opened or closed.
    const stationCount = byArea.reduce((sum, area) => sum + area.stationCount, 0);
    return { slug, name, stationCount, hasLiveStatus: false, byArea };
  });
  return {
    areas: areas.map(({ state, area }) => ({ state: stateRef(state), ...areaRef(area) })),
    networks: networks.filter(({ stationCount }) => stationCount > 0).sort(byName),
  };
}

/** GET /about-data. */
export async function getAboutData(db: Db): Promise<SchemaAboutData> {
  const sources = await db.query<SchemaAboutData['sources'][number] & { kind: string }>(
    `SELECT name, kind, credit_text AS "creditText", url,
       licence_name AS "licenceName", licence_url AS "licenceUrl",
       CASE WHEN supplies = 'map_and_places' THEN supplies
            WHEN display = 'shown' THEN 'stations' ELSE 'leads' END AS use
     FROM source`,
  );
  const imports = await db.query<{ last: Date | null }>(
    `SELECT max(i.finished_at) AS last FROM import_run i JOIN source s ON s.id = i.source_id
     WHERE s.kind = 'own' AND i.outcome = 'applied'`,
  );
  const last = imports.rows[0]?.last;
  const isOwn = (source: { kind: string }): number => Number(source.kind === 'own');
  return {
    listUpdatedOn: last ? dateInIndia(last) : null,
    placeListUrl: '/data/places.csv',
    sources: sources.rows
      .sort((a, b) => isOwn(b) - isOwn(a) || byName(a, b))
      .map(({ name, use, creditText, url, licenceName, licenceUrl }) => ({
        name,
        use,
        creditText,
        url,
        licenceName,
        licenceUrl,
      })),
  };
}

type DetailRow = CommonRow &
  Pick<SchemaStationDetail, 'chargingPoints' | 'access' | 'openingHours'> & {
    address: string | null;
    pinCode: string | null;
    operator: string | null;
    priceText: string | null;
    priceSeenOn: string | null;
    findingNote: string | null;
    phone: string | null;
    website: string | null;
    stateSlug: string;
    stateName: string;
    areaSlug: string;
    areaStatus: SchemaStationDetail['area']['status'];
  };

function addressLine(address: string | null, pinCode: string | null): string | null {
  if (address === null || pinCode === null || address.includes(pinCode)) return address ?? pinCode;
  return `${address} ${pinCode}`;
}

/** GET /stations/{stationId}, in capitals or small letters. Throws NotFound. */
export async function getStation(db: Db, today: string, id: string): Promise<SchemaStationDetail> {
  const { rows } = await db.query<DetailRow>(
    `SELECT ${commonColumns},
       r.address, r.pin_code AS "pinCode", r.operator, r.charging_points AS "chargingPoints",
       r.access, r.opening_hours AS "openingHours", r.price_text AS "priceText",
       r.price_seen_on AS "priceSeenOn", r.finding_note AS "findingNote",
       (SELECT value FROM network_contact WHERE network_id = n.id AND kind = 'phone') AS phone,
       (SELECT value FROM network_contact WHERE network_id = n.id AND kind = 'website') AS website,
       st.slug AS "stateSlug", st.name AS "stateName",
       a.slug AS "areaSlug", a.status AS "areaStatus"
     FROM ${commonTables} JOIN state st ON st.id = a.state_id
     WHERE s.public_id = upper($2)`,
    [today, id],
  );
  const row = rows[0];
  if (!row) throw new NotFound('station_not_listed');
  const { networkSlug, networkName, operator } = row;
  return {
    ...commonParts(row, today),
    address: addressLine(row.address, row.pinCode),
    state: { slug: row.stateSlug, name: row.stateName },
    area: { slug: row.areaSlug, name: row.areaName, type: row.areaType, status: row.areaStatus },
    network:
      networkSlug !== null && networkName !== null
        ? { slug: networkSlug, name: networkName, phone: row.phone, website: row.website }
        : null,
    operator:
      operator !== null && networkName !== null && compareNames(operator, networkName) === 0
        ? null
        : operator,
    connectors: sortConnectors(row.connectors),
    chargingPoints: row.chargingPoints,
    access: row.access,
    openingHours: row.openingHours,
    price:
      row.priceText !== null && row.priceSeenOn !== null
        ? { text: row.priceText, seenOn: row.priceSeenOn }
        : null,
    // Comments in outside sources are never shown (BR-23).
    findingNote: row.ownList ? row.findingNote : null,
    sources: [
      {
        name: row.sourceName,
        licenceName: row.licenceName,
        licenceUrl: row.licenceUrl,
        isOwnList: row.ownList,
        updatedOn: row.confirmedOn,
      },
    ],
  };
}
