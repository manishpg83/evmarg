import { execFile, execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// Each test runs the real script in a small repository of its own, with the router and the pages of
// this one. The packages there have no dependencies, so npm downloads nothing.
const root = resolve(import.meta.dirname, '../..');
const networks = 'web/src/pages/networks/Networks.vue';
let copy: string;

// git and npm start many times here, which is slow on a busy computer.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const at = (path: string): string => resolve(copy, path);
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: copy, encoding: 'utf8' });
const write = (path: string, text: string): void => {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text);
};
const edit = (path: string, from: string, to: string): void => {
  const before = readFileSync(at(path), 'utf8');
  expect(before).toContain(from);
  writeFileSync(at(path), before.replace(from, to));
};
const commit = (): void => {
  git('add', '--all');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Test');
};
const build = (): { status: number | null; output: string } => {
  const { status, stdout, stderr } = spawnSync('node', ['scripts/build-release.ts'], {
    cwd: copy,
    encoding: 'utf8',
  });
  return { status, output: stdout + stderr };
};
/** What Vite makes of the list in router.ts, for these pages. */
const buildWebsite = (pages: string[]): void => {
  const entries = pages.map((path) => `"../${path}":()=>J(()=>import(\`./Page.js\`),[])`);
  write('web/dist/assets/index.js', `so=Object.assign({${entries.join()}})`);
};
/** Builds the website of this repository with the real Vite, into the copy. */
const buildRealWebsite = async (...options: string[]): Promise<void> => {
  const vite = createRequire(resolve(root, 'web/package.json')).resolve('vite/package.json');
  const program = resolve(dirname(vite), 'bin/vite.js');
  const folders = [resolve(root, 'web'), '--outDir', at('web/dist'), '--emptyOutDir'];
  await promisify(execFile)('node', [program, 'build', ...folders, ...options], {
    cwd: root,
    // Vitest sets it to "test", and "npm run build" does not.
    env: { ...process.env, NODE_ENV: 'production' },
  });
};
const pagesInList = (): string[] =>
  Object.values(JSON.parse(readFileSync(at('web/src/app/page-files.json'), 'utf8')) as object);
const expectRefused = (path: string, reason = ''): void => {
  const { status, output } = build();
  expect(output).toContain(path);
  expect(output).toContain(reason);
  expect(status).toBe(1);
  expect(readdirSync(copy)).not.toContain('release');
};

beforeEach(() => {
  copy = mkdtempSync(resolve(tmpdir(), 'evmarg-release-'));
  for (const path of [
    'scripts/build-release.ts',
    'web/src/app/router.ts',
    'web/src/app/page-files.json',
    'web/src/app/NotBuilt.vue',
    'web/src/app/NotFound.vue',
    'web/src/pages',
  ]) {
    cpSync(resolve(root, path), at(path), { recursive: true });
  }
  const workspaces = ['api', 'web', 'e2e'];
  const packages: Record<string, object> = { '': { name: 'test', workspaces } };
  for (const name of workspaces) {
    write(`${name}/package.json`, JSON.stringify({ name: `@evmarg/${name}`, version: '0.0.0' }));
    packages[name] = { name: `@evmarg/${name}`, version: '0.0.0' };
    packages[`node_modules/@evmarg/${name}`] = { resolved: name, link: true };
  }
  write(
    'package.json',
    JSON.stringify({ name: 'test', private: true, type: 'module', workspaces }),
  );
  write('package-lock.json', JSON.stringify({ name: 'test', lockfileVersion: 3, packages }));
  write('.npmrc', 'offline=true\n');
  write('.gitignore', 'release/\nweb/dist/\n');
  for (const path of ['api/dist/server.js', 'api/migrations/1.sql', 'web/dist/index.html']) {
    write(path, '');
  }
  buildWebsite(pagesInList());
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  git('config', 'commit.gpgsign', 'false');
  commit();
});
afterEach(() => rmSync(copy, { recursive: true, force: true, maxRetries: 5 }));

test('a release is packed when every page of the router is there', () => {
  const { status, output } = build();
  expect(output).toContain('Wrote release/evmarg-');
  expect(status).toBe(0);
});

test('a missing page is named, whether or not that is committed', () => {
  rmSync(at(networks));
  expectRefused(networks);
  commit();
  expectRefused(networks);
});

test('a page with another name is named', () => {
  renameSync(at(networks), at('web/src/pages/networks/NetworkList.vue'));
  commit();
  expectRefused(networks);
});

