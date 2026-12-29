// Downloads one version of Open Charge Map's public export into memory (AC-120, AC-129). It is only
// used when it is complete: git names every file and folder by a hash of its content, so each one is
// checked against the name it has in the folder above it, up to the root folder. That this root folder
// belongs to the commit, and that the commit is the newest, is GitHub's word.
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { printable } from '../import/text.ts';
import { ExportProblem } from './problem.ts';
import {
  idInName,
  parseJson,
  readFile,
  readReference,
  type ExportFile,
  type Names,
} from './record.ts';

const repository = 'openchargemap/ocm-export';

const second = 1000;
const kilobyte = 1024;
const megabyte = 1024 * kilobyte;

export const defaults = {
  /** Two servers, so that a test can take their place. */
  api: 'https://api.github.com',
  raw: 'https://raw.githubusercontent.com',
  wholeMs: 600 * second,
  requestMs: 20 * second,
  tries: 3,
  firstWaitMs: second,
  longestWaitMs: 30 * second,
  atOnce: 8,
  files: 10_000,
  recordBytes: 64 * kilobyte,
  referenceBytes: 5 * megabyte,
  listBytes: 5 * megabyte,
  allRecordsBytes: 50 * megabyte,
};
export type Settings = typeof defaults;

export interface OcmExport {
  commit: string;
  /** When the commit was made, as an ISO moment in UTC. */
  committedAt: string;
  names: Names;
  files: ExportFile[];
  /** Of the records. */
  bytes: number;
}

interface Entry {
  path: string;
  mode: string;
  sha: string;
  size: number;
}

const isHash = (text: unknown): text is string =>
  typeof text === 'string' && /^[0-9a-f]{40}$/.test(text);

/** The name that git gives to a file or a folder list. */
function gitHash(kind: 'blob' | 'tree', content: Uint8Array): string {
  return createHash('sha1').update(`${kind} ${content.length}\0`).update(content).digest('hex');
}

const megabytes = (bytes: number): string =>
  bytes < megabyte ? `${bytes / kilobyte} KB` : `${bytes / megabyte} MB`;

/** How long to wait before the next try. */
function waitMs(retryAfter: string | null, tried: number, settings: Settings): number {
  const asked =
    retryAfter === null
      ? NaN
      : /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * second
        : Date.parse(retryAfter) - Date.now();
  const ms = Number.isNaN(asked) ? settings.firstWaitMs * 2 ** (tried - 1) : asked;
  return Math.min(settings.longestWaitMs, Math.max(0, ms));
}

