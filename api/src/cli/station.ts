// evmarg station and evmarg recheck: AC-35, AC-83, AC-87, BR-20.
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { writeAudit, type By } from '../db/changes.ts';
import { stationsDueForRecheck, type RecheckDue } from '../db/records.ts';
import { dateInIndia } from '../domain/dates.ts';
import { DataProblem } from '../domain/problems.ts';
import type { Change } from '../domain/records.ts';
import { csvLine, printable } from '../import/text.ts';
import {
  changes,
  csvOption,
  reads,
  runChange,
  runRead,
  shownName,
  slug,
  stationId,
  within5Minutes,
  type ChangeOptions,
  type ReadOptions,
} from './shared.ts';

interface Held {
  id: number;
  hiddenReason: string | null;
  recheckOn: string | null;
  recheckReason: string | null;
  confirmedOn: string | null;
  ownList: boolean;
  removed: boolean;
  /** Drivers see it now. */
  visible: boolean;
  /** Why drivers do not see it, apart from a maintainer who hid it (BR-5). */
  obstacles: string[];
}

async function findStation(client: PoolClient, id: string): Promise<Held> {
  const { rows } = await client.query<Held>(
    `SELECT s.id, s.hidden_reason AS "hiddenReason", s.recheck_requested_on AS "recheckOn",
       s.recheck_reason AS "recheckReason", src.kind = 'own' AS "ownList",
       r.confirmed_on AS "confirmedOn",
       r.status = 'removed' AS removed,
       EXISTS (SELECT 1 FROM visible_station($2::date) v WHERE v.station_id = s.id) AS visible,
       array_remove(ARRAY[
         CASE WHEN NOT s.in_area THEN 'no area holds its position' END,
         CASE WHEN a.status = 'not_covered' THEN 'its area is Not yet covered' END,
         CASE WHEN r.status = 'removed' THEN 'its status is Removed' END,
         CASE WHEN r.access = 'private' THEN 'its access is private' END,
         CASE WHEN src.display = 'not_shown' THEN 'its source is Not shown' END,
         CASE WHEN src.kind = 'own' AND coalesce(r.confirmed_on < $2::date - 365, true)
           THEN 'its last check is more than 365 days ago' END
       ], NULL) AS obstacles
     FROM station s
     JOIN area a ON a.id = s.area_id
     JOIN station_record r ON r.station_id = s.id
     JOIN source src ON src.id = r.source_id
     WHERE s.public_id = $1`,
    [id, dateInIndia()],
  );
  if (!rows[0]) throw new DataProblem(`There is no station ${id}.`);
  return rows[0];
}

interface HideResult {
  station: string;
  changed: boolean;
  hidden: boolean;
  visible: boolean;
  obstacles: string[];
}

async function setHidden(
  client: PoolClient,
  by: By,
  id: string,
  hidden: boolean,
): Promise<HideResult> {
  const before = await findStation(client, id);
  const changed = (before.hiddenReason !== null) !== hidden;
  if (changed) {
    await client.query(
      `UPDATE station SET hidden_at = CASE WHEN $2 THEN now() END,
         hidden_reason = CASE WHEN $2 THEN $3 END WHERE id = $1`,
      [before.id, hidden, by.reason],
    );
    await writeAudit(client, by, 'station', id, [
      { field: 'hidden', oldValue: String(!hidden), newValue: String(hidden) },
    ]);
  }
  const { visible, obstacles } = await findStation(client, id);
  return { station: id, changed, hidden, visible, obstacles };
}

function hiddenLines({ station, changed, hidden, visible, obstacles }: HideResult): string[] {
  if (hidden) {
    if (!changed) return [`${station} was already hidden. Nothing was changed.`];
    return [`${station} is hidden, also after the next import. ${within5Minutes}`];
  }
  const start = changed
    ? `${station} is no longer hidden.`
    : `${station} was not hidden. Nothing was changed.`;
  if (visible) return [changed ? `${start} ${within5Minutes}` : start];
  const why = obstacles.join(', and ') || 'it has no check or no connector';
  return [start, `Drivers still do not see it, because ${why}.`];
}

