import { afterAll, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/http/index.ts';

// QA, T1: the contract says every response of 400 or above has the Error body ("Errors").
const pool = createPool('postgresql://nobody@127.0.0.1:1/none_test');
const app = buildApp({ pool, log: false });
afterAll(async () => {
  await app.close();
  await pool.end();
});

test('an address that cannot be decoded gets the error body of the contract', async () => {
  const answer = await app.inject('/%zz');
  expect(answer.statusCode).toBe(400);
  expect(answer.json()).toEqual({
    error: {
      code: 'invalid_request',
      message: expect.any(String),
      fields: [],
      requestId: expect.any(String),
    },
  });
  // The address may hold what a visitor typed, so it must not come back.
  expect(answer.body).not.toContain('%zz');
});
