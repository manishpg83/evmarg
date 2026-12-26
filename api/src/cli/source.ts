// evmarg source and evmarg leads: which sources drivers see (AC-67, AC-110, AC-112, BR-22).
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { writeAudit, type By } from '../db/changes.ts';
import { DataProblem } from '../domain/problems.ts';
import type { Change } from '../domain/records.ts';
import { BadInput, csvLine, printable } from '../import/text.ts';
import {
  changes,
  csvOption,
  pastDate,
  reads,
  runChange,
  runRead,
  slug as sourceCode,
  webAddress,
  within5Minutes,
  words,
  type ChangeOptions,
  type ReadOptions,
} from './shared.ts';

interface Source {
  id: number;
  name: string;
  kind: string;
  supplies: string;
  display: 'shown' | 'not_shown';
  agreementOn: string | null;
  licenceName: string | null;
  licenceUrl: string | null;
}

async function findSource(client: PoolClient, code: string): Promise<Source | null> {
  const { rows } = await client.query<Source>(
    `SELECT id, name, kind, supplies, display, agreement_on AS "agreementOn",
       licence_name AS "licenceName", licence_url AS "licenceUrl"
     FROM source WHERE code = $1`,
    [code],
  );
  return rows[0] ?? null;
}

interface AddOptions extends ChangeOptions {
  name: string;
  kind: string;
  credit: string;
  url?: string;
  licenceName?: string;
  licenceUrl?: string;
}

async function addSource(client: PoolClient, by: By, code: string, options: AddOptions) {
  const { name, kind, credit, url = null, licenceName = null, licenceUrl = null } = options;
  if (!['network', 'hub', 'government', 'community'].includes(kind)) {
    throw new BadInput('The kind must be network, hub, government or community.');
  }
  if (await findSource(client, code)) throw new DataProblem(`There is already a source "${code}".`);
  // AC-110: the database starts it as Not shown.
  await client.query(
    `INSERT INTO source (code, name, kind, credit_text, url, licence_name, licence_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [code, name, kind, credit, url, licenceName, licenceUrl],
  );
  await writeAudit(client, by, 'source', code, [
    { field: 'added', oldValue: null, newValue: name },
    { field: 'display', oldValue: null, newValue: 'not_shown' },
  ]);
  return { source: code, name, display: 'not_shown' };
}

interface ShowOptions extends ChangeOptions {
  agreement?: string;
  licenceName?: string;
  licenceUrl?: string;
}

async function setDisplay(
  client: PoolClient,
  by: By,
  code: string,
  display: Source['display'],
  options: ShowOptions,
) {
  const held = await findSource(client, code);
  if (!held) throw new DataProblem(`There is no source "${code}".`);
  if (held.supplies !== 'stations') {
    throw new DataProblem(`${held.name} supplies the map and places. It has no stations to show.`);
  }
  const outside = held.kind !== 'own';
  const next = {
    display,
    agreementOn: held.agreementOn,
    licenceName: held.licenceName,
    licenceUrl: held.licenceUrl,
  };
  if (display === 'shown' && outside) {
    if (options.agreement === undefined) {
      throw new DataProblem(
        `${held.name} is not shown without the client's written agreement (AC-112). Add ` +
          '--agreement with its date.',
      );
    }
    next.agreementOn = options.agreement;
    next.licenceName = options.licenceName ?? held.licenceName;
    next.licenceUrl = options.licenceUrl ?? held.licenceUrl;
    if (next.licenceName === null || next.licenceUrl === null) {
      throw new DataProblem(
        `Drivers must see the licence of ${held.name}. Add --licence-name and --licence-url.`,
      );
    }
  }
  await client.query(
    `UPDATE source SET display = $2, agreement_on = $3, licence_name = $4, licence_url = $5
     WHERE id = $1`,
    [held.id, next.display, next.agreementOn, next.licenceName, next.licenceUrl],
  );
  const changed: Change[] = (['display', 'agreementOn', 'licenceName', 'licenceUrl'] as const)
    .map((field) => ({ field, oldValue: held[field], newValue: next[field] }))
    .filter(({ oldValue, newValue }) => oldValue !== newValue);
  await writeAudit(client, by, 'source', code, changed);
  const { rows } = await client.query<{ stations: number }>(
    'SELECT count(*)::int AS stations FROM station_record WHERE source_id = $1',
    [held.id],
  );
  const { stations } = rows[0]!;
  return { source: code, name: held.name, ...next, outside, stations, changed: changed.length > 0 };
}

function displayLines(result: Awaited<ReturnType<typeof setDisplay>>): string[] {
  const { name, display, outside, stations, changed } = result;
  const setting = display === 'shown' ? 'Shown' : 'Not shown';
  if (!changed) return [`${name} was already ${setting}. Nothing was changed.`];
  const lines = [`${name} is now ${setting}. It has ${stations} stations. ${within5Minutes}`];
  if (display === 'not_shown' && !outside) {
    lines.push('This is our own list, so drivers now see none of our stations.');
  }
  if (display === 'shown' && outside) {
    lines.push(
      'BR-22 also asks for these before it is shown on the live site. If one is missing, hide it again:',
      '  its licence allows commercial use, storage and display, and a professional confirmed its terms',
      '  the rules for combining records of two sources (BR-12, BR-13) are built. They are not yet',
    );
  }
  return lines;
}