async function requestRecheck(client: PoolClient, by: By, id: string) {
  const held = await findStation(client, id);
  if (!held.ownList) {
    throw new DataProblem(`${id} is not in our own list, so there is no check of ours to repeat.`);
  }
  if (held.removed) {
    throw new DataProblem(`${id} has the status Removed, so it is not on the recheck list.`);
  }
  const requestedOn = dateInIndia();
  await client.query(
    'UPDATE station SET recheck_requested_on = $2, recheck_reason = $3 WHERE id = $1',
    [held.id, requestedOn, by.reason],
  );
  const changed: Change[] = [
    { field: 'recheckRequestedOn', oldValue: held.recheckOn, newValue: requestedOn },
    { field: 'recheckReason', oldValue: held.recheckReason, newValue: by.reason },
  ];
  await writeAudit(
    client,
    by,
    'station',
    id,
    changed.filter(({ oldValue, newValue }) => oldValue !== newValue),
  );
  return { station: id, requestedOn, lastCheckedOn: held.confirmedOn };
}

/** An import takes it off the list only when the date of the check changes (records.ts). */
function requestLines(result: Awaited<ReturnType<typeof requestRecheck>>): string[] {
  const { station, requestedOn, lastCheckedOn } = result;
  return [
    lastCheckedOn === requestedOn
      ? `${station} is on the recheck list. We already hold a check made today, so it stays there ` +
        'until a new check with a later date is imported.'
      : `${station} is on the recheck list until a check made today or later is imported.`,
  ];
}

interface Entry extends Change {
  at: Date;
  /** Null when it is not known, or was cleared after 24 months. */
  staff: { code: string; name: string } | null;
  reason: string;
}

interface Check {
  checkedOn: string;
  method: string;
  collector: string | null;
  reviewer: string | null;
  reviewedOn: string;
}

interface History {
  station: string;
  changes: Entry[];
  checks: Check[];
}

async function readHistory(client: PoolClient, id: string): Promise<History> {
  const { id: rowId } = await findStation(client, id);
  const changed = await client.query<Entry>(
    `SELECT l.at, l.field, l.old_value AS "oldValue", l.new_value AS "newValue", l.reason,
       CASE WHEN p.id IS NOT NULL THEN json_build_object('code', p.code, 'name', p.name) END AS staff
     FROM audit_log l LEFT JOIN staff p ON p.id = l.staff_id
     WHERE l.entity = 'station' AND l.entity_id = $1 ORDER BY l.at, l.id`,
    [id],
  );
  const checks = await client.query<Check>(
    `SELECT k.checked_on AS "checkedOn", k.method, c.code AS collector, v.code AS reviewer,
       k.reviewed_on AS "reviewedOn"
     FROM station_check k JOIN station_record r ON r.id = k.record_id
     LEFT JOIN staff c ON c.id = k.collector_id LEFT JOIN staff v ON v.id = k.reviewer_id
     WHERE r.station_id = $1 ORDER BY k.checked_on`,
    [rowId],
  );
  return { station: id, changes: changed.rows, checks: checks.rows };
}

const quoted = (value: string | null): string =>
  value === null ? '(empty)' : `"${printable(value, 400)}"`;
const inIndia = (at: Date): string => at.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' });
const nobody = 'not known any more';

