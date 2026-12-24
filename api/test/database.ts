// Runs once before tests that need the database. Without TEST_DATABASE_URL they fail with a message.
import { loadEnv, testDatabaseUrl } from '../src/env.ts';
import { hasMigrations, migrate } from '../src/migrate.ts';

export default async function setup(): Promise<void> {
  loadEnv();
  const url = testDatabaseUrl();
  if (hasMigrations()) await migrate(url, 'up', { log: () => undefined });
}
