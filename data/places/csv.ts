import { parse } from 'csv-parse/sync';

export const columns = [
  'id',
  'state',
  'name',
  'context',
  'alt_names',
  'lat',
  'lon',
  'rank',
] as const;

export type Row = Record<(typeof columns)[number], string>;

/** Reads a place file. Fails on a wrong header, a wrong number of fields or broken quoting. */
export function parseRows(text: string): Row[] {
  const [header, ...lines] = parse(text) as string[][];
  if (header?.join() !== columns.join()) throw new Error(`The header must be ${columns.join()}`);
  return lines.map(
    (line) => Object.fromEntries(columns.map((column, i) => [column, line[i]])) as Row,
  );
}

export function stringify(rows: Row[]): string {
  const field = (value: string) =>
    /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const lines = rows.map((row) => columns.map((column) => field(row[column])).join());
  return [columns.join(), ...lines, ''].join('\n');
}
