// QA, T49: what migration 8 does to coverage checks that are there already (AC-108, BR-21). It works in
// its own database, because the shared one is always fully migrated. The rows are written with SQL, in the
// form that the program of that time left them, so later programs do not change this test.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { testDatabaseUrl } from '../src/env.ts';
import { migrate } from '../src/migrate.ts';

const migrations = resolve(import.meta.dirname, '../migrations');
const name = 'evmarg_qa_t49_test';
const address = new URL(testDatabaseUrl());
address.pathname = `/${name}`;
const url = address.href;
const log = (): void => undefined;
const server = new pg.Client(testDatabaseUrl());
const folder = mkdtempSync(join(tmpdir(), 'evmarg-t49-'));
let client: pg.Client;

/** The migrations up to this number, so that later ones do not matter here. */
function upTo(last: number): string {
  const dir = join(folder, `${last}`);
  for (const file of readdirSync(migrations)) {
    if (Number.parseInt(file) <= last) cpSync(join(migrations, file), join(dir, file));
  }
  return dir;
}

/** Slug, the type now, and the changes of its type that the log holds. */
const areas: [slug: string, type: 'city' | 'highway', logged: string[]][] = [
  ['never', 'city', []],
  ['never-road', 'highway', []],
  ['changed', 'highway', ['city>highway']],
  ['back', 'city', ['city>highway', 'highway>city']],
  ['renamed', 'city', []],
];

const types = async (): Promise<Record<string, (string | null)[]>> => {
  const { rows } = await client.query<{ slug: string; types: (string | null)[] }>(
    `SELECT a.slug, array_agg(c.area_type ORDER BY c.id) AS types
     FROM coverage_check c JOIN area a ON a.id = c.area_id GROUP BY a.slug`,
  );
  return Object.fromEntries(rows.map((row) => [row.slug, row.types]));
};
const expected = {
  never: ['city', 'city'],
  'never-road': ['highway', 'highway'],
  changed: [null, null],
  back: [null, null],
  renamed: ['city', 'city'],
};
/** Every row, without the new column. Areas and the log with the mark of a row that was written again. */
const others = async (): Promise<unknown[]> => {
  const checks = await client.query(
    "SELECT to_jsonb(c) - 'area_type' AS row FROM coverage_check c",
  );
  const area = await client.query('SELECT a.*, a.xmin FROM area a ORDER BY id');
  const history = await client.query('SELECT l.*, l.xmin FROM audit_log l ORDER BY id');
  const sorted = checks.rows.map((row) => JSON.stringify(row)).sort();
  return [sorted, area.rows, history.rows];
};

let before: unknown[];
// Making and dropping a database takes seconds on a busy computer.
beforeAll(async () => {
  await server.connect();
  await server.query(`DROP DATABASE IF EXISTS ${name}`);
  await server.query(`CREATE DATABASE ${name}`);
  await migrate(url, 'up', { dir: upTo(7), log });
  client = new pg.Client(url);
  await client.connect();
  const shape = JSON.stringify({
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  });
  const line = JSON.stringify({
    type: 'LineString',
    coordinates: [
      [0, 0],
      [1, 1],
    ],
  });
  await client.query("INSERT INTO state (slug, name, boundary) VALUES ('never', 'S', $1)", [shape]);
  const write = (entity: string, id: string, field: string, old: string, now: string) =>
    client.query(
      `INSERT INTO audit_log (entity, entity_id, field, old_value, new_value, reason)
       VALUES ($1, $2, $3, $4, $5, 'QA')`,
      [entity, id, field, old, now],
    );
  for (const [slug, type, logged] of areas) {
    await client.query(
      `INSERT INTO area (state_id, slug, type, name, boundary, road_line, ref_name, ref_lat, ref_lon)
       SELECT id, $1, $2, $1, $3, $4, 'Ref', 0.5, 0.5 FROM state`,
      [slug, type, shape, type === 'highway' ? line : null],
    );
    // One that passed, and an old one that failed.
    await client.query(
      `INSERT INTO coverage_check (area_id, checked_on, sample_size, found, network_count,
         largest_network_share, passed)
       SELECT id, d::date, 50, f, 5, 10, f > 34
       FROM area, (VALUES ('2026-12-01', 40), ('2024-01-31', 3)) AS v (d, f) WHERE slug = $1`,
      [slug],
    );
    for (const change of logged) {
      const [old, now] = change.split('>');
      await write('area', slug, 'type', old!, now!);
    }
  }
  await write('area', 'renamed', 'name', 'type', 'renamed');
  // Lines that are not about the type of the area "never".
  await write('state', 'never', 'type', 'city', 'highway');
  await write('station', 'never', 'type', 'city', 'highway');
  await write('area', 'nev', 'type', 'city', 'highway');
  before = await others();
}, 60_000);
afterAll(async () => {
  await client?.end();
  await server.query(`DROP DATABASE IF EXISTS ${name}`);
  await server.end();
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

test('held checks get the type of their area, and none when that type ever changed', async () => {
  await expect(migrate(url, 'up', { dir: upTo(8), log })).resolves.toBe(1);
  expect(await types()).toEqual(expected);
  expect(await others()).toEqual(before);
});

test('an earlier program can still add a check, which gets no type, and other words are refused', async () => {
  const { rows } = await client.query(
    `INSERT INTO coverage_check (area_id, checked_on, sample_size, found, network_count,
       largest_network_share, passed)
     SELECT id, '2026-12-02', 50, 40, 5, 10, true FROM area WHERE slug = 'never'
     RETURNING id, area_type`,
  );
  expect(rows[0].area_type).toBeNull();
  await client.query('DELETE FROM coverage_check WHERE id = $1', [rows[0].id]);
  for (const word of ['', 'City', 'rest']) {
    const update = client.query('UPDATE coverage_check SET area_type = $1', [word]);
    await expect(update).rejects.toMatchObject({ code: '23514' });
  }
});

test('down takes only the column away, and up again gives the same types', async () => {
  const down = /-- Down Migration([\s\S]*)/;
  const file = readdirSync(migrations).find((found) => found.startsWith('8_'))!;
  await client.query(
    `BEGIN; ${down.exec(readFileSync(join(migrations, file), 'utf8'))![1]}; COMMIT`,
  );
  await client.query("DELETE FROM schema_migration WHERE name LIKE '8\\_%'");
  const { rows } = await client.query(
    "SELECT 1 FROM pg_attribute WHERE attrelid = 'coverage_check'::regclass AND attname = 'area_type'",
  );
  expect(rows).toEqual([]);
  expect(await others()).toEqual(before);
  await expect(migrate(url, 'up', { dir: upTo(8), log })).resolves.toBe(1);
  expect(await types()).toEqual(expected);
  expect(await others()).toEqual(before);
});
