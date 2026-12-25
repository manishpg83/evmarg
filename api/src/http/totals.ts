import { addTotals, type Total } from '../db/totals.ts';
import type { Db } from '../db/pool.ts';

/**
 * Saves daily totals after the answer has been sent, so that no driver waits for them. Searches in
 * one city all add to the same row and would wait for each other, each holding a connection. This
 * uses one connection at most. What waits is only a number for each total, however many there are.
 */
export function createTotalsWriter(db: Db, onError: (error: unknown) => void) {
  const waiting = new Map<string, { day: string; total: Total; count: number }>();
  let running: Promise<void> | undefined;
  let stopAt = Infinity;

  async function save(): Promise<void> {
    while (waiting.size > 0 && performance.now() < stopAt) {
      const all = [...waiting];
      const { day } = all[0]![1];
      // addTotals adds one to each total, and takes each only once.
      const batch = all.filter(([, held]) => held.day === day);
      for (const [key, held] of batch) {
        held.count -= 1;
        if (held.count === 0) waiting.delete(key);
      }
      try {
        await addTotals(
          db,
          day,
          batch.map(([, { total }]) => total),
        );
      } catch (error) {
        // Without the database, trying each one again would only fill the log.
        waiting.clear();
        onError(error);
      }
    }
    running = undefined;
  }

  return {
    add(day: string, totals: Total[]): void {
      for (const total of totals) {
        const key = `${day} ${total.metric} ${total.bucket}`;
        const held = waiting.get(key);
        if (held) held.count += 1;
        else waiting.set(key, { day, total, count: 1 });
      }
      if (waiting.size > 0) running ??= save();
    },
    /** Waits until all is saved, but not longer than the limit. */
    async finish(limitMs = 5_000): Promise<void> {
      stopAt = performance.now() + limitMs;
      await running;
    },
  };
}
