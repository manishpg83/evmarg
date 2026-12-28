// evmarg network: names, spellings and public contacts of networks (BR-17, AC-114).
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { mapSpelling, networkForSpelling, writeAudit, type By } from '../db/changes.ts';
import { DataProblem } from '../domain/problems.ts';
import type { Change } from '../domain/records.ts';
import { networkKey } from '../domain/text.ts';
import { networkNotKnown } from '../import/columns.ts';
import { BadInput, tidy } from '../import/text.ts';
import {
  changes,
  checkWebAddress,
  pastDate,
  runChange,
  shownName,
  within5Minutes,
  words,
  type ChangeOptions,
} from './shared.ts';

interface Network {
  id: number;
  slug: string;
  name: string;
}

/** By its slug or by any of its spellings. */
async function findNetwork(client: PoolClient, text: string): Promise<Network> {
  const { rows } = await client.query<Network>(
    `SELECT n.id, n.slug, n.name FROM network n
     WHERE n.slug = $1
       OR n.id = (SELECT network_id FROM network_alias WHERE spelling = $2)
     ORDER BY n.slug = $1 DESC LIMIT 1`,
    [text, networkKey(text)],
  );
  if (!rows[0]) throw new DataProblem(`There is no network "${text}".`);
  return rows[0];
}

/** The network that a spelling means now, or null. */
async function meaning(client: PoolClient, spelling: string): Promise<Network | null> {
  const { rows } = await client.query<Network>(
    `SELECT n.id, n.slug, n.name FROM network n JOIN network_alias a ON a.network_id = n.id
     WHERE a.spelling = $1`,
    [networkKey(spelling)],
  );
  return rows[0] ?? null;
}

/** These words mean that there is no name (AC-52). */
function refuseNotKnown(name: string): void {
  if ([networkKey(networkNotKnown), 'not known', 'unknown'].includes(networkKey(name))) {
    throw new DataProblem(`"${name}" means that the network is not known. It is not a name.`);
  }
}

async function addNetwork(client: PoolClient, by: By, name: string) {
  refuseNotKnown(name);
  const held = await meaning(client, name);
  if (held)
    throw new DataProblem(
      `"${name}" already means the network ${shownName(held.name)} (${held.slug}).`,
    );
  const { slug } = await networkForSpelling(client, by, name);
  return { network: slug, name };
}

async function renameNetwork(client: PoolClient, by: By, network: string, name: string) {
  refuseNotKnown(name);
  const held = await findNetwork(client, network);
  const other = await meaning(client, name);
  if (other && other.id !== held.id) {
    throw new DataProblem(
      `"${name}" already means the network ${shownName(other.name)} (${other.slug}). To make them one ` +
        `network, use: evmarg network alias ${held.slug} "${shownName(other.name)}"`,
    );
  }
  if (held.name !== name) {
    await client.query('UPDATE network SET name = $2 WHERE id = $1', [held.id, name]);
    const changed: Change[] = [{ field: 'name', oldValue: held.name, newValue: name }];
    await writeAudit(client, by, 'network', held.slug, changed);
  }
  // Otherwise a sheet with the new name would make a second network.
  if (!other) await mapSpelling(client, by, name, held.slug);
  return { network: held.slug, from: held.name, to: name };
}

async function addSpelling(client: PoolClient, by: By, network: string, spelling: string) {
  refuseNotKnown(spelling);
  const held = await findNetwork(client, network);
  const old = await meaning(client, spelling);
  const moved = await mapSpelling(client, by, spelling, held.slug);
  const { rowCount } = await client.query('SELECT 1 FROM network WHERE id = $1', [old?.id ?? null]);
  return {
    network: held.slug,
    name: held.name,
    spelling,
    changed: old?.id !== held.id,
    moved,
    /** It meant this network before, which is still there. */
    kept: rowCount && old && old.id !== held.id ? { network: old.slug, name: old.name } : null,
  };
}

