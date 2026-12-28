// What the commands in this folder share: options, checks of typed text, and how a command runs.
import { InvalidArgumentError, Option, type Command } from 'commander';
import type { Pool, PoolClient } from 'pg';
import { CommandError } from '../command.ts';
import { isStillMaintainer, type By, type Entity, type Reassigned } from '../db/changes.ts';
import { inTransaction } from '../db/pool.ts';
import { dateInIndia, isDate } from '../domain/dates.ts';
import {
  checkReason,
  requireMaintainer,
  signedInAccount,
  withDatabase,
  type Attempt,
} from '../import/maintainer.ts';
import { BadInput, printable, textProblem, tidy } from '../import/text.ts';

export interface ReadOptions {
  json?: true;
}
export interface ChangeOptions extends ReadOptions {
  reason: string;
}

/** Turns a check into one that Commander shows with the name of the option, with exit code 2. */
function parser<T>(check: (text: string) => T): (text: string) => T {
  return (text) => {
    try {
      return check(text);
    } catch (error) {
      if (error instanceof BadInput) throw new InvalidArgumentError(error.message);
      throw error;
    }
  };
}

export const reason = parser(checkReason);

/** The slug of an area or network, or the code of a source. */
export const slug = parser((text) => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(text) || text.length > 60) {
    throw new BadInput('It has small letters, digits and single hyphens, such as test-city.');
  }
  return text;
});

export const stationId = parser((text) => {
  const id = text.toUpperCase();
  if (!/^[A-Z0-9-]{1,20}$/.test(id)) throw new BadInput('A station ID looks like GJ0001.');
  return id;
});

export const date = parser((text) => {
  if (!isDate(text)) throw new BadInput('Write a real date as year, month, day: 2026-01-31.');
  return text;
});

export const pastDate = parser((text) => {
  if (date(text) > dateInIndia()) throw new BadInput('It cannot be in the future.');
  return text;
});

export const wholeNumber = parser((text) => {
  if (!/^\d{1,6}$/.test(text)) throw new BadInput('Write a whole number.');
  return Number(text);
});

/** One line of text that people will read. */
export const words = (limit: number): ((text: string) => string) =>
  parser((text) => {
    const line = tidy(text);
    if (line === '') throw new BadInput('It is empty.');
    const problem = textProblem(line, limit);
    if (problem) throw new BadInput(`It ${problem}.`);
    return line;
  });

