// Loads the invented data of data/reference/. For developers' computers, CI and staging only.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import type { Boundary } from '../domain/areas.ts';
import { addDays, dateInIndia } from '../domain/dates.ts';
import { DataProblem } from '../domain/problems.ts';
import type { StationRecord } from '../domain/records.ts';
import {
  networkForSpelling,
  saveArea,
  saveState,
  setAreaStatus,
  type AreaInput,
  type By,
} from './changes.ts';
import { replacePlaces, type PlaceInput } from './places.ts';
import { inTransaction, takeLock, type Db } from './pool.ts';
import { saveStation } from './records.ts';

const folder = resolve(import.meta.dirname, '../../../data/reference');
const marker = 'reference_data';
const thisTransaction = 'pg_current_xact_id()::xid::text';

/** Each table before the ones it points to. */
const emptied = [
  'audit_log',
  'app_setting',
  'coverage_check',
  'station_check',
  'connector',
  'duplicate_decision',
  'import_run',
  'station_record',
  'station',
  'place',
  'daily_total',
  'network_contact',
  'network_alias',
  'network',
  'area',
  'state',
  'staff',
];

type Box = [west: number, south: number, east: number, north: number];

type StationInFile = Pick<
  StationRecord,
  'id' | 'name' | 'address' | 'lat' | 'lon' | 'area' | 'status'
> &
  Partial<
    Pick<
      StationRecord,
      'chargingPoints' | 'access' | 'findingNote' | 'roadName' | 'direction' | 'towards'
    >
  > & {
    /** Our own list when it is left out. */
    source?: string;
    network: string;
    connectors: { type: string; powerKw: number | null; quantity: number | null }[];
    confirmedDaysAgo: number | null;
  };

interface ReferenceFile {
  settings: Record<string, string>;
  staff: { code: string; name: string; isMaintainer: boolean }[];
  states: {
    slug: string;
    name: string;
    box: Box;
    areas: (Pick<AreaInput, 'slug' | 'name' | 'type' | 'reference'> & {
      box: Box;
      roadLine: [number, number][] | null;
      status: 'verified' | 'partly_covered' | 'not_covered';
      verifiedDaysAgo: number | null;
    })[];
  }[];
  networks: { name: string; phone: string | null; website: string | null }[];
  sources: {
    code: string;
    name: string;
    kind: string;
    display: string;
    agreementDaysAgo: number | null;
    licenceName: string;
    licenceUrl: string;
    creditText: string;
  }[];
  stations: StationInFile[];
  places: PlaceInput[];
}

const fromBox = ([west, south, east, north]: Box): Boundary => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});

