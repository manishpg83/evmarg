import { expect, test } from 'vitest';
import { clientOf, createLimit } from './limits.ts';

test.each([
  ['203.0.113.7', '203.0.113.7'],
  ['::ffff:203.0.113.7', '203.0.113.7'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
  ['2001:DB8:0001:0002::9', '2001:db8:1:2'],
  ['2001:db8::1', '2001:db8:0:0'],
  ['2001:db8:1:2::', '2001:db8:1:2'],
  ['::1', '0:0:0:0'],
  ['1::2:3:4:5:6:7', '1:0:2:3'],
  ['64:ff9b::203.0.113.7', '64:ff9b:0:0'],
  ['1:2:3::4:5:203.0.113.7', '1:2:3:0'],
])('%s is counted as %s', (address, client) => {
  expect(clientOf(address)).toBe(client);
});

test('two addresses of one /64 are one client, and the next /64 is another', () => {
  expect(clientOf('2001:db8:1:2::1')).toBe(clientOf('2001:db8:1:2:ffff::1'));
  expect(clientOf('2001:db8:1:2::1')).not.toBe(clientOf('2001:db8:1:3::1'));
});

test('one more than the limit starts a block of 60 seconds, which refused requests do not extend', () => {
  let now = 5_000;
  const limit = createLimit(3, () => now);
  expect([limit('a'), limit('a'), limit('a')]).toEqual([0, 0, 0]);
  now += 30_000;
  expect(limit('a')).toBe(60);
  // The first requests are now older than a minute, but the block goes on.
  now += 40_000;
  expect(limit('a')).toBe(20);
  now += 19_999;
  expect(limit('a')).toBe(1);
  now += 1;
  expect([limit('a'), limit('a'), limit('a'), limit('a')]).toEqual([0, 0, 0, 60]);
});

test('the limit counts any 60 seconds, not each clock minute', () => {
  let now = 59_000;
  const limit = createLimit(2, () => now);
  expect(limit('a')).toBe(0);
  now = 90_000;
  expect(limit('a')).toBe(0);
  // Exactly 60 seconds after the first one, which no longer counts.
  now = 119_000;
  expect(limit('a')).toBe(0);
  now = 119_001;
  expect(limit('a')).toBe(60);
});

test('clients are counted apart, also when old ones are cleaned up', () => {
  let now = 0;
  const limit = createLimit(1, () => now);
  expect([limit('a'), limit('a'), limit('b')]).toEqual([0, 60, 0]);
  now = 59_000;
  expect(limit('c')).toBe(0);
  now = 60_500;
  // Cleaning runs here. It must keep c, whose request is 1.5 seconds old.
  expect(limit('a')).toBe(0);
  expect(limit('c')).toBe(60);
});
