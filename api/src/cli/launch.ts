// evmarg launch-check: BR-16, SM-7, SM-9, SM-11, SM-12 and AC-118. It only reads.
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { CommandError } from '../command.ts';
import { getSettings } from '../db/lists.ts';
import { holdsReferenceData } from '../db/reference.ts';
import { printable } from '../import/text.ts';
import { firstArea, statusName, verifiedConditions, type Condition } from './area.ts';
import { reads, runRead, shownName, type ReadOptions } from './shared.ts';

interface LaunchCheck {
  ready: boolean;
  conditions: Condition[];
}

/** Names that never belong to a real mailbox (RFC 2606). */
const madeUp = /[@.](example|test|invalid|localhost|example\.(com|net|org))$/i;

export async function checkLaunch(client: PoolClient, today: string): Promise<LaunchCheck> {
  const conditions: Condition[] = [];
  const areaIds: number[] = [];
  for (const [type, kind] of [
    ['city', 'city area'],
    ['highway', 'highway stretch'],
  ] as const) {
    const area = await firstArea(client, type);
    if (!area) {
      conditions.push({ id: 'BR-16', met: false, detail: `There is no ${kind} yet` });
      continue;
    }
    areaIds.push(area.id);
    conditions.push(
      {
        id: 'BR-16',
        met: area.status === 'verified',
        detail: `First ${kind}, ${area.name}: ${statusName[area.status]}, needs Verified`,
      },
      ...(await verifiedConditions(client, area, today)),
    );
  }

  const { rows: networks } = await client.query<{ name: string; stations: number }>(
    `SELECT n.name, count(*)::int AS stations
     FROM visible_station($1::date) v JOIN station_record r ON r.id = v.record_id
     JOIN network n ON n.id = r.network_id
     WHERE v.own_list AND v.vehicle_fit = 'car' AND v.area_id = ANY ($2)
     GROUP BY n.id ORDER BY stations DESC, n.name`,
    [today, areaIds],
  );
  const large = networks.filter(({ stations }) => stations >= 3);
  const list = networks.map(({ name, stations }) => `${shownName(name)} ${stations}`).join(', ');
  conditions.push({
    id: 'SM-7',
    met: large.length >= 5,
    detail:
      `${large.length} of 5 networks with 3 or more visible car stations in these two areas ` +
      `(${list || 'no stations'})`,
  });

  const { contactEmail } = await getSettings(client);
  const address = printable(contactEmail ?? '', 254);
  const real = contactEmail !== null && !madeUp.test(contactEmail);
  conditions.push({
    id: 'AC-118',
    met: real,
    detail: real
      ? `Contact email address: ${address}`
      : `Contact email address: ${contactEmail === null ? 'not set' : `${address} is not a real one`}`,
  });

  const { rows: shown } = await client.query<{ code: string }>(
    "SELECT code FROM source WHERE kind <> 'own' AND display = 'shown' ORDER BY code",
  );
  conditions.push({
    id: 'BR-22',
    met: shown.length === 0,
    detail:
      shown.length === 0
        ? 'No outside source is Shown'
        : `These outside sources are Shown: ${shown.map(({ code }) => code).join(', ')}`,
  });
  const invented = await holdsReferenceData(client);
  conditions.push({
    id: 'Section 11',
    met: !invented,
    detail: `The database holds ${invented ? 'invented test data' : 'no invented test data'}`,
  });
  return { ready: conditions.every(({ met }) => met), conditions };
}

function launchLines({ ready, conditions }: LaunchCheck): string[] {
  return [
    ready ? 'READY: every condition below is met.' : 'NOT READY for the public.',
    '',
    ...conditions.map(({ id, met, detail }) => `${met ? 'ok     ' : 'MISSING'}  ${id}  ${detail}`),
    '',
    'This command cannot see these. A person must confirm them (BR-16):',
    '  a test email to the contact address arrived, and a named person reads the messages',
    '  the points in section 7 of the requirements that wait for legal advice',
  ];
}

export function addLaunchCheckCommand(program: Command): void {
  reads(
    program.command('launch-check').description('Says what is missing before the site may open'),
  ).action(async (options: ReadOptions) => {
    const { ready } = await runRead('launch-check', options, checkLaunch, launchLines);
    if (!ready) throw new CommandError('refused', 'The site may not open to the public yet.');
  });
}
