// What every maintainer command needs: who runs it, a database, and an exit code for each error.
// The commands in api/src/cli/ use it too.
import { spawnSync } from 'node:child_process';
import { userInfo } from 'node:os';
import type { Pool } from 'pg';
import { CommandError } from '../command.ts';
import { writeAudit, type Entity } from '../db/changes.ts';
import { createPool, inTransaction } from '../db/pool.ts';
import { DataProblem } from '../domain/problems.ts';
import { databaseUrl, SettingError } from '../env.ts';
import { BadInput, printable, tidy } from './text.ts';

/** The Linux account that ops/bin/evmarg-sudo.sh runs the command as. */
const commandAccount = 'evmarg_command';

/**
 * The account that signed in. On the server sudo writes it in SUDO_USER, which the person cannot
 * change. Anywhere else the variable is ignored, because anyone could set it.
 */
export function signedInAccount(
  running: string = userInfo().username,
  sudoUser: string | undefined = process.env.SUDO_USER,
): string | null {
  return running === commandAccount ? sudoUser || null : running;
}

/** A message that starts a line of the system log on the server. Elsewhere it does nothing. */
function systemLog(message: string): void {
  if (process.platform !== 'linux') return;
  spawnSync('logger', ['-t', 'evmarg', '-p', 'auth.notice', '--', message], { stdio: 'ignore' });
}

export interface Attempt {
  /** For the system log, such as "import apply". */
  command: string;
  /** What it would change. Null for a command that only reads: a refusal is then not in the audit log. */
  changes: { entity: Entity; entityId: string; reason: string } | null;
}

/** The staff ID of the person who signed in. Refuses anyone who is not a maintainer (FC-11). */
export async function requireMaintainer(
  pool: Pool,
  { command, changes }: Attempt,
  account: string | null = signedInAccount(),
): Promise<number> {
  const { rows } = await pool.query<{ id: number; allowed: boolean }>(
    `SELECT id, is_maintainer AND disabled_at IS NULL AS allowed FROM staff WHERE os_user = $1`,
    [account],
  );
  const person = rows[0];
  if (person?.allowed) return person.id;

  systemLog(`refused "${command}" for ${printable(account ?? 'an unknown account')}`);
  if (person && changes) {
    const { entity, entityId, reason } = changes;
    try {
      await inTransaction(pool, (client) =>
        writeAudit(client, { staffId: person.id, reason }, entity, entityId, [
          { field: 'refused', oldValue: null, newValue: 'not a maintainer' },
        ]),
      );
    } catch {
      // Such as when another change runs for too long. The person must still hear the true reason.
      systemLog('the refusal above could not be written to the audit log');
    }
  }
  throw new CommandError('notAllowed', 'Your account is not a maintainer. Nothing was changed.');
}

/** The text of --reason. It is kept for good, so it must not name a person. */
export function checkReason(reason: string): string {
  const text = tidy(reason);
  if (text === '') throw new BadInput('Give a reason, such as --reason "Weekly import".');
  if (text !== printable(text, 500)) {
    throw new BadInput('The reason is longer than 500 characters or has a hidden character.');
  }
  return text;
}

/** Turns any error into a message for the maintainer and an exit code. */
export function asCommandError(error: unknown): Error {
  if (error instanceof CommandError || error instanceof SettingError) return error;
  if (error instanceof BadInput) return new CommandError('badInput', error.message);
  if (error instanceof DataProblem) return new CommandError('refused', error.message);
  const { message = '', code = '' } = (error ?? {}) as { message?: string; code?: string };
  const cause = printable(tidy(`${message} ${code}`), 300);
  return new CommandError(
    'systemFailure',
    `The program or the database failed: ${cause || 'unknown cause'}. ` +
      'Look at the data before you try again: a change is saved completely or not at all.',
  );
}

/** Opens the database for one command, and always closes it. */
export async function withDatabase<T>(work: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = createPool(databaseUrl());
  // A connection that breaks in the middle also fails its query, which gives the message. Without
  // this, Node.js would stop first and print its own.
  pool.on('connect', (client) => client.on('error', () => undefined));
  try {
    return await work(pool);
  } catch (error) {
    throw asCommandError(error);
  } finally {
    await pool.end();
  }
}
