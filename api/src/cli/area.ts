// evmarg area: AC-107 to AC-109, BR-21 and the coverage checks of section 8.5.
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { setAreaStatus, writeAudit, type By, type Reassigned } from '../db/changes.ts';
import type { Area } from '../domain/areas.ts';
import { dateInIndia } from '../domain/dates.ts';
import { DataProblem } from '../domain/problems.ts';
import { BadInput } from '../import/text.ts';
import {
  changes,
  date,
  pastDate,
  reassignedLines,
  runChange,
  shownName,
  slug as areaSlug,
  wholeNumber,
  within5Minutes,
  type ChangeOptions,
} from './shared.ts';

type Status = Area['status'];

export const statusName: Record<Status, string> = {
  verified: 'Verified',
  partly_covered: 'Partly covered',
  not_covered: 'Not yet covered',
};

export interface AreaFound extends Pick<
  Area,
  'id' | 'slug' | 'name' | 'type' | 'status' | 'verifiedOn'
> {
  /** Safe to print. Only for the answer of a command. */
  name: string;
  /** The oldest area of its type: the first city area or the first highway stretch (BR-16, BR-21). */
  first: boolean;
}

const areaColumns = `id, slug, name, type, status, verified_on AS "verifiedOn",
  id = (SELECT min(b.id) FROM area b WHERE b.type = a.type) AS first`;

async function findArea(client: PoolClient, slug: string): Promise<AreaFound> {
  const { rows } = await client.query<AreaFound>(
    `SELECT ${areaColumns} FROM area a WHERE slug = $1`,
    [slug],
  );
  if (!rows[0]) throw new DataProblem(`There is no area "${slug}".`);
  return { ...rows[0], name: shownName(rows[0].name) };
}

export async function firstArea(client: PoolClient, type: Area['type']): Promise<AreaFound | null> {
  const { rows } = await client.query<AreaFound>(
    `SELECT ${areaColumns} FROM area a WHERE type = $1 ORDER BY id LIMIT 1`,
    [type],
  );
  return rows[0] ? { ...rows[0], name: shownName(rows[0].name) } : null;
}

interface CoverageCheck {
  checkedOn: string;
  sample: number;
  found: number;
  passed: boolean;
  /** Not older than 6 months (BR-21). */
  current: boolean;
}

const typeName: Record<Area['type'], string> = { city: 'city area', highway: 'highway stretch' };

/**
 * The newest one counts. Two of the same day: the one that was entered last. One that was recorded for
 * the other type of area, or for a type we do not know, never counts (AC-108, BR-21).
 */
async function latestCheck(
  client: PoolClient,
  { id, type }: AreaFound,
  today: string,
): Promise<CoverageCheck | null> {
  const { rows } = await client.query<CoverageCheck>(
    `SELECT checked_on AS "checkedOn", sample_size AS sample, found, passed,
       checked_on >= $2::date - interval '6 months' AS current
     FROM coverage_check WHERE area_id = $1 AND area_type = $3
     ORDER BY checked_on DESC, id DESC LIMIT 1`,
    [id, today, type],
  );
  return rows[0] ?? null;
}

function checkText(check: CoverageCheck | null, type: Area['type']): string {
  if (!check) return `no coverage check is recorded for a ${typeName[type]}`;
  const { checkedOn, found, sample, passed, current } = check;
  const age = current ? '' : ', but it is older than 6 months';
  return `coverage check of ${checkedOn}: ${found} of ${sample} found, ${passed ? 'passed' : 'not passed'}${age}`;
}

export interface Condition {
  /** The rule it comes from. */
  id: string;
  met: boolean;
  /** What we have, and what is needed. */
  detail: string;
}

/** What an area needs to be Verified, beside its status: SM-9 and SM-11, or SM-12 (BR-21). */
export async function verifiedConditions(
  client: PoolClient,
  area: AreaFound,
  today: string,
): Promise<Condition[]> {
  const city = area.type === 'city';
  const check = await latestCheck(client, area, today);
  const conditions: Condition[] = [
    {
      id: city ? 'SM-9' : 'SM-12',
      met: check !== null && check.passed && check.current,
      detail: `${area.name}: ${checkText(check, area.type)}`,
    },
  ];
  if (city && !area.first) return conditions;

  const { rows } = await client.query<{ stations: number; networks: number }>(
    `SELECT count(*)::int AS stations, count(DISTINCT r.network_id)::int AS networks
     FROM visible_station($1::date) v JOIN station_record r ON r.id = v.record_id
     WHERE v.own_list AND v.vehicle_fit = 'car' AND v.area_id = $2
       AND r.confirmed_on >= $1::date - 180`,
    [today, area.id],
  );
  const { stations, networks } = rows[0]!;
  const need = city ? 60 : 8;
  conditions.push({
    id: city ? 'SM-11' : 'SM-12',
    met: stations >= need,
    detail: `${area.name}: ${stations} of ${need} visible car stations checked in the last 180 days`,
  });
  if (!city) {
    conditions.push({
      id: 'SM-12',
      met: networks >= 3,
      detail: `${area.name}: those stations are from ${networks} of 3 networks`,
    });
  }
  return conditions;
}