export function checkWebAddress(text: string): string {
  const allowed = /^https?:\/\/(?:[A-Za-z0-9\-._~:/?#@!$&'()*+,;=]|%[0-9A-Fa-f]{2})+$/;
  const url = allowed.test(text) && text.length <= 300 && URL.canParse(text) ? new URL(text) : null;
  if (!url || !url.hostname.includes('.') || url.username !== '' || url.password !== '') {
    throw new BadInput('Write the whole address, such as https://network.example.');
  }
  return text;
}
export const webAddress = parser(checkWebAddress);

/** A name from the database on a maintainer's screen. */
export const shownName = (name: string): string => printable(name, 150);

/** Every changing command has --reason, and every command has --json (architecture, section 6). */
export const changes = (command: Command): Command =>
  command
    .requiredOption('--reason <text>', 'why, for the history. Do not name a person', reason)
    .option('--json', 'print the answer as JSON');

export const reads = (command: Command): Command =>
  command.option('--json', 'print the answer as JSON');

export const csvOption = (): Option =>
  new Option('--csv', 'print a file for a spreadsheet').conflicts('json');

/**
 * Prints the answer of a command. Once a change is saved, trouble with printing must not look like a
 * failed change.
 */
export function show(text: string, saved: boolean): Promise<void> {
  return new Promise((done, fail) => {
    let ended = false;
    const end = (error?: NodeJS.ErrnoException | null): void => {
      if (ended) return;
      ended = true;
      // After an error it stays, because the stream reports the same error once more.
      if (!error) process.stdout.off('error', end);
      if (error && saved) {
        console.error(
          'The command did its work, but its answer could not be shown. Do not run it again ' +
            'before you look at the data.',
        );
      } else if (error && error.code !== 'EPIPE') {
        // EPIPE only means that the reader had enough, as "| head" does.
        const cause = printable(error.code ?? 'unknown cause');
        fail(
          new CommandError('systemFailure', `The answer could not be shown completely (${cause}).`),
        );
        return;
      }
      done();
    };
    process.stdout.on('error', end);
    try {
      process.stdout.write(text, end);
    } catch (error) {
      end(error as NodeJS.ErrnoException);
    }
  });
}

const asJson = (result: unknown): string => `${JSON.stringify(result)}\n`;
const asLines = (lines: string[]): string => `${lines.join('\n')}\n`;

export interface Change {
  /** For the system log, such as "station hide". */
  command: string;
  entity: Entity;
  /** For the audit log when somebody is refused. */
  entityId: string;
}

class LostRight extends Error {}

/**
 * inTransaction for a person that requireMaintainer let in. Somebody who lost the right since then,
 * while the command read its file or waited for its turn, is refused too.
 */
export async function inMaintainerTransaction<T>(
  pool: Pool,
  attempt: Attempt,
  staffId: number,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  try {
    return await inTransaction(pool, async (client) => {
      if (!(await isStillMaintainer(client, staffId, signedInAccount()))) throw new LostRight();
      return work(client);
    });
  } catch (error) {
    if (!(error instanceof LostRight)) throw error;
    // This refuses again, and writes it to the logs.
    await requireMaintainer(pool, attempt);
    throw new CommandError(
      'notAllowed',
      'Your right as a maintainer changed while the command waited. Nothing was changed.',
    );
  }
}

/**
 * Runs a changing command: all of it is saved, or nothing. The result is printed. A command that reads
 * a file does that in "prepare": after the person is known, and before others have to wait for it.
 */
export async function runChange<T>(
  { command, ...target }: Change,
  options: ChangeOptions,
  work: (client: PoolClient, by: By) => Promise<T>,
  lines: (result: T) => string[],
  prepare?: () => Promise<void>,
): Promise<void> {
  const { reason: why, json } = options;
  const result = await withDatabase(async (pool) => {
    const attempt: Attempt = { command, changes: { ...target, reason: why } };
    const staffId = await requireMaintainer(pool, attempt);
    await prepare?.();
    return inMaintainerTransaction(pool, attempt, staffId, (client) =>
      work(client, { staffId, reason: why }),
    );
  });
  await show(json ? asJson(result) : asLines(lines(result)), true);
}

/** Runs a command that only reads. The database itself refuses to write in this transaction. */
export async function runRead<T>(
  command: string,
  { json }: ReadOptions,
  work: (client: PoolClient, today: string) => Promise<T>,
  text: (result: T) => string[] | string,
): Promise<T> {
  const result = await withDatabase(async (pool) => {
    await requireMaintainer(pool, { command, changes: null });
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const found = await work(client, dateInIndia());
      await client.query('COMMIT');
      return found;
    } finally {
      // The program ends now, so a connection with an open transaction is simply closed.
      client.release(true);
    }
  });
  const answer = json ? '' : text(result);
  await show(json ? asJson(result) : typeof answer === 'string' ? answer : asLines(answer), false);
  return result;
}

export const within5Minutes = 'Drivers see the change within 5 minutes.';

/** What became of the stations when areas changed (BR-19). */
export function reassignedLines({ moved, outside, returned }: Reassigned): string[] {
  return [
    ...moved.map(({ station, from, to }) => `Station ${station} moved from ${from} to ${to}.`),
    ...returned.map((station) => `Station ${station} is in an area again.`),
    ...(outside.length > 0
      ? [`In no area, so drivers do not see them: ${outside.join(', ')}.`]
      : []),
  ];
}
