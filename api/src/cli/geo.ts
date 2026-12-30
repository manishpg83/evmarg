// evmarg geo: adds or changes states and areas from areas.geojson (AC-88). Its format is described in
// data/geo/README.md.
import type { Command } from 'commander';
import type { LineString, MultiLineString } from 'geojson';
import type { Pool, PoolClient } from 'pg';
import {
  reassignStations,
  refuseTypeChanges,
  saveArea,
  saveState,
  type AreaInput,
  type By,
  type Reassigned,
  type Saved,
  type StateInput,
} from '../db/changes.ts';
import { inTransaction } from '../db/pool.ts';
import { boundaryProblem, contains, type Boundary } from '../domain/areas.ts';
import { requireMaintainer, withDatabase } from '../import/maintainer.ts';
import { BadInput, printable, textProblem, tidy } from '../import/text.ts';
import { readText, refuseFile } from './input.ts';
import {
  changes,
  inMaintainerTransaction,
  reads,
  reassignedLines,
  runChange,
  show,
  within5Minutes,
  type ChangeOptions,
  type ReadOptions,
} from './shared.ts';

export interface GeoFile {
  states: StateInput[];
  areas: AreaInput[];
}

const properties = {
  state: ['kind', 'slug', 'name'],
  area: ['kind', 'slug', 'name', 'state', 'type', 'ref_name', 'ref_lat', 'ref_lon', 'road_line'],
};
/** They have their own meaning in web addresses and daily totals. */
const keptSlugs = ['rest', 'outside', 'all'];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isSlug = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) && value.length <= 60;
const isWithin = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Math.abs(value) <= limit;

/** Text that PostgreSQL cannot hold in JSON: a NUL character, or half of a pair that makes one letter. */
function holdsBrokenText(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\0') || !value.isWellFormed();
  if (Array.isArray(value)) return value.some(holdsBrokenText);
  return (
    isObject(value) &&
    Object.entries(value).some(([key, held]) => holdsBrokenText(key) || holdsBrokenText(held))
  );
}
const brokenText = 'has a NUL or a damaged character, which cannot be saved';

function lineProblem(line: unknown): string | null {
  const { type, coordinates } = isObject(line) ? line : {};
  if (type !== 'LineString' && type !== 'MultiLineString') {
    return 'must be a LineString or MultiLineString';
  }
  const lines: unknown = type === 'LineString' ? [coordinates] : coordinates;
  const isLine = (points: unknown): boolean =>
    Array.isArray(points) &&
    points.length >= 2 &&
    points.every((at) => Array.isArray(at) && isWithin(at[0], 180) && isWithin(at[1], 90));
  return Array.isArray(lines) && lines.length > 0 && lines.every(isLine)
    ? null
    : 'must hold lines of 2 or more points, each [longitude, latitude]';
}

/** Checks the whole file before anything is saved. */
export function readGeoFile(text: string): GeoFile {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BadInput('The file is damaged, or is not GeoJSON.');
  }
  if (!isObject(file) || file.type !== 'FeatureCollection' || !Array.isArray(file.features)) {
    throw new BadInput('The file must be a GeoJSON FeatureCollection.');
  }
  const { features, ...others } = file;
  if (holdsBrokenText(others)) throw new BadInput(`The file ${brokenText}.`);
  if (file.features.length === 0) throw new BadInput('The file holds no states or areas.');

  const problems: string[] = [];
  const result: GeoFile = { states: [], areas: [] };
  const seen = new Set<string>();
  for (const [index, feature] of (features as unknown[]).entries()) {
    const given = isObject(feature) && isObject(feature.properties) ? feature.properties : {};
    const { kind, slug, name } = given;
    const label = `Feature ${index + 1}${isSlug(slug) ? ` (${slug})` : ''}`;
    const before = problems.length;
    const bad = (problem: string): void => void problems.push(`${label}: ${problem}.`);
    const checkName = (property: string, value: unknown): void => {
      const problem = typeof value === 'string' ? textProblem(value, 100) : 'is missing';
      if (problem) bad(`${property} ${problem}`);
      else if (value === '' || value !== tidy(value as string)) {
        bad(`${property} is empty, or has spaces that do not belong there`);
      }
    };

    if (holdsBrokenText(feature)) {
      bad(brokenText);
      continue;
    }
    if (kind !== 'state' && kind !== 'area') {
      bad('kind must be "state" or "area"');
      continue;
    }
    const strange = Object.keys(given).filter((key) => !properties[kind].includes(key));
    if (strange.length > 0) {
      bad(
        `has properties that are not ours: ${strange.map((key) => printable(key, 40)).join(', ')}`,
      );
    }
    if (!isSlug(slug) || (kind === 'area' && keptSlugs.includes(slug))) {
      bad(
        'slug must have small letters, digits and single hyphens, and not be rest, outside or all',
      );
    } else if (seen.has(`${kind} ${slug}`)) bad('is in the file twice');
    else seen.add(`${kind} ${slug}`);
    checkName('name', name);
    const geometry = isObject(feature) ? feature.geometry : null;
    const shape = boundaryProblem(geometry);
    if (shape) bad(`the boundary ${shape}`);
    const common = { slug: slug as string, name: name as string, boundary: geometry as Boundary };
    if (kind === 'state') {
      if (problems.length === before) result.states.push(common);
      continue;
    }

    const { state, type, ref_name, ref_lat, ref_lon, road_line = null } = given;
    if (!isSlug(state)) bad('state must be the slug of a state');
    checkName('ref_name', ref_name);
    if (!isWithin(ref_lat, 90) || !isWithin(ref_lon, 180)) {
      bad('ref_lat and ref_lon must be numbers in degrees');
    } else if (!shape && !contains(common.boundary, { lat: ref_lat, lon: ref_lon })) {
      // BR-19: the centre of a city, or the end of a highway where it starts.
      bad(
        'the reference point is outside its boundary. Are ref_lat and ref_lon the wrong way round',
      );
    }
    if (type !== 'city' && type !== 'highway') bad('type must be "city" or "highway"');
    else if (type === 'city' && road_line !== null) bad('only a highway has a road_line');
    else if (type === 'highway') {
      const problem = lineProblem(road_line);
      if (problem) bad(`road_line ${problem}`);
    }
    if (problems.length > before) continue;
    result.areas.push({
      ...common,
      state: state as string,
      type: type as AreaInput['type'],
      roadLine: road_line as LineString | MultiLineString | null,
      reference: { name: ref_name as string, lat: ref_lat as number, lon: ref_lon as number },
    });
  }
  refuseFile(problems);
  return result;
}

