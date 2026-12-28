// Entry point 1: the HTTP API. Routes belong in http/.
import { createPool } from './db/pool.ts';
import { apiPort, databaseUrl, loadEnv, SettingError } from './env.ts';
import { buildApp } from './http/index.ts';
import { stopTimes } from './http/stop.ts';

async function main(): Promise<void> {
  loadEnv();
  const port = apiPort();
  // Below the 30 s that nginx waits, so that a slow query gives the 503 of the contract. Only here:
  // imports, migrations and maintainer commands may need longer. The second limit is for a database
  // that does not respond. The time between them is for a busy server, where PostgreSQL's own answer
  // can come late.
  const pool = createPool(databaseUrl(), { queryLimitMs: 5_000, answerLimitMs: 6_000 });
  const app = buildApp({ pool });

  const stop = async (): Promise<void> => {
    // A total that is being saved can hold the pool for 6 s more. app.close() has reported it by then.
    setTimeout(() => process.exit(), stopTimes.process).unref();
    await app.close();
    await pool.end();
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());

  // Only this computer can connect. nginx passes on requests from outside.
  await app.listen({ host: '127.0.0.1', port });
}

main().catch((error: unknown) => {
  console.error(error instanceof SettingError ? `API not started. ${error.message}` : error);
  process.exit(1);
});