/** True when this database holds invented data. The launch check must then fail. */
export async function holdsReferenceData(db: Db): Promise<boolean> {
  const { rows } = await db.query<{ found: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM app_setting WHERE name = $1)
       OR EXISTS (SELECT 1 FROM state WHERE slug LIKE 'test-%') AS found`,
    [marker],
  );
  return rows[0]!.found;
}

function refuseInProduction(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new DataProblem('Reference data is never loaded in production.');
  }
}

/**
 * The marker holds the numbers of the transactions that loaded reference data. PostgreSQL keeps in
 * each row (xmin) which transaction wrote it last, so any other row was added or changed since.
 */
async function refuseOtherData(client: PoolClient): Promise<void> {
  refuseInProduction();
  // Nobody else can write until the load ends, so what is checked here is all that gets deleted.
  // Reading goes on.
  await takeLock(client, `LOCK TABLE ${emptied.join(', ')}, source IN SHARE ROW EXCLUSIVE MODE`);
  const { rows: marks } = await client.query<{ value: string }>(
    'SELECT value FROM app_setting WHERE name = $1',
    [marker],
  );
  const { rows } = await client.query<{ name: string }>(
    [
      ...emptied.map(
        (table) =>
          `SELECT '${table}' AS name WHERE EXISTS (
             SELECT 1 FROM ${table} WHERE xmin::text <> ALL ($1::text[]))`,
      ),
      // Two sources come from the migrations. Loading changes only whether our own is shown.
      `SELECT 'source' WHERE EXISTS (
         SELECT 1 FROM source WHERE CASE code
           WHEN 'own' THEN display <> 'shown'
           WHEN 'openstreetmap' THEN false
           ELSE xmin::text <> ALL ($1::text[]) END)`,
    ].join(' UNION ALL '),
    [marks[0]?.value.split(' ') ?? []],
  );
  if (rows.length > 0) {
    throw new DataProblem(
      'This database holds data that was not loaded from data/reference/, or was changed since, in: ' +
        `${rows.map(({ name }) => name).join(', ')}. Loading would delete it. Use an empty database.`,
    );
  }
}

async function add(client: PoolClient, name: string, today: string): Promise<void> {
  const text = await readFile(resolve(folder, `${name}.json`), 'utf8');
  const file = JSON.parse(text) as ReferenceFile;
  const daysAgo = (days: number | null): string | null =>
    days === null ? null : addDays(today, -days);

  for (const { code, name: staffName, isMaintainer } of file.staff) {
    await client.query('INSERT INTO staff (code, name, is_maintainer) VALUES ($1, $2, $3)', [
      code,
      staffName,
      isMaintainer,
    ]);
  }
  const { rows } = await client.query<{ id: number }>(
    "SELECT id FROM staff WHERE code = 'TEST-M1'",
  );
  const by: By = { staffId: rows[0]!.id, reason: 'Reference data for tests' };

  for (const [setting, value] of Object.entries(file.settings)) {
    await client.query('INSERT INTO app_setting (name, value) VALUES ($1, $2)', [setting, value]);
  }
  for (const state of file.states) {
    const { slug, name: stateName, box } = state;
    await saveState(client, by, { slug, name: stateName, boundary: fromBox(box) });
    for (const { box: areaBox, roadLine, status, verifiedDaysAgo, ...area } of state.areas) {
      await saveArea(client, by, {
        ...area,
        state: slug,
        boundary: fromBox(areaBox),
        roadLine: roadLine && { type: 'LineString', coordinates: roadLine },
      });
      if (status === 'not_covered') continue;
      if (status === 'verified') {
        await client.query(
          `INSERT INTO coverage_check (area_id, checked_on, sample_size, found, network_count,
             largest_network_share, passed, area_type)
           SELECT id, $2, 50, 40, 5, 15, true, type FROM area WHERE slug = $1`,
          [area.slug, daysAgo(verifiedDaysAgo)],
        );
      }
      await setAreaStatus(client, by, area.slug, status, daysAgo(verifiedDaysAgo), today);
    }
  }
  for (const { name: networkName, phone, website } of file.networks) {
    const { slug } = await networkForSpelling(client, by, networkName);
    for (const [kind, value] of Object.entries({ phone, website })) {
      if (value === null) continue;
      await client.query(
        `INSERT INTO network_contact (network_id, kind, value, seen_source, seen_on, evidence_ref)
         SELECT id, $2, $3, 'sign', $4, 'test-evidence' FROM network WHERE slug = $1`,
        [slug, kind, value, daysAgo(10)],
      );
    }
  }
  for (const source of file.sources) {
    await client.query(
      `INSERT INTO source (code, name, kind, display, agreement_on, licence_name, licence_url,
         credit_text) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        source.code,
        source.name,
        source.kind,
        source.display,
        daysAgo(source.agreementDaysAgo),
        source.licenceName,
        source.licenceUrl,
        source.creditText,
      ],
    );
  }
  for (const station of file.stations) {
    const { source = 'own', confirmedDaysAgo, connectors, network, ...rest } = station;
    const own = source === 'own';
    const confirmedOn = daysAgo(confirmedDaysAgo);
    await saveStation(
      client,
      by,
      source,
      {
        pinCode: '000000',
        roadName: null,
        direction: null,
        towards: null,
        operator: null,
        chargingPoints: null,
        access: own ? 'open' : null,
        openingHours: null,
        priceText: null,
        priceSeenOn: null,
        networkStationRef: null,
        vehiclesServed: null,
        findingNote: null,
        ...rest,
        sourceRef: station.id,
        network: (await networkForSpelling(client, by, network)).slug,
        networkAsSupplied: network,
        licence: own ? 'Own check' : 'Test Licence',
        confirmedOn,
        connectors: connectors.map((connector) => ({ ...connector, typeAsSupplied: null })),
        check:
          own && confirmedOn !== null
            ? {
                checkedOn: confirmedOn,
                method: 'in_person',
                collector: 'TEST-C1',
                reviewer: 'TEST-R1',
                reviewedOn: confirmedOn,
                permissionRef: null,
                evidenceRef: 'test-evidence',
              }
            : null,
      },
      undefined,
      today,
    );
  }
  if (file.places.length > 0) await replacePlaces(client, file.places);
}

