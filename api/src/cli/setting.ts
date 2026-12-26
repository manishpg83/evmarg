// evmarg setting: the contact email address (AC-118).
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { setSetting, type By } from '../db/changes.ts';
import { getSettings } from '../db/lists.ts';
import { BadInput } from '../import/text.ts';
import { changes, runChange, within5Minutes, type ChangeOptions } from './shared.ts';

const part = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const label = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const email = new RegExp(`^${part}(?:\\.${part})*@(?:${label}\\.)+[A-Za-z]{2,63}$`);

async function setContactEmail(client: PoolClient, by: By, address: string) {
  if (!email.test(address) || address.length > 254) {
    throw new BadInput('That is not an email address.');
  }
  const { contactEmail: before } = await getSettings(client);
  await setSetting(client, by, 'contact_email', address);
  return { contactEmail: address, before };
}

export function addSettingCommand(program: Command): void {
  const command = program.command('setting').description('Settings of the site');
  changes(
    command.command('contact-email').description('The address that drivers and networks write to'),
  )
    .argument('<address>', 'a shared address, not that of one person. It is public')
    .action((address: string, options: ChangeOptions) =>
      runChange(
        { command: 'setting contact-email', entity: 'setting', entityId: 'contact_email' },
        options,
        (client, by) => setContactEmail(client, by, address),
        ({ before }) =>
          before === address
            ? [`The contact address was already ${address}. Nothing was changed.`]
            : [
                `The contact address is ${address}. ${within5Minutes}`,
                'Send a test email to it and check that it arrives (AC-118).',
              ],
      ),
    );
}
