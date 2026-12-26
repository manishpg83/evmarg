// evmarg staff: the codes of collectors and reviewers, and who is a maintainer.
// No name or code goes into the audit log, not even as the ID, because after 24 months nothing there
// may name a person (requirements, section 7).
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { writeAudit, type By } from '../db/changes.ts';
import { DataProblem } from '../domain/problems.ts';
import { BadInput } from '../import/text.ts';
import { changes, runChange, words, type ChangeOptions } from './shared.ts';

interface Person {
  id: number;
  name: string;
  account: string | null;
  isMaintainer: boolean;
  disabled: boolean;
}

const personColumns = `id, name, os_user AS account, is_maintainer AS "isMaintainer",
  disabled_at IS NOT NULL AS disabled`;

async function findPerson(client: PoolClient, code: string): Promise<Person | null> {
  const { rows } = await client.query<Person>(
    `SELECT ${personColumns} FROM staff WHERE code = $1`,
    [code],
  );
  return rows[0] ?? null;
}

/** A code without a hyphen, such as C1, can also be printed on a charger (data/templates/README.md). */
function staffCode(text: string): string {
  const code = text.toUpperCase();
  if (!/^[A-Z][A-Z0-9]*(-[A-Z0-9]+)+$/.test(code) || code.length > 20) {
    throw new BadInput('A staff code has letters, a hyphen and a number, such as EV-C1.');
  }
  return code;
}

interface AddOptions extends ChangeOptions {
  name: string;
  maintainer?: true;
  account?: string;
}

const right = (isMaintainer: boolean): string => (isMaintainer ? 'maintainer' : 'not a maintainer');

async function addPerson(client: PoolClient, by: By, code: string, options: AddOptions) {
  const { name, maintainer = false, account = null } = options;
  if (maintainer !== (account !== null)) {
    throw new BadInput(
      'A maintainer needs --maintainer and --account, with the name that they sign in to the ' +
        'server with. Nobody else has an account.',
    );
  }
  const held = await findPerson(client, code);
  if (held && !held.disabled) {
    throw new DataProblem(
      `The code ${code} is already in use. To change the rights of this person, disable the code ` +
        'and add it again.',
    );
  }
  // Old checks point to the code, so it stays with one person for ever.
  if (held && held.name.toLowerCase() !== name.toLowerCase()) {
    throw new DataProblem(`The code ${code} belonged to another person. Choose a new one.`);
  }
  if (account !== null) {
    const { rows } = await client.query<{ code: string }>(
      'SELECT code FROM staff WHERE os_user = $1 AND code <> $2',
      [account, code],
    );
    if (rows[0]) throw new DataProblem(`The account ${account} belongs to ${rows[0].code}.`);
  }
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO staff (code, name, os_user, is_maintainer) VALUES ($1, $2, $3, $4)
     ON CONFLICT (code) DO UPDATE SET name = excluded.name, os_user = excluded.os_user,
       is_maintainer = excluded.is_maintainer, disabled_at = NULL
     RETURNING id`,
    [code, name, account, maintainer],
  );
  await writeAudit(client, by, 'staff', String(rows[0]!.id), [
    { field: held ? 'addedBack' : 'added', oldValue: null, newValue: right(maintainer) },
  ]);
  return { code, addedBack: held !== null, isMaintainer: maintainer };
}

async function disablePerson(client: PoolClient, by: By, code: string) {
  const held = await findPerson(client, code);
  if (!held) throw new DataProblem(`There is nobody with the code ${code}.`);
  if (held.disabled) return { code, changed: false, wasMaintainer: held.isMaintainer };
  if (held.isMaintainer && held.account !== null) {
    const { rowCount } = await client.query(
      `SELECT 1 FROM staff
       WHERE is_maintainer AND disabled_at IS NULL AND os_user IS NOT NULL AND id <> $1`,
      [held.id],
    );
    if (!rowCount) {
      throw new DataProblem(
        'This is the only maintainer. Add another one first, or nobody can use these commands.',
      );
    }
  }
  await client.query('UPDATE staff SET disabled_at = now() WHERE id = $1', [held.id]);
  await writeAudit(client, by, 'staff', String(held.id), [
    { field: 'disabled', oldValue: right(held.isMaintainer), newValue: 'disabled' },
  ]);
  return { code, changed: true, wasMaintainer: held.isMaintainer };
}

export function addStaffCommand(program: Command): void {
  const command = program.command('staff').description('Staff codes and the right of a maintainer');
  const target = { entity: 'staff', entityId: 'any' } as const;
  changes(command.command('add').description('Add a person, or add somebody back'))
    .argument('<code>', 'such as EV-C1 for a collector')
    .requiredOption('--name <text>', 'the name of the person', words(100))
    .option('--maintainer', 'may use these commands')
    .option('--account <name>', 'account on the server, for a maintainer only', words(64))
    .action((code: string, options: AddOptions) =>
      runChange(
        { command: 'staff add', ...target },
        options,
        (client, by) => addPerson(client, by, staffCode(code), options),
        ({ code: saved, addedBack, isMaintainer }) => [
          `${addedBack ? 'Added back' : 'Added'} ${saved}, ${right(isMaintainer)}.`,
          isMaintainer
            ? 'The account must also be in the group evmarg-maintainers on the server.'
            : 'Type the same code under staff_code in the Lists tab of the sheet.',
        ],
      ),
    );
  changes(command.command('disable').description('Take away the rights of somebody who left'))
    .argument('<code>', 'staff code')
    .action((code: string, options: ChangeOptions) =>
      runChange(
        { command: 'staff disable', ...target },
        options,
        (client, by) => disablePerson(client, by, staffCode(code)),
        ({ code: saved, changed, wasMaintainer }) => {
          if (!changed) return [`${saved} was already disabled. Nothing was changed.`];
          const lines = [
            `${saved} is disabled. Checks made until today stay valid.`,
            'Also stop sharing the sheet and the photos with this person.',
          ];
          if (wasMaintainer) lines.push('And close the account on the server.');
          return lines;
        },
      ),
    );
}
