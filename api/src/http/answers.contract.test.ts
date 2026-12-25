// Asks every address for every status that the contract lists for it, and checks the whole answer.
import pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createPool } from '../db/pool.ts';
import { resetReference } from '../db/reference.ts';
import { testDatabaseUrl } from '../env.ts';
import { buildApp } from './index.ts';
import { base, createApiRolePool, documented, expectContract, searchFrom } from './testing.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const today = '2026-12-23';
const owner = createPool(testDatabaseUrl());
let api: Awaited<ReturnType<typeof createApiRolePool>>;
beforeAll(async () => {
  await resetReference(owner, today);
  api = await createApiRolePool(owner, testDatabaseUrl());
});
afterAll(async () => {
  await api.remove();
  await owner.end();
});

const urls: Record<string, [found: string, notFound: string]> = {
  '/states/{state}': ['/states/test-state', '/states/kerala'],
  '/stations/{stationId}': ['/stations/T1', '/stations/T10'],
};
const area = { kind: 'area' as const, state: 'test-state' };
const bodies: Record<string, [found: object, notFound: object]> = {
  '/searches': [
    searchFrom({ ...area, area: 'test-city' }, null),
    searchFrom({ ...area, area: 'no-area' }, null),
  ],
  '/places/search': [{ text: 'tes' }, {}],
  '/events': [{ type: 'station_opened' }, {}],
};
const failing = (error: Error): pg.Pool =>
  ({ query: () => Promise.reject(error) }) as unknown as pg.Pool;
const fault = Object.assign(new pg.DatabaseError('fault', 1, 'error'), { code: '42501' });

test('the contract lists the addresses and statuses that this file knows', () => {
  expect(documented.length).toBeGreaterThan(45);
  const known = [200, 204, 400, 404, 413, 415, 429, 500, 503];
  expect(documented.filter(({ status }) => !known.includes(status))).toEqual([]);
});

test.each(documented)('$method $path $status', async ({ method, path, status }) => {
  const pool =
    status === 500 ? failing(fault) : status === 503 ? failing(new Error('gone')) : api.pool;
  const app = buildApp({ pool, log: false, today: () => today });
  try {
    const missing = status === 404 ? 1 : 0;
    const url = base + (urls[path]?.[missing] ?? path) + (status === 400 ? '?x=1' : '');
    if (status === 429) {
      for (let i = 0; i < 300; i += 1) {
        await app.inject({ method: method as 'GET', url: `${url}?x=1` });
      }
    }
    const payload =
      status === 413
        ? { text: 'x'.repeat(9_000) }
        : status === 415
          ? 'a,b'
          : bodies[path]?.[missing];
    const answer = await app.inject({
      method: method as 'GET',
      url,
      ...(payload && { payload }),
      ...(status === 415 && { headers: { 'content-type': 'text/csv' } }),
    });
    expect(answer.statusCode).toBe(status);
    expectContract(method, path, answer);
  } finally {
    await app.close();
  }
});
