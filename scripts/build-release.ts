// Packs a release for the server: release/evmarg-<commit>.tar.gz. Run "npm run build" first.
// Inside are api/ (program, migrations), web/dist/, node_modules/ (API only), ops/, data/geo/ and
// data/places/. The server unpacks it and needs neither npm nor a build.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { posix, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'release');
const stage = resolve(out, 'files');

function fail(message: string): never {
  console.error(`release: ${message}`);
  process.exit(1);
}

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

const app = 'web/src/app';
const read = (name: string): string => readFileSync(resolve(root, app, name), 'utf8');
/** The page files that the router opens, such as "pages/home/Home.vue". */
const pages = Object.values(JSON.parse(read('page-files.json')) as Record<string, string>);

/** The names of files in the router that are wrong. It shows "being built" for them, without an error. */
function pageProblems(): string[] {
  if (pages.length === 0) return [`${app}/page-files.json lists no pages`];
  // Matches a text in quotes or a comment, whichever starts first, so names in comments do not count.
  const tokens = /(['"`])((?:\\.|(?!\1)[^\\])*)\1|\/\/.*|\/\*[\s\S]*?\*\//g;
  const names = [...read('router.ts').matchAll(tokens)]
    .map(([, , text = '']) => text)
    .filter((text) => /^!?\.{1,2}\/\S*(\.vue|\*)$/.test(text));
  const patterns = names.filter((name) => /[!*?{}[\]()]/.test(name));
  if (patterns.length > 0) {
    return patterns.map(
      (name) => `'${name}' in router.ts is not understood. Write the exact name of each page file`,
    );
  }
  const inRouter = names.map((name) => posix.join(app, name));
  const listed = pages.map((path) => posix.join('web/src', path));

  // Windows finds a file whatever the case of its name, and Linux does not. So names are compared
  // with the real ones: on the disk, and in git, which on Windows can keep an old case.
  const onDisk = (path: string): boolean => {
    const parts = path.split('/');
    return parts.every((part, index) => {
      const folder = resolve(root, ...parts.slice(0, index));
      return existsSync(folder) && readdirSync(folder).includes(part);
    });
  };
  const inGit = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', 'web/src');
  const gitFiles = new Set(inGit.split('\0'));
  return [...new Set([...listed, ...inRouter])].flatMap((path) => {
    if (!onDisk(path))
      return [`${path} is missing, or its name differs (also in upper/lower case)`];
    if (!gitFiles.has(path)) return [`${path} is ignored by git, or has another name there`];
    if (!inRouter.includes(path)) return [`${path} is in page-files.json but not in router.ts`];
    return [];
  });
}

/** The contents of all scripts of the website in web/dist. */
function builtScripts(): string[] {
  const dist = resolve(root, 'web/dist');
  return readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(resolve(dist, name), 'utf8'));
}

/**
 * Whether the website answers from the mock API. That API is made with the package msw, which marks
 * its messages with this text. Only "vite build --mode mocks" puts it in a website (web/src/main.ts).
 */
const hasMocks = (scripts: string[]): boolean => scripts.some((code) => code.includes('[MSW]'));

/** The pages that the website in web/dist was built without: an old build, or Vite left them out. */
function pagesNotBuilt(scripts: string[]): string[] {
  // Vite writes the list of import.meta.glob as { "../pages/home/Home.vue": () => import(...) }.
  const built = new Set(
    scripts.flatMap((code) =>
      [...code.matchAll(/(['"`])\.\.\/([^'"`\s]+\.vue)\1\s*:/g)].map(([, , path]) => path),
    ),
  );
  return pages.filter((path) => !built.has(path)).map((path) => posix.join('web/src', path));
}

const problems = pageProblems();
if (problems.length > 0) fail(`page files are wrong:\n  ${problems.join('\n  ')}`);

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
const scripts = builtScripts();
if (hasMocks(scripts)) {
  fail(
    'web/dist was built in mocks mode: it shows made-up data, not the live API. Run: npm run build',
  );
}
const notBuilt = pagesNotBuilt(scripts);
if (notBuilt.length === pages.length) {
  fail(
    'none of the pages was recognised in web/dist, so it is empty, very old, or written in another way.\n' +
      '  First run: npm run build\n' +
      '  If this message stays, Vite now writes its list of pages differently, for example after an\n' +
      '  update. Then correct pagesNotBuilt() in scripts/build-release.ts.',
  );
}
if (notBuilt.length > 0) {
  fail(`web/dist was built without these pages. Run: npm run build\n  ${notBuilt.join('\n  ')}`);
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