function spellingLines(result: Awaited<ReturnType<typeof addSpelling>>): string[] {
  const { network, name, spelling, changed, moved, kept } = result;
  if (!changed)
    return [`"${spelling}" already means ${shownName(name)} (${network}). Nothing was changed.`];
  const lines = [`"${spelling}" now means ${shownName(name)} (${network}).`];
  if (moved.length > 0)
    lines.push(`Stations that moved to it: ${moved.join(', ')}.`, within5Minutes);
  if (kept) {
    lines.push(
      `The network ${shownName(kept.name)} (${kept.network}) stays, because it has other spellings, stations ` +
        'or a contact.',
    );
  }
  return lines;
}

type Kind = 'phone' | 'website';

interface Contact {
  value: string;
  source: 'sign' | 'network_in_writing';
  seenOn: string;
  evidence: string | null;
}

/** As printed on the sign. A short number such as 1912 is possible too. */
function phoneNumber(text: string): string {
  const number = tidy(text);
  const digits = number.replace(/\D/g, '').length;
  if (!/^\+?\d[\d ()-]*$/.test(number) || digits < 3 || digits > 15) {
    throw new BadInput(
      'A phone number has only digits, spaces, hyphens, brackets and a + in front.',
    );
  }
  return number;
}

const contactFields = (kind: Kind, contact: Contact | null) => ({
  [kind]: contact?.value ?? null,
  [`${kind} source`]: contact?.source ?? null,
  [`${kind} seen on`]: contact?.seenOn ?? null,
  [`${kind} evidence`]: contact?.evidence ?? null,
});

async function setContact(
  client: PoolClient,
  by: By,
  network: string,
  kind: Kind,
  contact: Contact | null,
) {
  const { id, slug, name } = await findNetwork(client, network);
  const { rows } = await client.query<Contact>(
    `SELECT value, seen_source AS source, seen_on AS "seenOn", evidence_ref AS evidence
     FROM network_contact WHERE network_id = $1 AND kind = $2`,
    [id, kind],
  );
  const held = rows[0] ?? null;
  if (!contact) {
    if (!held) throw new DataProblem(`We hold no ${kind} for ${shownName(name)}.`);
    await client.query('DELETE FROM network_contact WHERE network_id = $1 AND kind = $2', [
      id,
      kind,
    ]);
  } else {
    // BR-17: the details that were seen last are used.
    if (held && contact.seenOn < held.seenOn) {
      throw new DataProblem(
        `We hold a ${kind} of ${shownName(name)} that was seen later, on ${held.seenOn}. ` +
          'If that one is wrong, take it away first with --remove.',
      );
    }
    await client.query(
      `INSERT INTO network_contact (network_id, kind, value, seen_source, seen_on, evidence_ref)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (network_id, kind) DO UPDATE SET value = excluded.value,
         seen_source = excluded.seen_source, seen_on = excluded.seen_on,
         evidence_ref = excluded.evidence_ref`,
      [id, kind, contact.value, contact.source, contact.seenOn, contact.evidence],
    );
  }
  const before = contactFields(kind, held);
  const changed: Change[] = Object.entries(contactFields(kind, contact))
    .map(([field, newValue]) => ({ field, oldValue: before[field] ?? null, newValue }))
    .filter(({ oldValue, newValue }) => oldValue !== newValue);
  await writeAudit(client, by, 'network', slug, changed);
  return { network: slug, name, kind, contact, changed: changed.length > 0 };
}

function contactLines(result: Awaited<ReturnType<typeof setContact>>): string[] {
  const { kind, contact, changed } = result;
  const name = shownName(result.name);
  if (!contact) return [`The ${kind} of ${name} was removed. ${within5Minutes}`];
  if (!changed) return [`This ${kind} of ${name} was already saved. Nothing was changed.`];
  const lines = [`The ${kind} of ${name} is ${contact.value}. ${within5Minutes}`];
  if (kind === 'phone' && /^(\+?91|0)?[6-9]\d{9}$/.test(contact.value.replace(/[^\d+]/g, ''))) {
    lines.push('It looks like a mobile number. Never use the own number of a guard or employee.');
  }
  if (contact.evidence === null) {
    lines.push('Add --evidence with the place of the photo or message, so that it can be checked.');
  }
  return lines;
}

