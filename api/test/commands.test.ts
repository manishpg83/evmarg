import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

// Empty values win over a .env file, so these tests never reach a real database.
const env = { ...process.env, DATABASE_URL: '', TEST_DATABASE_URL: '' };

function run(file: string, ...args: string[]) {
  const path = resolve(import.meta.dirname, '../src', file);
  return spawnSync(process.execPath, [path, ...args], { encoding: 'utf8', env });
}

test('evmarg --help lists the commands and exits with 0', () => {
  const { status, stdout } = run('evmarg.ts', '--help');
  expect(status).toBe(0);
  expect(stdout).toContain('launch-check');
  expect(stdout).toContain('import');
});

test('an unknown command is bad input', () => {
  expect(run('evmarg.ts', 'nonsense').status).toBe(2);
});

test('a command without its database fails and says which variable is missing', () => {
  const { status, stdout, stderr } = run('evmarg.ts', 'recheck', 'list', '--csv');
  expect([status, stdout]).toEqual([4, '']);
  expect(stderr).toContain('DATABASE_URL is not set');
  expect(stderr).not.toContain('    at ');
});

test.each([
  ['server.ts', [], 'DATABASE_URL is not set'],
  ['migrate.ts', ['up'], 'DATABASE_URL is not set'],
  ['migrate.ts', ['test'], 'TEST_DATABASE_URL is not set'],
])('%s %s says which variable is missing', (file, args, message) => {
  const { status, stderr } = run(file, ...args);
  expect(status).toBe(1);
  expect(stderr).toContain(message);
  expect(stderr).not.toContain('    at ');
});

// The server starts everything through /srv/evmarg/current, a link to the release (architecture, 8).
test.each([
  ['server.ts', [], 1, 'DATABASE_URL is not set'],
  ['migrate.ts', ['up'], 1, 'DATABASE_URL is not set'],
  ['evmarg.ts', ['recheck', 'list'], 4, 'DATABASE_URL is not set'],
  ['db/seed-reference.ts', [], 1, 'Nothing was loaded'],
])('%s %s also runs through a link to its folder', (file, args, code, message) => {
  const folder = mkdtempSync(join(tmpdir(), 'evmarg-link-'));
  const link = join(folder, 'current');
  // Windows allows a junction without special rights. Other systems ignore the type.
  symlinkSync(resolve(import.meta.dirname, '..'), link, 'junction');
  onTestFinished(() => {
    unlinkSync(link);
    rmSync(folder, { recursive: true });
  });
  const { status, stderr } = run(join(link, 'src', file), ...args);
  expect(stderr).toContain(message);
  expect(status).toBe(code);
});