function historyLines({ station, changes: entries, checks }: History): string[] {
  const lines = [`History of ${station}, oldest first. Times are in India.`, '', 'Changes:'];
  let last = '';
  for (const { at, staff, reason, field, oldValue, newValue } of entries) {
    const who = staff ? `${staff.code} (${printable(staff.name)})` : nobody;
    const heading = `  ${inIndia(at)}, ${who}. Reason: ${printable(reason, 500)}`;
    if (heading !== last) lines.push(heading);
    last = heading;
    lines.push(
      field === 'checkedBy'
        ? '    who collected or reviewed it'
        : `    ${field}: ${quoted(oldValue)} -> ${quoted(newValue)}`,
    );
  }
  if (entries.length === 0) lines.push('  none');
  lines.push('', 'Checks:');
  for (const { checkedOn, method, collector, reviewer, reviewedOn } of checks) {
    const how = method === 'in_person' ? 'in person' : 'by the operator';
    lines.push(
      `  ${checkedOn} ${how}, collector ${collector ?? nobody}. ` +
        `Reviewed ${reviewedOn}, reviewer ${reviewer ?? nobody}`,
    );
  }
  if (checks.length === 0) lines.push('  none');
  return lines;
}

export function addStationCommand(program: Command): void {
  const command = program.command('station').description('Hide, show or recheck one station');
  for (const [name, hidden, description] of [
    ['hide', true, 'Hide a station from drivers until it is shown again'],
    ['show', false, 'Show a hidden station again'],
  ] as const) {
    changes(command.command(name).description(description))
      .argument('<id>', 'station ID, such as GJ0001', stationId)
      .action((id: string, options: ChangeOptions) =>
        runChange(
          { command: `station ${name}`, entity: 'station', entityId: id },
          options,
          (client, by) => setHidden(client, by, id, hidden),
          hiddenLines,
        ),
      );
  }
  changes(command.command('recheck').description('Put a station on the recheck list at once'))
    .argument('<id>', 'station ID, such as GJ0001', stationId)
    .action((id: string, options: ChangeOptions) =>
      runChange(
        { command: 'station recheck', entity: 'station', entityId: id },
        options,
        (client, by) => requestRecheck(client, by, id),
        requestLines,
      ),
    );
  reads(command.command('history').description('Every change and check: who, when, what and why'))
    .argument('<id>', 'station ID, such as GJ0001', stationId)
    .action(async (id: string, options: ReadOptions) => {
      await runRead('station history', options, (c) => readHistory(c, id), historyLines);
    });
}

const recheckColumns = [
  'id',
  'name',
  'address',
  'area',
  'network',
  'last_check',
  'reported_on',
  'report_reason',
];
const recheckCells = (due: RecheckDue): (string | null)[] => [
  due.id,
  due.name,
  due.address,
  due.area.name,
  due.network ?? 'Network not known',
  due.lastCheckedOn,
  due.requestedOn,
  due.requestReason,
];

function recheckLines(stations: RecheckDue[]): string[] {
  if (stations.length === 0) return ['No station is due for a recheck.'];
  return [
    `Due for a recheck: ${stations.length}. Oldest check first.`,
    ...stations.flatMap((due) => {
      const [id, name, address, area, network, checked] = recheckCells(due);
      const lines = [
        '',
        `${id}: ${printable(name!, 150)}`,
        `  ${printable(address ?? 'no address', 300)}`,
        `  ${shownName(area!)}, ${shownName(network!)}. Last check ${checked}`,
      ];
      if (due.requestedOn !== null) {
        lines.push(`  Reported ${due.requestedOn}: ${printable(due.requestReason!, 500)}`);
      }
      return lines;
    }),
  ];
}

export function addRecheckCommand(program: Command): void {
  const command = program.command('recheck').description('Stations that need a new check');
  reads(command.command('list').description('Oldest check first, from 150 days or when reported'))
    .option('--area <slug>', 'only this area', slug)
    .addOption(csvOption())
    .action(async (given: ReadOptions & { area?: string; csv?: true }) => {
      const { area = null, csv, ...options } = given;
      await runRead(
        'recheck list',
        options,
        async (client, today) => {
          const known = await client.query('SELECT 1 FROM area WHERE slug = $1', [area]);
          if (area !== null && !known.rowCount)
            throw new DataProblem(`There is no area "${area}".`);
          return stationsDueForRecheck(client, today, area);
        },
        (stations) =>
          csv
            ? [recheckColumns, ...stations.map(recheckCells)].map(csvLine).join('')
            : recheckLines(stations),
      );
    });
}