test('a file or folder that differs only in upper and lower case is refused', () => {
  renameSync(at(networks), at('web/src/pages/networks/networks.vue'));
  expectRefused(networks);
  renameSync(at('web/src/pages/networks/networks.vue'), at(networks));
  renameSync(at('web/src/pages/networks'), at('web/src/pages/Networks'));
  expectRefused(networks);
});

test('a name with another case in git is refused, though the disk has the right one', () => {
  // What Windows leaves when a file is renamed in case only: git goes on with the old name.
  git('config', 'core.ignorecase', 'true');
  git('mv', '-f', networks, 'web/src/pages/networks/networks.vue');
  commit();
  renameSync(at('web/src/pages/networks/networks.vue'), at(networks));
  expectRefused(networks);
});

test('a page added to the router later is checked too', () => {
  const added = 'pages/help/Help.vue';
  edit('web/src/app/page-files.json', '{', `{ "help": "${added}",`);
  edit('web/src/app/router.ts', "  '../pages/home/Home.vue',", `$&\n  '../${added}',`);
  commit();
  expectRefused(`web/src/${added}`);
  write(`web/src/${added}`, '<template><p /></template>');
  commit();
  expectRefused(`web/src/${added}`, 'web/dist was built without these pages. Run: npm run build');
  buildWebsite(pagesInList());
  const { status, output } = build();
  expect(output).not.toContain(added);
  expect(status).toBe(0);
});

test('a website that was built without a page is refused, and the last release is kept', () => {
  buildWebsite(pagesInList().filter((path) => !networks.endsWith(path)));
  // The names in page-files.json are in the website too, and do not show that the page is.
  write('web/dist/assets/names.js', `ua={networks:\`pages/networks/Networks.vue\`}`);
  write('release/last.tar.gz', '');
  const { status, output } = build();
  expect(output).toContain('web/dist was built without these pages. Run: npm run build');
  expect(output).toContain(networks);
  expect(output).not.toContain('Home.vue');
  expect(status).toBe(1);
  expect(readdirSync(at('release'))).toEqual(['last.tar.gz']);
});

// These two build the whole website, which took half a minute on a busy computer.
test(
  'a website that the real Vite built in mocks mode is refused',
  { timeout: 300_000 },
  async () => {
    await buildRealWebsite('--mode', 'mocks');
    expectRefused('web/dist was built in mocks mode', 'Run: npm run build');
  },
);

test('a website that the real Vite built is packed', { timeout: 300_000 }, async () => {
  await buildRealWebsite();
  const { status, output } = build();
  expect(output).toContain('Wrote release/evmarg-');
  expect(status).toBe(0);
});

test('when no page is recognised in the website, the message says what to do', () => {
  // The names are there, but not in the form that the script knows.
  const entries = pagesInList().map((path) => `["../${path}",()=>import(\`./Page.js\`)]`);
  write('web/dist/assets/index.js', `so=new Map([${entries.join()}])`);
  expectRefused('none of the pages was recognised in web/dist', 'correct pagesNotBuilt()');
  rmSync(at('web/dist/assets'), { recursive: true });
  expectRefused('none of the pages was recognised in web/dist', 'First run: npm run build');
});

test('a page that Vite is not told about is refused, because the router would not find it', () => {
  edit(
    'web/src/app/router.ts',
    "  '../pages/networks/Networks.vue',",
    "  // '../pages/networks/Networks.vue',",
  );
  commit();
  expectRefused(networks);
});

test('a page in a block comment, or in a comment after another page, is refused', () => {
  const entry = "  '../pages/networks/Networks.vue',";
  edit('web/src/app/router.ts', entry, `  /* ${entry.trim()} */`);
  commit();
  expectRefused(networks, 'not in router.ts');
  edit('web/src/app/router.ts', `  /* ${entry.trim()} */`, `  // ${entry.trim()}`);
  edit('web/src/app/router.ts', `,\n  // ${entry.trim()}`, `, // ${entry.trim()}`);
  commit();
  expectRefused(networks, 'not in router.ts');
});

test('a pattern in the router is refused as a pattern, not as a missing file', () => {
  const entry = "  '../pages/networks/Networks.vue',";
  const except = '!../pages/networks/Networks.vue';
  edit('web/src/app/router.ts', entry, `${entry}\n  '${except}',`);
  commit();
  expectRefused(`'${except}' in router.ts is not understood`);
  edit('web/src/app/router.ts', `'${except}'`, "'../pages/*/*.vue'");
  commit();
  expectRefused("'../pages/*/*.vue' in router.ts is not understood");
});

test('a page that git ignores is refused, because a build from git would not have it', () => {
  git('rm', '-q', '--cached', networks);
  appendFileSync(at('.gitignore'), `${networks}\n`);
  commit();
  expectRefused(networks);
});
