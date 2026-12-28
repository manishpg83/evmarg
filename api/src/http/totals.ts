import { addTotals, type Total } from '../db/totals.ts';
import type { Db } from '../db/pool.ts';

/**
 * Saves daily totals after the answer has been sent, so that no driver waits for them. Searches in
 * one city all add to the same row and would wait for each other, each holding a connection. This
 * uses one connection at most. What waits is only a number for each total, however many there are.
 *
 * onLost gets how many totals were not saved. The error is missing when the API stopped first.
 */
export function createTotalsWriter(db: Db, onLost: (lost: number, error?: unknown) => void) {
  const waiting = new Map<string, { day: string; total: Total; count: number }>();
  /** How many totals the running query adds. */
  let sent = 0;
  let running: Promise<void> | undefined;

  /** Drops and reports all that is not saved. Trying again would only fill the log. */
  function giveUp(error?: unknown): void {
    const lost = [...waiting.values()].reduce((sum, { count }) => sum + count, sent);
    waiting.clear();
    sent = 0;
    if (lost > 0) onLost(lost, error);
  }

  async function save(): Promise<void> {
    while (waiting.size > 0) {
      const all = [...waiting];
      const { day } = all[0]![1];
      // addTotals adds one to each total, and takes each only once.
      const batch = all.filter(([, held]) => held.day === day);
      for (const [key, held] of batch) {
        held.count -= 1;
        if (held.count === 0) waiting.delete(key);
      }
      sent = batch.length;
      try {
        await addTotals(
          db,
          day,
          batch.map(([, { total }]) => total),
        );
        sent = 0;
      } catch (error) {
        giveUp(error);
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
    /**
     * Waits until all is saved, but not longer than the limit: what is left of the time in which the
     * API must stop. A query that still runs then is counted as lost, although it may yet succeed.
     */
    async finish(limitMs: number): Promise<void> {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<void>((done) => {
        timer = setTimeout(() => {
          giveUp();
          done();
        }, limitMs);
      });
      await Promise.race([running, late]);
      clearTimeout(timer);
    },
  };
}
