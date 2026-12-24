import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { testDatabaseUrl } from '../src/env.ts';
import { buildApp } from '../src/http/index.ts';
import { createPool } from '../src/db/pool.ts';
import { upDownUp } from '../src/migrate.ts';

const url = testDatabaseUrl();
const client = new pg.Client(url);
const fixtures = resolve(import.meta.dirname, 'fixtures');
const log = (): void => undefined;

const dropSchemas = () => client.query('DROP SCHEMA IF EXISTS tool_good, tool_bad CASCADE');

beforeAll(async () => {
  await client.connect();
  await dropSchemas();
});
afterAll(async () => {
  await dropSchemas();
  await client.end();
});

test('the database is PostgreSQL 18', async () => {
  const { rows } = await client.query<{ server_version_num: string }>('SHOW server_version_num');
  expect(Math.floor(Number(rows[0]?.server_version_num) / 10_000)).toBe(18);
});

test('migrations go up, down and up again', async () => {
  const options = { dir: resolve(fixtures, 'migrations'), schema: 'tool_good', log };
  await expect(upDownUp(url, options)).resolves.toBe(1);
  const { rows } = await client.query("SELECT to_regclass('tool_good.colour') AS found");
  expect(rows[0].found).not.toBeNull();
});

test('a down migration that forgets a table is reported', async () => {
  const options = { dir: resolve(fixtures, 'bad-migrations'), schema: 'tool_bad', log };
  await expect(upDownUp(url, options)).rejects.toThrow('leave behind: relation kept');
});

test('health is 200 when the database answers', async () => {
  const pool = createPool(url);
  const app = buildApp({ pool, log: false });
  const answer = await app.inject('/api/v1/health');
  await app.close();
  await pool.end();
  expect(answer.statusCode).toBe(200);
  expect(answer.json()).toEqual({ status: 'ok' });
});
