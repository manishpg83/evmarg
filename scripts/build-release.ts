// Packs a release for the server: release/evmarg-<commit>.tar.gz. Run "npm run build" first.
// Inside are api/ (program, migrations), web/dist/, node_modules/ (API only), ops/, data/geo/ and
// data/places/. The server unpacks it and needs neither npm nor a build.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'release');
const stage = resolve(out, 'files');

function fail(message: string): never {
  console.error(`release: ${message}`);
  process.exit(1);
}

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
if (git('status', '--porcelain') !== '') {
  if (!process.argv.includes('--allow-changes')) {
    fail('there are changes that are not committed, so the commit would not describe the release.');
  }
  console.warn('release: made with uncommitted changes. For a trial only, never for a server.');
}

const needed = ['api/dist', 'api/migrations', 'web/dist'];
for (const path of needed) {
  if (!existsSync(resolve(root, path))) fail(`${path} is missing. Run: npm run build`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const optional = ['ops', 'data/geo', 'data/places'].filter((path) =>
  existsSync(resolve(root, path)),
);
const manifests = ['package.json', 'package-lock.json', '.npmrc'];
const workspaces = ['api/package.json', 'web/package.json', 'e2e/package.json'];
for (const path of [...manifests, ...workspaces, ...needed, ...optional]) {
  cpSync(resolve(root, path), resolve(stage, path), { recursive: true });
}

const run = (command: string, cwd: string): void => {
  const { status } = spawnSync(command, { cwd, stdio: 'inherit', shell: true });
  if (status !== 0) fail(`failed: ${command}`);
};
run('npm ci --omit=dev --workspace api --no-audit', stage);
// The links to the workspaces are not needed, and would not survive packing on every system.
rmSync(resolve(stage, 'node_modules/@evmarg'), { recursive: true, force: true });
rmSync(resolve(stage, 'e2e'), { recursive: true });
writeFileSync(resolve(stage, 'COMMIT'), `${commit}\n`);

run(`tar -czf evmarg-${commit}.tar.gz -C files .`, out);
rmSync(stage, { recursive: true });
console.log(`Wrote release/evmarg-${commit}.tar.gz`);