async function replaceAll(client: PoolClient, today: string): Promise<void> {
  // connector_type and two sources come from the migrations and stay. Not TRUNCATE: it makes new
  // files for every table, which takes seconds on Windows, and tests call this before each case.
  for (const table of emptied) await client.query(`DELETE FROM ${table}`);
  // IDs start at 1 again, so that a failing test shows the same IDs on every run. Not setval(): a
  // load that fails would not undo it, and the old rows would still have those IDs.
  const { rows: counters } = await client.query<{ name: string }>(
    `SELECT pg_get_serial_sequence(name, 'id') AS name FROM unnest($1::text[]) AS name
     WHERE EXISTS (SELECT 1 FROM pg_attribute
                   WHERE attrelid = name::regclass AND attname = 'id' AND attidentity <> '')`,
    [emptied],
  );
  await client.query(counters.map(({ name }) => `ALTER SEQUENCE ${name} RESTART`).join('; '));
  await client.query("DELETE FROM source WHERE code NOT IN ('own', 'openstreetmap')");
  await client.query("UPDATE source SET display = 'shown' WHERE code = 'own'");
  await client.query(`INSERT INTO app_setting (name, value) VALUES ($1, ${thisTransaction})`, [
    marker,
  ]);
  await add(client, 'base', today);
  await client.query(
    `INSERT INTO import_run (source_id, file_sha256, started_at, finished_at, outcome)
     SELECT id, repeat('0', 64), $1::timestamptz, $1::timestamptz, 'applied'
       FROM source WHERE code = 'own'`,
    [`${addDays(today, -6)}T12:00:00+05:30`],
  );
}

/**
 * Loads base.json in place of what this loader loaded before. Refuses in production, and when the
 * database holds a row that it did not write itself.
 */
export async function loadReference(pool: Pool, today: string = dateInIndia()): Promise<void> {
  await inTransaction(pool, async (client) => {
    await refuseOtherData(client);
    await replaceAll(client, today);
  });
}

/**
 * For automatic tests only: deletes everything, whoever added it, and loads base.json. Tests of the
 * API, the import and the commands call it before each case. Refuses in production, and a database
 * whose name does not end in _test.
 */
export async function resetReference(pool: Pool, today: string = dateInIndia()): Promise<void> {
  refuseInProduction();
  await inTransaction(pool, async (client) => {
    const { rows } = await client.query<{ name: string }>('SELECT current_database() AS name');
    if (!rows[0]!.name.endsWith('_test')) {
      throw new DataProblem('Only a database whose name ends in _test can be reset.');
    }
    await replaceAll(client, today);
  });
}

/** Adds growth.json (AC-88) or second-source.json (cases U2 to U4) to what loadReference loaded. */
export async function addReference(
  pool: Pool,
  name: 'growth' | 'second-source',
  today: string = dateInIndia(),
): Promise<void> {
  await inTransaction(pool, async (client) => {
    await refuseOtherData(client);
    await client.query(
      `UPDATE app_setting SET value = value || ' ' || ${thisTransaction} WHERE name = $1`,
      [marker],
    );
    await add(client, name, today);
  });
}
