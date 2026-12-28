import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../db/pool.ts';
import type { Total } from '../db/totals.ts';
import { createTotalsWriter } from './totals.ts';

const day = '2026-12-23';
const search = (bucket: string): Total => ({ metric: 'search', bucket });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A database whose queries end only when the test says so. */
function start() {
  const queries: { buckets: string[]; done: () => void; fail: (error: Error) => void }[] = [];
  const query = (_text: string, values: unknown[]) =>
    new Promise<void>((done, fail) => {
      queries.push({ buckets: values[2] as string[], done, fail });
    });
  const lost: unknown[][] = [];
  const writer = createTotalsWriter({ query } as unknown as Db, (count, error) => {
    lost.push(error === undefined ? [count] : [count, error]);
  });
  return { queries, lost, writer };
}

/** Whether it has ended, after this much time. */
async function endedAfter(work: Promise<void>, ms: number): Promise<boolean> {
  let ended = false;
  void work.then(() => (ended = true));
  await vi.advanceTimersByTimeAsync(ms);
  return ended;
}

test('finish waits until all is saved, and then reports nothing', async () => {
  const { queries, lost, writer } = start();
  writer.add(day, [search('a')]);
  writer.add(day, [search('a'), search('b')]);
  const finished = writer.finish(4_000);
  expect(await endedAfter(finished, 100)).toBe(false);
  queries[0]!.done();
  await vi.advanceTimersByTimeAsync(0);
  expect(queries.map(({ buckets }) => buckets)).toEqual([['a'], ['a', 'b']]);
  queries[1]!.done();
  expect(await endedAfter(finished, 0)).toBe(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(lost).toEqual([]);
});

test('finish ends at once when nothing waits, and leaves no timer behind', async () => {
  const { writer } = start();
  await writer.finish(4_000);
  expect(vi.getTimerCount()).toBe(0);
});

test('finish gives up on a query that does not end, and reports each lost total once', async () => {
  const { queries, lost, writer } = start();
  writer.add(day, [search('a')]);
  writer.add(day, [search('a'), search('b')]);
  writer.add(day, [search('a')]);
  const finished = writer.finish(4_000);
  expect(await endedAfter(finished, 3_999)).toBe(false);
  expect(await endedAfter(finished, 1)).toBe(true);
  // One in the running query and three that waited.
  expect(lost).toEqual([[4]]);
  // PostgreSQL stops the query later. Nothing more is sent, and nothing is reported twice.
  queries[0]!.fail(new Error('stopped'));
  await vi.advanceTimersByTimeAsync(0);
  expect(queries.length).toBe(1);
  expect(lost).toEqual([[4]]);
});

test('a failed save reports all it dropped, and later totals are saved again', async () => {
  const { queries, lost, writer } = start();
  const error = new Error('no database');
  writer.add(day, [search('a')]);
  writer.add(day, [search('a'), search('b')]);
  writer.add('2026-12-24', [search('a')]);
  queries[0]!.fail(error);
  await vi.advanceTimersByTimeAsync(0);
  expect(lost).toEqual([[4, error]]);

  writer.add(day, [search('c')]);
  expect(queries.map(({ buckets }) => buckets)).toEqual([['a'], ['c']]);
  queries[1]!.done();
  await writer.finish(4_000);
  expect(lost.length).toBe(1);
});
