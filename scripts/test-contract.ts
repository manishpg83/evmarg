// Runs the tests that compare the API's answers with the contract (*.contract.test.ts).
import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
if (globSync('api/src/**/*.contract.test.ts', { cwd: root }).length === 0) {
  console.error(
    'NOT BUILT YET: the contract is valid, but no test compares the API with it. Task T10 adds api/src/http/*.contract.test.ts.',
  );
  process.exit(1);
}
const vitest = resolve(root, 'node_modules/vitest/vitest.mjs');
const run = spawnSync(process.execPath, [vitest, 'run', '--project', 'contract'], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