async function readBody(response: Response, limit: number, what: string): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let length = 0;
  // Leaving the loop closes the connection.
  for await (const part of response.body ?? []) {
    length += part.length;
    if (length > limit) {
      throw new ExportProblem(`${what} is larger than ${megabytes(limit)}, the most we accept.`);
    }
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** The newest version, or the given commit. Throws ExportProblem when it is not complete. */
export async function fetchExport(
  commit: string | null = null,
  options: Partial<Settings> = {},
): Promise<OcmExport> {
  const settings = { ...defaults, ...options };
  if (commit !== null && !isHash(commit)) throw new ExportProblem('That is not a commit.');

  // One reason ends every request that is still running.
  const stop = new AbortController();
  const minutes = settings.wholeMs / (60 * second);
  const timer = setTimeout(() => {
    stop.abort(new ExportProblem(`The download took longer than ${minutes} minutes.`));
  }, settings.wholeMs);

  const get = async (url: string, limit: number, what: string): Promise<Buffer> => {
    for (let tried = 1; ; tried += 1) {
      let lost: string;
      let retryAfter: string | null = null;
      try {
        const response = await fetch(url, {
          redirect: 'manual',
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(settings.requestMs)]),
        });
        const { status } = response;
        if (status === 200) return await readBody(response, limit, what);
        await response.body?.cancel();
        if (status !== 429 && status < 500) {
          const hint = status === 403 ? '. GitHub allows 60 lists an hour without a key' : '';
          throw new ExportProblem(`GitHub answered ${status} for ${what}${hint}.`);
        }
        lost = `GitHub answered ${status} for ${what}`;
        retryAfter = response.headers.get('retry-after');
      } catch (error) {
        if (stop.signal.aborted) throw stop.signal.reason;
        if (error instanceof ExportProblem) throw error;
        const late = error instanceof DOMException && error.name === 'TimeoutError';
        lost = late
          ? `GitHub took longer than ${settings.requestMs / second} seconds for ${what}`
          : `The connection was lost at ${what}`;
      }
      if (tried >= settings.tries) throw new ExportProblem(`${lost}, ${tried} times.`);
      try {
        await wait(waitMs(retryAfter, tried, settings), undefined, { signal: stop.signal });
      } catch {
        throw stop.signal.reason;
      }
    }
  };

  const getJson = async (path: string, what: string): Promise<unknown> =>
    parseJson(await get(`${settings.api}/repos/${repository}/${path}`, settings.listBytes, what));

  const findCommit = async (): Promise<{ sha: string; tree: string; committedAt: string }> => {
    const answer = await getJson(`commits?sha=${commit ?? 'main'}&per_page=1`, 'the version');
    const [found] = (Array.isArray(answer) ? answer : []) as {
      sha?: unknown;
      commit?: { tree?: { sha?: unknown }; committer?: { date?: unknown } };
    }[];
    const sha = found?.sha;
    const tree = found?.commit?.tree?.sha;
    const date = new Date(String(found?.commit?.committer?.date));
    if (!isHash(sha) || !isHash(tree) || Number.isNaN(date.getTime())) {
      throw new ExportProblem('GitHub gave the version in another form than usual.');
    }
    if (commit !== null && sha !== commit) {
      throw new ExportProblem('GitHub gave another version than the one that was asked for.');
    }
    return { sha, tree, committedAt: date.toISOString() };
  };

  const getFolder = async (sha: string, name: string): Promise<Entry[]> => {
    const what = `the list of ${name}`;
    const answer = (await getJson(`git/trees/${sha}`, what)) as {
      truncated?: unknown;
      tree?: unknown;
    } | null;
    if (answer?.truncated !== false) throw new ExportProblem(`GitHub cut ${what} short.`);
    const entries = (Array.isArray(answer.tree) ? answer.tree : []) as Partial<Entry>[];
    const lines = entries.map((entry) => {
      const { path, mode, sha: hash } = entry ?? {};
      // A zero character or a slash could make another list look like this one.
      const usable =
        typeof path === 'string' &&
        !/[\0/]/.test(path) &&
        typeof mode === 'string' &&
        /^[0-7]{5,6}$/.test(mode) &&
        isHash(hash);
      if (!usable) throw new ExportProblem(`An entry in ${what} has another form than usual.`);
      // GitHub writes 040000 for a folder, and git hashes 40000.
      const start = Buffer.from(`${mode.replace(/^0/, '')} ${path}\0`);
      return Buffer.concat([start, Buffer.from(hash, 'hex')]);
    });
    if (gitHash('tree', Buffer.concat(lines)) !== sha) {
      throw new ExportProblem(`Something is missing or changed in ${what}.`);
    }
    return entries as Entry[];
  };

  const folderIn = (entries: Entry[], name: string): string => {
    const found = entries.find(({ path, mode }) => path === name && /^0?40000$/.test(mode));
    if (!found)
      throw new ExportProblem(`The export has no folder ${name}. Its layout has changed.`);
    return found.sha;
  };

  const getFile = async (sha: string, entry: Entry, path: string, limit: number) => {
    const bytes = await get(`${settings.raw}/${repository}/${sha}/${path}`, limit, path);
    if (gitHash('blob', bytes) !== entry.sha) {
      throw new ExportProblem(`${path} is damaged or incomplete.`);
    }
    return bytes;
  };
  const isFile = ({ mode }: Entry): boolean => mode === '100644' || mode === '100755';

  try {
    const { sha, tree, committedAt } = await findCommit();
    const root = await getFolder(tree, 'the export');
    const data = await getFolder(folderIn(root, 'data'), 'data');
    const india = await getFolder(folderIn(data, 'IN'), 'data/IN');

    if (india.length > settings.files) {
      throw new ExportProblem(`data/IN holds more than ${settings.files} files.`);
    }
    const listed = india.map((entry) => {
      const id = isFile(entry) ? idInName(entry.path) : null;
      if (id === null) {
        // Without its ID we could not tell which held record it belongs to.
        const name = printable(entry.path);
        throw new ExportProblem(`data/IN holds "${name}", which is not the name of a record.`);
      }
      return { id, entry };
    });
    if (new Set(listed.map(({ id }) => id)).size < listed.length) {
      throw new ExportProblem('data/IN names a record twice.');
    }

    const reference = data.find((entry) => entry.path === 'referencedata.json' && isFile(entry));
    if (!reference) throw new ExportProblem('The export has no data/referencedata.json.');
    const names = readReference(
      await getFile(sha, reference, 'data/referencedata.json', settings.referenceBytes),
    );

    const files: ExportFile[] = [];
    let bytes = 0;
    let next = 0;
    const work = async (): Promise<void> => {
      while (!stop.signal.aborted && next < listed.length) {
        const { id, entry } = listed[next++]!;
        const content = await getFile(sha, entry, `data/IN/${entry.path}`, settings.recordBytes);
        bytes += content.length;
        if (bytes > settings.allRecordsBytes) {
          const most = megabytes(settings.allRecordsBytes);
          throw new ExportProblem(`The records are larger than ${most} together.`);
        }
        files.push(readFile(id, content));
      }
    };
    const stopAll = (error: unknown): void => stop.abort(error);
    await Promise.all(Array.from({ length: settings.atOnce }, () => work().catch(stopAll)));
    stop.signal.throwIfAborted();
    files.sort((a, b) => a.id - b.id);
    return { commit: sha, committedAt, names, files, bytes };
  } finally {
    clearTimeout(timer);
  }
}
