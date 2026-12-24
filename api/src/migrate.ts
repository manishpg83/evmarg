// Runs the SQL files in api/migrations/.
//   up    brings DATABASE_URL up to date
//   test  on TEST_DATABASE_URL: every migration up, down and up again
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { runner } from 'node-pg-migrate';
import pg from 'pg';
import { databaseUrl, loadEnv, SettingError, testDatabaseUrl } from './env.ts';

const migrations = resolve(import.meta.dirname, '../migrations');

export function hasMigrations(dir = migrations): boolean {
  return readdirSync(dir).some((name) => name.endsWith('.sql'));
}

export async function migrate(
  url: string,
  direction: 'up' | 'down',
  { dir = migrations, schema = 'public', log = console.log } = {},
): Promise<number> {
  const done = await runner({
    databaseUrl: url,
    dir: `${dir.replaceAll('\\', '/')}/*.sql`,
    useGlob: true,
    direction,
    count: Infinity,
    schema,
    createSchema: schema !== 'public',
    migrationsTable: 'schema_migration',
    log,
  });
  return done.length;
}

/** What is left in a schema, apart from the list of migrations and what extensions own. */
export async function leftovers(url: string, schema = 'public'): Promise<string[]> {
  const client = new pg.Client(url);
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string }>(
      `SELECT format('%s %s', kind, name) AS name FROM (
         SELECT 'relation' AS kind, c.relname::text AS name, c.oid, 'pg_class'::regclass AS class
           FROM pg_class c WHERE c.relnamespace = $1::regnamespace
            AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
            AND c.relname NOT LIKE 'schema_migration%'
         UNION ALL
         SELECT 'function', p.proname::text, p.oid, 'pg_proc'::regclass
           FROM pg_proc p WHERE p.pronamespace = $1::regnamespace
         UNION ALL
         SELECT 'type', t.typname::text, t.oid, 'pg_type'::regclass
           FROM pg_type t WHERE t.typnamespace = $1::regnamespace AND t.typtype IN ('e', 'd')
       ) found
       WHERE NOT EXISTS (
         SELECT 1 FROM pg_depend d
          WHERE d.classid = found.class AND d.objid = found.oid AND d.deptype = 'e')
       ORDER BY 1`,
      [schema],
    );
    return rows.map((row) => row.name);
  } finally {
    await client.end();
  }
}

export async function upDownUp(
  url: string,
  options: { dir?: string; schema?: string; log?: (message: string) => void } = {},
): Promise<number> {
  await migrate(url, 'down', options);
  const count = await migrate(url, 'up', options);
  const undone = await migrate(url, 'down', options);
  if (undone !== count) throw new Error(`${count} migrations went up but ${undone} came down.`);
  const left = await leftovers(url, options.schema);
  if (left.length > 0) throw new Error(`The down migrations leave behind: ${left.join(', ')}`);
  await migrate(url, 'up', options);
  return count;
}

async function main(): Promise<void> {
  loadEnv();
  const command = process.argv[2];
  if (command !== 'up' && command !== 'test') throw new SettingError('Use: migrate up|test');
  const url = command === 'up' ? databaseUrl() : testDatabaseUrl();
  if (!hasMigrations()) {
    throw new SettingError(
      'NOT BUILT YET: api/migrations/ holds no migration. Task T3 adds them. Nothing was changed.',
    );
  }
  if (command === 'up') {
    const count = await migrate(url, 'up');
    console.log(count === 0 ? 'Already up to date.' : `${count} migrations applied.`);
  } else {
    console.log(`${await upDownUp(url)} migrations went up, down and up again.`);
  }
}

// Not a comparison with process.argv[1]: that differs when the path goes through the "current" link.
if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof SettingError ? error.message : error);
    process.exitCode = 1;
  });
}