interface GeoResult extends Reassigned {
  applied: boolean;
  states: { slug: string; saved: Saved }[];
  areas: { slug: string; saved: Saved }[];
  /** Held, but not in the file. They stay as they are. */
  notInFile: string[];
}

export async function saveGeo(client: PoolClient, by: By, file: GeoFile): Promise<GeoResult> {
  await refuseTypeChanges(client, file.areas);
  const states: GeoResult['states'] = [];
  const areas: GeoResult['areas'] = [];
  for (const state of file.states) {
    states.push({ slug: state.slug, saved: await saveState(client, by, state) });
  }
  for (const area of file.areas) {
    areas.push({ slug: area.slug, saved: await saveArea(client, by, area) });
  }
  const reassigned = await reassignStations(client, by);
  const { rows } = await client.query<{ slug: string }>(
    `SELECT slug FROM state WHERE slug <> ALL ($1)
     UNION ALL SELECT slug FROM area WHERE slug <> ALL ($2) ORDER BY slug`,
    [states.map(({ slug }) => slug), areas.map(({ slug }) => slug)],
  );
  return { applied: true, states, areas, notInFile: rows.map(({ slug }) => slug), ...reassigned };
}

class Undo extends Error {}

/** Does everything that "apply" does, and then undoes it. So its answer cannot differ. */
export async function tryGeo(
  pool: Pool,
  by: By,
  file: GeoFile,
  transaction: (work: (client: PoolClient) => Promise<void>) => Promise<void> = (work) =>
    inTransaction(pool, work),
): Promise<GeoResult> {
  let result: GeoResult | undefined;
  try {
    await transaction(async (client) => {
      result = { ...(await saveGeo(client, by, file)), applied: false };
      throw new Undo();
    });
  } catch (error) {
    if (!(error instanceof Undo)) throw error;
  }
  return result!;
}

function geoLines(result: GeoResult): string[] {
  const { applied, states, areas, notInFile, outside } = result;
  const lines = [applied ? 'APPLIED.' : 'TRIAL RUN. Nothing was changed.'];
  for (const { slug, saved } of states) lines.push(`State ${slug}: ${saved}`);
  for (const { slug, saved } of areas) lines.push(`Area ${slug}: ${saved}`);
  if (areas.some(({ saved }) => saved === 'added')) {
    lines.push('A new area is Not yet covered, until you change its status.');
  }
  if (notInFile.length > 0) {
    lines.push(`Held, but not in the file. They stay as they are: ${notInFile.join(', ')}`);
  }
  lines.push(...reassignedLines(result));
  if (applied) lines.push(within5Minutes);
  else if (outside.length > 0) lines.push('Look at those stations before you apply the file.');
  return lines;
}

const example = 'areas.geojson';

export function addGeoCommand(program: Command): void {
  const command = program.command('geo').description('Add or change states and areas from a file');
  reads(
    command.command('check').description('Trial run: says what would change, and changes nothing'),
  ).action(async ({ json }: ReadOptions) => {
    const result = await withDatabase(async (pool) => {
      const attempt = { command: 'geo check', changes: null };
      const staffId = await requireMaintainer(pool, attempt);
      const file = readGeoFile(await readText(example));
      return tryGeo(pool, { staffId, reason: 'Trial run' }, file, (work) =>
        inMaintainerTransaction(pool, attempt, staffId, work),
      );
    });
    await show(json ? `${JSON.stringify(result)}\n` : `${geoLines(result).join('\n')}\n`, false);
  });
  changes(command.command('apply').description('Save the states and areas in the file')).action(
    async (options: ChangeOptions) => {
      let file: GeoFile;
      await runChange(
        { command: 'geo apply', entity: 'area', entityId: example },
        options,
        (client, by) => saveGeo(client, by, file),
        geoLines,
        async () => {
          file = readGeoFile(await readText(example));
        },
      );
    },
  );
}
