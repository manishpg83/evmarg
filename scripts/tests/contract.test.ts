import { expect, test } from 'vitest';
import { contractProblems, readContract } from '../contract.ts';

test('the contract is valid and its examples match their schemas', async () => {
  expect(await contractProblems(readContract())).toEqual([]);
});

test('an example that breaks its schema is reported', async () => {
  const text = JSON.stringify(readContract()).replace('"minZoom":7', '"minZoom":"seven"');
  const problems = await contractProblems(JSON.parse(text));
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain('minZoom');
});

test('a contract that is not OpenAPI is reported', async () => {
  expect((await contractProblems({ openapi: '3.1.0' }))[0]).toContain('Not valid OpenAPI');
});
