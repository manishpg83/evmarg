import pg from 'pg';
import type { Db } from '../db/pool.ts';
import { Unavailable } from './errors.ts';

// PostgreSQL's groups of codes for: connection lost, sign-in refused, no such database, no room for
// another connection, and stopped by its administrator or by our time limit.
const notWorking = /^(08|28|3D|53|57)/;

/** The pool, but it throws Unavailable when the fault is the connection and not the query. */
export function watched(pool: pg.Pool): Db {
  const query = async (...args: unknown[]): Promise<unknown> => {
    try {
      return await (Reflect.apply(pool.query, pool, args) as Promise<unknown>);
    } catch (error) {
      const isQueryFault = error instanceof pg.DatabaseError && !notWorking.test(error.code ?? '');
      throw isQueryFault ? error : new Unavailable('service_unavailable', { cause: error });
    }
  };
  return { query } as Db;
}