interface Sample {
  on: string;
  sample: number;
  found: number;
  networks: number;
  largest: number;
}

/** Section 8.5. The sample has at most this many stations, or all there are, but never fewer. */
const sampleRules = {
  city: { most: 50, least: 20, networks: 5, largest: 15 },
  highway: { most: 20, least: 8, networks: 3, largest: 8 },
};

function checkSample(type: Area['type'], { sample, found, networks, largest }: Sample): void {
  if (
    found > sample ||
    networks < 1 ||
    networks * largest < sample ||
    networks - 1 + largest > sample
  ) {
    throw new BadInput('These numbers do not fit together. Count the sample again.');
  }
  const rule = sampleRules[type];
  const broken = [
    sample > rule.most && `at most ${rule.most} stations`,
    sample < rule.least && `at least ${rule.least} stations`,
    networks < rule.networks && `at least ${rule.networks} networks`,
    largest > rule.largest && `at most ${rule.largest} stations of one network`,
  ].filter((text) => text !== false);
  if (broken.length > 0) {
    throw new DataProblem(
      `This is not a valid coverage check. The sample of a ${typeName[type]} needs ${broken.join(' and ')} ` +
        '(requirements, section 8.5). Nothing was recorded.',
    );
  }
}

/** For the audit log: everything that the check holds. */
const loggedCheck = ({ on, sample, found, networks, largest }: Sample, passed: boolean): string =>
  `${on}: ${found} of ${sample} found, ${networks} networks, ` +
  `${largest} from the largest, ${passed ? 'passed' : 'not passed'}`;

