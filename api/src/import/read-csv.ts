// From the bytes of the downloaded file to rows with named cells.
import { createHash } from 'node:crypto';
import { CsvError, parse } from 'csv-parse/sync';
import { columns, type Column } from './columns.ts';
import { BadFile, printable, tidy } from './text.ts';

export const maxFileBytes = 5 * 1024 * 1024;
export const maxRows = 10_000;

export interface SheetRow {
  /** The row number in the sheet. The column names are row 1. */
  row: number;
  /** Tidy text. An empty string when the cell is empty. */
  cells: Record<Column, string>;
}

export interface StationFile {
  sha256: string;
  rows: SheetRow[];
}

export const sha256 = (data: Uint8Array | string): string =>
  createHash('sha256').update(data).digest('hex');

/** Reads a stream to its end, and stops when it is larger than a station list can be. */
export async function readAll(input: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of input) {
    size += part.length;
    if (size > maxFileBytes) throw tooLarge();
    parts.push(part);
  }
  return Buffer.concat(parts);
}

const tooLarge = () =>
  new BadFile(`The file is larger than ${maxFileBytes / 1024 / 1024} MB. Is it the station list?`);

function decode(bytes: Uint8Array): string {
  if (bytes.length > maxFileBytes) throw tooLarge();
  if (bytes.length === 0) throw new BadFile('The file is empty.');
  const again = 'Download it again: File, Download, Comma-separated values.';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new BadFile(`This is an Excel or zip file, not a CSV file. ${again}`);
  }
  let text: string;
  try {
    // It also drops a byte order mark at the start.
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new BadFile(`The file is not UTF-8 text, so letters could be lost. ${again}`);
  }
  if (text.includes('\0')) throw new BadFile(`The file is damaged: it has empty bytes. ${again}`);
  return text.replace(/\r\n?/g, '\n');
}

function split(text: string): string[][] {
  try {
    // The number of cells is checked below, to name the rows of the sheet.
    // Each row with another number is slow to read, so it stops one row after the most that we accept.
    return parse(text, { relax_column_count: true, record_delimiter: '\n', to: maxRows + 2 });
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    const line = typeof error.lines === 'number' ? ` near line ${error.lines}` : '';
    throw new BadFile(`The file is damaged: a quotation mark is wrong or missing${line}.`);
  }
}

const list = (names: string[]): string => {
  const shown = names.slice(0, 10).map((name) => `"${printable(name, 40)}"`);
  return shown.join(', ') + (names.length > 10 ? ` and ${names.length - 10} more` : '');
};

function checkHeader(header: string[]): void {
  const named = header.filter((name) => name !== '');
  const missing = columns.filter((name) => !named.includes(name));
  if (missing.length === columns.length) {
    throw new BadFile(
      'The first row does not hold our column names, with commas between them. ' +
        'Is this the Stations tab, downloaded as comma-separated values?',
    );
  }
  if (missing.length > 0) throw new BadFile(`These columns are missing: ${list(missing)}.`);
  const twice = columns.filter((name) => named.indexOf(name) !== named.lastIndexOf(name));
  if (twice.length > 0) throw new BadFile(`These columns are there twice: ${list(twice)}.`);
  const unknown = named.filter((name) => !(columns as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new BadFile(`These columns are not ours: ${list(unknown)}. Take them out of the tab.`);
  }
}

/** Throws BadFile when the file as a whole cannot be trusted. Then nothing in it is used. */
export function readStationFile(bytes: Uint8Array): StationFile {
  const text = decode(bytes);
  // The names come first, because their message helps more than one about quotation marks.
  checkHeader((split(text.split('\n', 1)[0]!)[0] ?? []).map(tidy));
  const [first = [], ...records] = split(text);
  const header = first.map(tidy);
  if (records.length > maxRows) {
    throw new BadFile(`The file has more than ${maxRows} rows, with the empty ones counted.`);
  }

  const rows: SheetRow[] = [];
  const uneven: number[] = [];
  for (const [index, record] of records.entries()) {
    const row = index + 2;
    const values = record.map(tidy);
    if (values.every((value) => value === '')) continue;
    // A value under a column without a name would be lost.
    const loose = header.some((name, i) => name === '' && values[i] !== '');
    if (values.length !== header.length || loose) uneven.push(row);
    else {
      const cells = Object.fromEntries(columns.map((name) => [name, values[header.indexOf(name)]]));
      rows.push({ row, cells: cells as Record<Column, string> });
    }
  }
  if (uneven.length > 0) {
    const some = uneven.slice(0, 10).join(', ') + (uneven.length > 10 ? ' and more' : '');
    throw new BadFile(`The file is damaged: the cells do not fit the columns in row ${some}.`);
  }
  if (rows.length === 0) throw new BadFile('The file has column names but no stations.');
  return { sha256: sha256(bytes), rows };
}
