// npm run db:seed:reference. Loads the invented test data of data/reference/ into DATABASE_URL.
import { DataProblem } from '../domain/problems.ts';
import { databaseUrl, loadEnv, SettingError } from '../env.ts';
import { createPool } from './pool.ts';
import { loadReference } from './reference.ts';

try {
  loadEnv();
  // Also checked where the data is loaded. Here it comes before any connection is made.
  if (process.env.NODE_ENV === 'production') {
    throw new DataProblem('Reference data is never loaded in production.');
  }
  const pool = createPool(databaseUrl());
  try {
    await loadReference(pool);
  } finally {
    await pool.end();
  }
  console.log('Loaded the reference data. It is invented and for tests only.');
} catch (error) {
  const known = error instanceof DataProblem || error instanceof SettingError;
  console.error(known ? `${error.message} Nothing was loaded.` : error);
  if (!known) console.error('Nothing was loaded.');
  process.exitCode = 1;
}
