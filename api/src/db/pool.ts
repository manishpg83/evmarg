import pg from 'pg';
import { DataProblem } from '../domain/problems.ts';

/** A pool, or one connection inside a transaction. */
export type Db = Pick<pg.Pool | pg.PoolClient, 'query'>;

const { DATE, NUMERIC } = pg.types.builtins;

/**
 * The database connections of one process. The queries in this folder need a pool made here.
 * PostgreSQL stops a query that takes longer than queryLimitMs, with error code 57014.
 *
 * It cannot do so when it has stopped responding itself. With answerLimitMs the program then gives up
 * on its own, and the pool closes that connection. It must be above queryLimitMs, so that PostgreSQL
 * goes first. Without it the program waits as long as it takes, which a change to the data needs: its
 * query may still succeed.
 */
export function createPool(
  connectionString: string,
  { queryLimitMs = 30_000, answerLimitMs }: { queryLimitMs?: number; answerLimitMs?: number } = {},
): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: queryLimitMs,
    query_timeout: answerLimitMs,
    types: {
      getTypeParser: (type, format) => {
        // pg would make a date a moment in the computer's own time zone, which can be another day.
        if (type === DATE) return (value: string) => value;
        // The only such column is a power of at most 1000 kW, which a number holds exactly enough.
        if (type === NUMERIC) return Number;
        return pg.types.getTypeParser(type, format);
      },
    },
  });
  // Without this, a connection that breaks while it is idle would stop the whole program.
  pool.on('error', (error) => console.error(`Database connection lost: ${error.message}`));
  return pool;
}

// PostgreSQL's codes for a lock and for a query that took too long, and for two that wait for each other.
const noLock = new Set(['55P03', '57014', '40P01']);

/** Runs a statement that only takes locks. When it cannot get them, it gives up with a DataProblem. */
export async function takeLock(client: pg.PoolClient, sql: string): Promise<void> {
  try {
    await client.query(sql);
  } catch (error) {
    if (!noLock.has((error as pg.DatabaseError).code ?? '')) throw error;
    throw new DataProblem('Another change is still running. Nothing was changed. Try again later.');
  }
}

async function waitForTurn(client: pg.PoolClient, lockWaitMs: number): Promise<void> {
  await client.query("SELECT set_config('lock_timeout', $1, true)", [`${lockWaitMs}ms`]);
  await takeLock(client, "SELECT pg_advisory_xact_lock(hashtext('evmarg maintainer change'))");
}

const lastSteps = new WeakMap<pg.PoolClient, () => Promise<unknown>>();

/** Sets the one step that inTransaction does just before it saves, or takes it away with null. */
export function beforeCommit(client: pg.PoolClient, step: (() => Promise<unknown>) | null): void {
  if (step) lastSteps.set(client, step);
  else lastSteps.delete(client);
}

/**
 * Every change by a maintainer goes through this. All of it is saved, or nothing when work throws.
 * Two changes never run at the same time: the second waits, then sees what the first one did. When
 * the first takes too long, the second gives up with a DataProblem.
 */
export async function inTransaction<T>(
  pool: pg.Pool,
  work: (client: pg.PoolClient) => Promise<T>,
  { lockWaitMs = 15_000 }: { lockWaitMs?: number } = {},
): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    await waitForTurn(client, lockWaitMs);
    const result = await work(client);
    await lastSteps.get(client)?.();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch((failure: Error) => {
      broken = failure;
    });
    throw error;
  } finally {
    // The connection is used again, and the step of this change must not run in the next one.
    beforeCommit(client, null);
    // A connection that could not roll back is closed instead of used again.
    client.release(broken);
  }
}
