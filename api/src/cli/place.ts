// evmarg places load: replaces the place list with places.csv (data/places/README.md).
import { createHash } from 'node:crypto';
import type { Command } from 'commander';
import { CsvError, parse } from 'csv-parse/sync';
import type { PoolClient } from 'pg';
import { writeAudit, type By } from '../db/changes.ts';
import { replacePlaces, type PlaceInput } from '../db/places.ts';
import { placeKey } from '../domain/text.ts';
import { BadInput, printable, textProblem, tidy } from '../import/text.ts';
import { readText, refuseFile } from './input.ts';
import { changes, runChange, within5Minutes, type ChangeOptions } from './shared.ts';

const columns = ['id', 'state', 'name', 'context', 'alt_names', 'lat', 'lon', 'rank'];

function degrees(text: string, limit: number): number | null {
  const value = /^-?\d{1,3}(\.\d{1,15})?$/.test(text) ? Number(text) : NaN;
  return Math.abs(value) <= limit ? value : null;
}

/** Checks the whole file before anything is saved. */
export function readPlaces(text: string): PlaceInput[] {
  let lines: string[][];
  try {
    lines = parse(text, { relax_column_count: true });
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    throw new BadInput('The file is damaged: a quotation mark is wrong or missing.');
  }
  const [header = [], ...rows] = lines;
  if (header.join() !== columns.join()) {
    throw new BadInput(`The first line must be ${columns.join()}. Is this places.csv?`);
  }
  // It would delete every place.
  if (rows.length === 0) throw new BadInput('The file has column names but no places.');

  const problems: string[] = [];
  const seen = new Set<string>();
  const places: PlaceInput[] = [];
  for (const [index, cells] of rows.entries()) {
    if (cells.length !== columns.length) {
      problems.push(`Row ${index + 2}: has ${cells.length} cells instead of ${columns.length}.`);
      continue;
    }
    const [id, state, name, context, altNames, latText, lonText, rankText] = cells as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const before = problems.length;
    const bad = (problem: string): void =>
      void problems.push(`Row ${index + 2} (${printable(id, 60)}): ${problem}.`);
    if (!/^[a-z0-9-]{1,60}$/.test(id)) bad('id must have small letters, digits and hyphens');
    else if (seen.has(id)) bad('id is in the file twice');
    seen.add(id);
    if (!/^[a-z0-9-]{1,60}$/.test(state)) bad('state must be the slug of a state');
    const otherNames = altNames.split('|').filter((other) => other !== '');
    for (const [column, value] of [
      ['name', name],
      ['context', context],
      ...otherNames.map((other) => ['alt_names', other] as const),
    ] as const) {
      const problem = textProblem(value, 150);
      if (problem) bad(`${column} ${problem}`);
      else if (value !== tidy(value)) bad(`${column} has spaces that do not belong there`);
      // The search compares only letters and digits.
      else if (placeKey(value) === '') bad(`${column} has no letters`);
    }
    const lat = degrees(latText, 90);
    const lon = degrees(lonText, 180);
    if (lat === null || lon === null) bad('lat and lon must be degrees, such as 0.6000');
    if (!/^[1-5]$/.test(rankText)) bad('rank must be a number from 1 to 5');
    if (problems.length > before || lat === null || lon === null) continue;
    places.push({ id, state, name, context, otherNames, lat, lon, rank: Number(rankText) });
  }
  refuseFile(problems);
  return places;
}

export async function loadPlaces(client: PoolClient, by: By, places: PlaceInput[], sha256: string) {
  const { rows } = await client.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM place',
  );
  const before = rows[0]!.count;
  await replacePlaces(client, places);
  await writeAudit(client, by, 'place', 'places.csv', [
    {
      field: 'list',
      oldValue: `${before} places`,
      newValue: `${places.length} places, SHA-256 ${sha256}`,
    },
  ]);
  return { before, after: places.length, sha256 };
}

export function addPlacesCommand(program: Command): void {
  const command = program.command('places').description('The list that the place search knows');
  changes(command.command('load').description('Replace the whole place list with a file')).action(
    async (options: ChangeOptions) => {
      let places: PlaceInput[];
      let sha256: string;
      await runChange(
        { command: 'places load', entity: 'place', entityId: 'places.csv' },
        options,
        (client, by) => loadPlaces(client, by, places, sha256),
        ({ before, after }) => [
          `The list had ${before} places and has ${after} now.`,
          within5Minutes,
        ],
        async () => {
          const text = await readText('places.csv');
          places = readPlaces(text);
          sha256 = createHash('sha256').update(text).digest('hex');
        },
      );
    },
  );
}
