import pg from 'pg';

/** The database connections of one process. Task T3 owns this folder. */
export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
  });
  // Without this, a connection that breaks while it is idle would stop the whole program.
  pool.on('error', (error) => console.error(`Database connection lost: ${error.message}`));
  return pool;
}