async function recordCheck(client: PoolClient, by: By, slug: string, input: Sample) {
  const area = await findArea(client, slug);
  checkSample(area.type, input);
  const { on, sample, found, networks, largest } = input;
  // 70%, in whole numbers: 35 of 50 passes.
  const passed = found * 10 >= sample * 7;
  await client.query(
    `INSERT INTO coverage_check (area_id, checked_on, sample_size, found, network_count,
       largest_network_share, passed, area_type) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [area.id, on, sample, found, networks, largest, passed, area.type],
  );
  await writeAudit(client, by, 'area', slug, [
    { field: 'coverageCheck', oldValue: null, newValue: loggedCheck(input, passed) },
  ]);
  return { area: slug, name: area.name, status: area.status, ...input, passed };
}

function checkLines(result: Awaited<ReturnType<typeof recordCheck>>): string[] {
  const { area, name, status, found, sample, passed } = result;
  const lines = [
    `${name}: ${found} of ${sample} found. The coverage check ${passed ? 'passed' : 'did not pass'} (70% is needed).`,
    `The status is still ${statusName[status]}.`,
  ];
  if (passed) lines.push(`To change it: evmarg area set-status ${area} verified`);
  else if (status === 'verified') {
    lines.push(`Change it within 7 days (BR-21): evmarg area set-status ${area} partly-covered`);
  }
  return lines;
}

/**
 * What an area has left, of the passed checks for its type: one of the day that drivers see, and one
 * that is not older than 6 months.
 */
async function passesHeld(
  client: PoolClient,
  { id, type, verifiedOn }: AreaFound,
  today: string,
): Promise<{ ofShownDate: boolean; current: boolean }> {
  const { rows } = await client.query<{ ofShownDate: boolean; current: boolean }>(
    `SELECT coalesce(bool_or(checked_on = $2), false) AS "ofShownDate",
       coalesce(bool_or(checked_on >= $3::date - interval '6 months'), false) AS current
     FROM coverage_check WHERE area_id = $1 AND passed AND area_type = $4`,
    [id, verifiedOn, today, type],
  );
  return rows[0]!;
}

/**
 * Takes back a check that was entered with a wrong date, a wrong number or for the wrong area. All of
 * it stays in the audit log, which no command can change. Two of the same day: the one entered last.
 *
 * Drivers must not go on seeing Verified with nothing behind it (AC-108, BR-21), so for a Verified area:
 * - The last passed check of the date that drivers see goes only when the newest check left can take
 *   its place. That one then gives the date. Nothing else moves the date: "set-status" does that,
 *   because it also judges the other conditions.
 * - The last passed check that is not older than 6 months stays, also when the date is of an older one.
 * - All others may go, because the area does not stand on them.
 *
 * Any check can be taken back, also one that does not count for the type of the area. Only one that
 * counts can take the place of another.
 */
async function withdrawCheck(client: PoolClient, by: By, slug: string, on: string) {
  const area = await findArea(client, slug);
  const today = dateInIndia();
  const { rows } = await client.query<
    Omit<Sample, 'on'> & { passed: boolean; current: boolean; counted: boolean }
  >(
    `DELETE FROM coverage_check WHERE id = (
       SELECT max(id) FROM coverage_check WHERE area_id = $1 AND checked_on = $2)
     RETURNING sample_size AS sample, found, network_count AS networks,
       largest_network_share AS largest, passed,
       checked_on >= $3::date - interval '6 months' AS current,
       area_type IS NOT DISTINCT FROM $4 AS counted`,
    [area.id, on, today, area.type],
  );
  const newest = await latestCheck(client, area, today);
  if (!rows[0]) {
    throw new DataProblem(
      `${area.name} has no coverage check of ${on}. The newest: ${checkText(newest, area.type)}.`,
    );
  }
  const { passed, current, counted, ...numbers } = rows[0];
  const input = { on, ...numbers };
  const usable = newest !== null && newest.passed && newest.current;
  const { name, type, status } = area;
  const left = await passesHeld(client, area, today);
  const refuse = (reason: string): never => {
    throw new DataProblem(
      [
        `${reason} Nothing was changed.`,
        'If its date or area is wrong, record the right check first, with its own date. It must pass, ' +
          'be the newest and not be older than 6 months.',
        'If only its numbers are wrong, that does not help: of two checks of one day, the one entered ' +
          'last is withdrawn. For that, or without another check, start with: ' +
          `evmarg area set-status ${slug} partly-covered`,
        'After that, withdraw this check, record the right one, and set the area to verified again.',
      ].join('\n  '),
    );
  };
  const replaced = status === 'verified' && passed && on === area.verifiedOn && !left.ofShownDate;
  if (replaced && !usable) {
    refuse(
      `Drivers see ${name} as Verified with the date of this check, and what is left cannot take ` +
        `its place: ${checkText(newest, area.type)}.`,
    );
  }
  if (status === 'verified' && passed && counted && current && !left.current) {
    refuse(
      `${name} is Verified, and this is its last passed check that is not older than 6 months.`,
    );
  }
  await writeAudit(client, by, 'area', slug, [
    { field: 'coverageCheck', oldValue: loggedCheck(input, passed), newValue: null },
  ]);
  let { verifiedOn } = area;
  let reassigned: Reassigned = { moved: [], outside: [], returned: [] };
  let unmet: Condition[] = [];
  if (replaced) {
    verifiedOn = newest!.checkedOn;
    reassigned = await setAreaStatus(client, by, slug, status, verifiedOn);
    // The area was Verified already, so these do not stop the withdrawal, but the maintainer must know.
    unmet = (await verifiedConditions(client, area, today)).filter(({ met }) => !met);
  }
  const withdrawn = { ...input, passed };
  return {
    ...{
      area: slug,
      name,
      type,
      status,
      verifiedOn,
      dateMoved: replaced,
      withdrawn,
      newest,
      usable,
    },
    ...{ unmet, ...reassigned },
  };
}

function withdrawnLines(result: Awaited<ReturnType<typeof withdrawCheck>>): string[] {
  const { area, name, type, status, verifiedOn, dateMoved, withdrawn, newest, usable, unmet } =
    result;
  const { on, found, sample } = withdrawn;
  const lines = [
    `${name}: the coverage check of ${on} (${found} of ${sample} found) is withdrawn. It stays in the history.`,
    `What counts now: ${checkText(newest, type)}.`,
    `The status is still ${statusName[status]}${verifiedOn === null ? '' : `, verified on ${verifiedOn}`}.`,
  ];
  if (dateMoved) lines.push(`That is the date drivers see now. ${within5Minutes}`);
  if (unmet.length > 0) {
    lines.push('What a Verified area needs, but this one does not have now:');
    lines.push(...unmet.map(({ id, detail }) => `  ${id}: ${detail}`));
  }
  if (status === 'verified' && !usable) {
    lines.push(`Change it within 7 days (BR-21): evmarg area set-status ${area} partly-covered`);
  } else if (status === 'verified' && newest!.checkedOn !== verifiedOn) {
    lines.push(`To use the date of the newest check: evmarg area set-status ${area} verified`);
  }
  return [...lines, ...reassignedLines(result)];
}

interface StatusResult extends Reassigned {
  area: string;
  name: string;
  from: Status;
  to: Status;
  verifiedOn: string | null;
}

async function changeStatus(
  client: PoolClient,
  by: By,
  slug: string,
  status: Status,
): Promise<StatusResult> {
  const area = await findArea(client, slug);
  const today = dateInIndia();
  const refuse = (reasons: string[]): never => {
    throw new DataProblem(
      [`${area.name} cannot be ${statusName[status]}. Nothing was changed.`, ...reasons].join(
        '\n  ',
      ),
    );
  };
  let verifiedOn: string | null = null;
  if (status === 'verified') {
    const check = await latestCheck(client, area, today);
    if (!check?.passed || !check.current) {
      // The numbers of stations mean nothing yet: drivers may not see any of them until the change.
      const [coverage] = await verifiedConditions(client, area, today);
      return refuse([`${coverage!.id}: ${coverage!.detail}`]);
    }
    verifiedOn = check.checkedOn;
  }
  const reassigned = await setAreaStatus(client, by, slug, status, verifiedOn);
  // Judged after the change, because an area that opens can take stations from another (BR-19). A
  // refusal undoes everything.
  if (status !== 'not_covered') {
    const { rows } = await client.query<{ any: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM visible_station($1::date) WHERE own_list AND area_id = $2) AS any`,
      [today, area.id],
    );
    if (!rows[0]!.any) {
      refuse(['It has no reviewed station of our own list that drivers would see (AC-108).']);
    }
  }
  if (status === 'verified') {
    const unmet = (await verifiedConditions(client, area, today)).filter(({ met }) => !met);
    if (unmet.length > 0) refuse(unmet.map(({ id, detail }) => `${id}: ${detail}`));
  }
  return { area: slug, name: area.name, from: area.status, to: status, verifiedOn, ...reassigned };
}

