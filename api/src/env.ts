import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** A setting is missing or wrong. The message is for a person and never repeats a value. */
export class SettingError extends Error {}

/**
 * Reads .env from the repository root when there is one. Variables that are already set win.
 * A server has no .env: systemd sets the variables there.
 */
export function loadEnv(): void {
  const file = resolve(import.meta.dirname, '../../.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new SettingError(
      `${name} is not set. Copy .env.example to .env and fill it in (README.md, "Set up").`,
    );
  }
  return value;
}

export function databaseUrl(): string {
  return required('DATABASE_URL');
}

/** Tests empty this database, so only a name that ends in _test is accepted. */
export function testDatabaseUrl(): string {
  const url = required('TEST_DATABASE_URL');
  let name: string;
  try {
    name = new URL(url).pathname;
  } catch {
    throw new SettingError('TEST_DATABASE_URL is not a valid address. See .env.example.');
  }
  if (!name.endsWith('_test')) {
    throw new SettingError('TEST_DATABASE_URL must name a database that ends in _test.');
  }
  return url;
}

export function apiPort(): number {
  const text = process.env.API_PORT || '3000';
  const port = Number(text);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SettingError('API_PORT must be a whole number from 1 to 65535.');
  }
  return port;
}
