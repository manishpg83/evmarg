import pg from 'pg';
import type { Db } from '../db/pool.ts';
import { Unavailable } from './errors.ts';

// PostgreSQL's groups of codes for: connection lost, sign-in refused, no such database, no room for
// another connection, and stopped by its administrator or by our time limit.
const notWorking = /^(08|28|3D|53|57)/;

/** Waits for the work, but fails as soon as the signal is given. */
function unlessEnded<T>(work: Promise<T>, ending: AbortSignal): Promise<T> {
  return new Promise((done, fail) => {
    const end = () => fail(Object.assign(new Error('The API stops'), { code: 'STOPPING' }));
    if (ending.aborted) end();
    else ending.addEventListener('abort', end, { once: true });
    work.then(done, fail).finally(() => ending.removeEventListener('abort', end));
  });
}

/** As pool.query, but the signal ends the query and frees its place in the pool for another. */
async function run(pool: pg.Pool, args: unknown[], ending: AbortSignal): Promise<unknown> {
  const connecting = pool.connect();
  let client: pg.PoolClient;
  try {
    client = await unlessEnded(connecting, ending);
  } catch (error) {
    // The connection can still come. Nobody uses it then.
    connecting.then(
      (late) => late.release(),
      () => undefined,
    );
    throw error;
  }
  let failure: Error | undefined;
  // A connection that breaks says so here too. Without a listener that would stop the API.
  const onError = (error: Error) => (failure = error);
  client.on('error', onError);
  try {
    return await unlessEnded(
      Reflect.apply(client.query, client, args) as unknown as Promise<unknown>,
      ending,
    );
  } catch (error) {
    failure ??= error as Error;
    throw error;
  } finally {
    client.off('error', onError);
    // After a failure the pool closes the connection, also when its query still runs.
    client.release(failure);
  }
}

/**
 * The pool, but it throws Unavailable when the fault is the connection and not the query. It does so
 * too for each query that runs, or starts, after the signal is given.
 */
export function watched(pool: pg.Pool, ending?: AbortSignal): Db {
  const query = async (...args: unknown[]): Promise<unknown> => {
    try {
      return await (ending
        ? run(pool, args, ending)
        : (Reflect.apply(pool.query, pool, args) as Promise<unknown>));
    } catch (error) {
      const isQueryFault = error instanceof pg.DatabaseError && !notWorking.test(error.code ?? '');
      throw isQueryFault ? error : new Unavailable('service_unavailable', { cause: error });
    }
  };
  return { query } as Db;
}