function statusLines(result: StatusResult): string[] {
  const { name, from, to, verifiedOn } = result;
  const since = verifiedOn === null ? '' : `, verified on ${verifiedOn}`;
  const lines = [
    from === to
      ? `${name} is still ${statusName[to]}${since}.`
      : `${name}: ${statusName[from]} -> ${statusName[to]}${since}. ${within5Minutes}`,
  ];
  if (to === 'not_covered') lines.push('Its stations are kept, but drivers do not see them.');
  return [...lines, ...reassignedLines(result)];
}

/** "partly-covered" is easier to type than the word in the database. Both are accepted. */
function statusFrom(text: string): Status {
  const status = text.toLowerCase().replaceAll('-', '_');
  if (Object.hasOwn(statusName, status)) return status as Status;
  throw new BadInput('The status must be verified, partly-covered or not-covered.');
}

export function addAreaCommand(program: Command): void {
  const command = program.command('area').description('Coverage checks and status of an area');
  changes(
    command
      .command('record-check')
      .description('Record a coverage check (section 8.5). It works out whether it passed'),
  )
    .argument('<slug>', 'area, such as test-city', areaSlug)
    .requiredOption('--on <date>', 'day of the check', pastDate)
    .requiredOption('--sample <n>', 'stations in the sample', wholeNumber)
    .requiredOption('--found <n>', 'how many of them we have', wholeNumber)
    .requiredOption('--networks <n>', 'networks in the sample', wholeNumber)
    .requiredOption('--largest <n>', 'stations of the network with the most', wholeNumber)
    .action((slug: string, options: ChangeOptions & Sample) => {
      const { on, sample, found, networks, largest } = options;
      return runChange(
        { command: 'area record-check', entity: 'area', entityId: slug },
        options,
        (client, by) => recordCheck(client, by, slug, { on, sample, found, networks, largest }),
        checkLines,
      );
    });
  changes(
    command
      .command('withdraw-check')
      .description('Take back a coverage check that was entered wrongly. The history keeps it'),
  )
    .argument('<slug>', 'area, such as test-city', areaSlug)
    .requiredOption('--on <date>', 'the day that was entered for the check', date)
    .action((slug: string, options: ChangeOptions & { on: string }) =>
      runChange(
        { command: 'area withdraw-check', entity: 'area', entityId: slug },
        options,
        (client, by) => withdrawCheck(client, by, slug, options.on),
        withdrawnLines,
      ),
    );
  changes(command.command('set-status').description('Change what drivers are told about an area'))
    .argument('<slug>', 'area, such as test-city', areaSlug)
    .argument('<status>', 'verified, partly-covered or not-covered')
    .action((slug: string, status: string, options: ChangeOptions) =>
      runChange(
        { command: 'area set-status', entity: 'area', entityId: slug },
        options,
        (client, by) => changeStatus(client, by, slug, statusFrom(status)),
        statusLines,
      ),
    );
}