interface Lead {
  source: string;
  sourceId: string;
  station: string;
  name: string;
  address: string | null;
  area: string;
  network: string | null;
  lat: number;
  lon: number;
  status: string;
  updatedOn: string | null;
  licence: string | null;
}

/** AC-110: the records of outside sources that drivers do not see. */
async function listLeads(client: PoolClient, code: string | null): Promise<Lead[]> {
  if (code !== null) {
    const source = await findSource(client, code);
    if (!source) throw new DataProblem(`There is no source "${code}".`);
    if (source.kind === 'own' || source.display === 'shown') {
      throw new DataProblem(`${source.name} is not an outside source that is Not shown.`);
    }
  }
  const { rows } = await client.query<Lead>(
    `SELECT src.code AS source, r.source_ref AS "sourceId", s.public_id AS station, r.name,
       r.address, a.name AS area, n.name AS network, r.lat, r.lon, r.status,
       r.confirmed_on AS "updatedOn", coalesce(r.licence, src.licence_name) AS licence
     FROM station_record r
     JOIN source src ON src.id = r.source_id
     JOIN station s ON s.id = r.station_id
     JOIN area a ON a.id = s.area_id
     LEFT JOIN network n ON n.id = r.network_id
     WHERE src.kind <> 'own' AND src.display = 'not_shown' AND ($1::text IS NULL OR src.code = $1)
     ORDER BY src.code, a.name, s.public_id`,
    [code],
  );
  return rows;
}

const leadColumns = [
  'source',
  'source_id',
  'station',
  'name',
  'address',
  'area',
  'network',
  'latitude',
  'longitude',
  'status',
  'updated_on',
  'licence',
];
const leadCells = (lead: Lead) => [
  lead.source,
  lead.sourceId,
  lead.station,
  lead.name,
  lead.address,
  lead.area,
  lead.network ?? 'Network not known',
  lead.lat,
  lead.lon,
  lead.status,
  lead.updatedOn,
  lead.licence,
];

function leadLines(leads: Lead[]): string[] {
  if (leads.length === 0) return ['There are no leads.'];
  return [
    `Leads: ${leads.length}. Drivers do not see them. Copy no facts from them into our own list.`,
    ...leads.flatMap((lead) => [
      '',
      `${lead.station}: ${printable(lead.name, 150)} (${lead.source} ${printable(lead.sourceId)})`,
      `  ${printable(lead.address ?? 'no address', 300)}`,
      `  ${lead.area}, ${printable(lead.network ?? 'Network not known')}, ${lead.lat}, ${lead.lon}`,
    ]),
  ];
}

export function addSourceCommand(program: Command): void {
  const command = program
    .command('source')
    .description('Where stations come from, and who sees them');
  const text = words(300);
  changes(command.command('add').description('Add an outside source. It starts as Not shown'))
    .argument('<code>', 'such as open-charge-map', sourceCode)
    .requiredOption('--name <text>', 'as on the page About the data', words(80))
    .requiredOption('--kind <kind>', 'network, hub, government or community')
    .requiredOption('--credit <text>', 'the credit that its licence asks for', text)
    .option('--url <address>', 'its website', webAddress)
    .option('--licence-name <text>', 'such as CC BY 4.0', text)
    .option('--licence-url <address>', 'where the licence can be read', webAddress)
    .action((code: string, options: AddOptions) =>
      runChange(
        { command: 'source add', entity: 'source', entityId: code },
        options,
        (client, by) => addSource(client, by, code, options),
        ({ name }) => [`Added ${name}. It is Not shown, so its records are leads only.`],
      ),
    );
  const setCommand = (name: 'show' | 'hide', description: string): Command =>
    changes(command.command(name).description(description))
      .argument('<code>', 'the code of the source', sourceCode)
      .action((code: string, options: ShowOptions) =>
        runChange(
          { command: `source ${name}`, entity: 'source', entityId: code },
          options,
          (client, by) =>
            setDisplay(client, by, code, name === 'show' ? 'shown' : 'not_shown', options),
          displayLines,
        ),
      );
  setCommand('show', 'Show the stations of a source to drivers')
    .option('--agreement <date>', "date of the client's written agreement", pastDate)
    .option('--licence-name <text>', 'when it was not given before', text)
    .option('--licence-url <address>', 'when it was not given before', webAddress);
  setCommand('hide', 'Switch a source off, so that drivers do not see its stations');
}

export function addLeadsCommand(program: Command): void {
  const command = program.command('leads').description('Records of sources that are Not shown');
  reads(command.command('list').description('List them, to decide which stations to visit'))
    .option('--source <code>', 'only this source', sourceCode)
    .addOption(csvOption())
    .action(async (given: ReadOptions & { source?: string; csv?: true }) => {
      const { source = null, csv, ...options } = given;
      await runRead(
        'leads list',
        options,
        (client) => listLeads(client, source),
        (leads) =>
          csv ? [leadColumns, ...leads.map(leadCells)].map(csvLine).join('') : leadLines(leads),
      );
    });
}