interface ContactOptions extends ChangeOptions {
  source?: string;
  seenOn?: string;
  evidence?: string;
  remove?: true;
}

const sources: Record<string, Contact['source']> = {
  sign: 'sign',
  'in-writing': 'network_in_writing',
};

/** AC-114: refuses a contact without its source and the date it was seen. */
function contactFrom(kind: Kind, value: string | undefined, options: ContactOptions) {
  const { source, seenOn, evidence = null, remove } = options;
  if (remove) {
    if (value !== undefined) throw new BadInput('Give a new value or --remove, not both.');
    return null;
  }
  if (value === undefined) throw new BadInput(`Give the ${kind}, or --remove to take it away.`);
  if (source === undefined || seenOn === undefined) {
    throw new DataProblem(
      'A contact is not saved without its source and the date it was seen (AC-114). ' +
        'Add --source sign or --source in-writing, and --seen-on with the date.',
    );
  }
  const seenSource = Object.hasOwn(sources, source) ? sources[source] : undefined;
  if (!seenSource) throw new BadInput('The source must be sign or in-writing.');
  const checked = kind === 'phone' ? phoneNumber(value) : checkWebAddress(value);
  return { value: checked, source: seenSource, seenOn, evidence };
}

function kindFrom(text: string): Kind {
  if (text === 'phone' || text === 'website') return text;
  throw new BadInput('Say phone or website.');
}

export function addNetworkCommand(program: Command): void {
  const command = program
    .command('network')
    .description('Names, spellings and public contacts of networks');
  const name = words(80);
  const whichNetwork = 'its slug, name or another spelling';
  changes(command.command('add').description('Add a network'))
    .argument('<name>', 'as drivers will see it', name)
    .action((given: string, options: ChangeOptions) =>
      runChange(
        { command: 'network add', entity: 'network', entityId: networkKey(given) },
        options,
        (client, by) => addNetwork(client, by, given),
        ({ network }) => [`Added ${given}. Its slug is ${network}.`],
      ),
    );
  changes(command.command('rename').description('Change the name that drivers see'))
    .argument('<network>', whichNetwork, name)
    .argument('<name>', 'the new name', name)
    .action((network: string, given: string, options: ChangeOptions) =>
      runChange(
        { command: 'network rename', entity: 'network', entityId: networkKey(network) },
        options,
        (client, by) => renameNetwork(client, by, network, given),
        ({ from, to }) => [
          from === to
            ? `Its name is already ${to}. Nothing was changed.`
            : `${shownName(from)} is now called ${to}. ${within5Minutes}`,
        ],
      ),
    );
  changes(command.command('alias').description('Say that a spelling means this network'))
    .argument('<network>', whichNetwork, name)
    .argument('<spelling>', 'as it stands in the sheet or the import report', name)
    .action((network: string, spelling: string, options: ChangeOptions) =>
      runChange(
        { command: 'network alias', entity: 'network', entityId: networkKey(network) },
        options,
        (client, by) => addSpelling(client, by, network, spelling),
        spellingLines,
      ),
    );
  changes(command.command('contact').description('Save or remove a public phone number or website'))
    .argument('<network>', whichNetwork, name)
    .argument('<kind>', 'phone or website')
    .argument('[value]', 'as printed. A website starts with https:// or http://')
    .option('--source <where>', 'sign (a charger or sign, with a photo) or in-writing')
    .option('--seen-on <date>', 'when it was seen or received', pastDate)
    .option('--evidence <text>', 'where the photo or message is kept', words(200))
    .option('--remove', 'take it away')
    .action((network: string, kind: string, value: string | undefined, options: ContactOptions) =>
      runChange(
        { command: 'network contact', entity: 'network', entityId: networkKey(network) },
        options,
        (client, by) => {
          const checkedKind = kindFrom(kind);
          const contact = contactFrom(checkedKind, value, options);
          return setContact(client, by, network, checkedKind, contact);
        },
        contactLines,
      ),
    );
}
