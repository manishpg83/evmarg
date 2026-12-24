import { afterAll, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/http/index.ts';

// Nothing listens on port 1, so the database cannot be reached.
const pool = createPool('postgresql://nobody@127.0.0.1:1/none_test');
const app = buildApp({ pool, log: false });
afterAll(async () => {
  await app.close();
  await pool.end();
});

test('an unknown address gets the error body of the contract', async () => {
  const answer = await app.inject('/api/v1/admin');
  expect(answer.statusCode).toBe(404);
  expect(answer.headers['cache-control']).toBe('no-store');
  expect(answer.json()).toEqual({
    error: {
      code: 'route_not_found',
      message: 'Not found.',
      fields: [],
      requestId: answer.headers['x-request-id'],
    },
  });
});

test('health is 503 when the database cannot be reached', async () => {
  const answer = await app.inject('/api/v1/health');
  expect(answer.statusCode).toBe(503);
  expect(answer.json().error.code).toBe('service_unavailable');
});
