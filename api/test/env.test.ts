import { afterEach, expect, test, vi } from 'vitest';
import { apiPort, testDatabaseUrl } from '../src/env.ts';

afterEach(() => vi.unstubAllEnvs());

test('tests refuse a database whose name does not end in _test', () => {
  vi.stubEnv('TEST_DATABASE_URL', 'postgresql://u:hidden@localhost/evmarg_dev');
  expect(testDatabaseUrl).toThrow('must name a database that ends in _test');
  expect(testDatabaseUrl).not.toThrow('hidden');
  vi.stubEnv('TEST_DATABASE_URL', 'postgresql://u:hidden@localhost/evmarg_test');
  expect(testDatabaseUrl()).toContain('evmarg_test');
});

test('the port is 3000 unless a valid one is given', () => {
  vi.stubEnv('API_PORT', '');
  expect(apiPort()).toBe(3000);
  vi.stubEnv('API_PORT', '99999');
  expect(apiPort).toThrow('API_PORT');
});
