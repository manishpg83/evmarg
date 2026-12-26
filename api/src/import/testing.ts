// Rows and files for the tests of the import. Everything in them is invented.
import { columns, type Column } from './columns.ts';

export const today = '2026-12-23';

export type Row = Partial<Record<Column, string>>;

/** A valid row of our own list in Test City, more than 1 km from every reference station. */
export const validRow: Row = {
  station_id: 'D1',
  state: 'Test State',
  area: 'Test City',
  name: 'Test station D1',
  address: 'Plot D1, Test Road, Test City',
  pin_code: '000000',
  latitude: '0.1000',
  longitude: '0.0000',
  accuracy_m: '8',
  network: 'N1',
  connector_1_type: 'CCS2',
  connector_1_quantity: '2',
  connector_1_power_kw: '60',
  charging_points: '2',
  status: 'Operational',
  access: 'Open to all',
  how_checked: 'In person',
  checked_on: '2026-12-20',
  collector: 'TEST-C1',
  reviewer: 'TEST-R1',
  reviewed_on: '2026-12-21',
  source: 'Own check',
  licence: 'Own check',
  evidence_ref: 'test-evidence',
};

export const row = (changes: Row = {}): Row => ({ ...validRow, ...changes });

// Not csvLine: a file from outside holds formulas as they are.
const line = (cells: readonly string[]): string =>
  `${cells.map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join()}\r\n`;

/** The file as Google Sheets writes it, with CRLF line endings. */
export function csvFile(rows: Row[], header: readonly string[] = columns): Buffer {
  const lines = rows.map((cells) => line(header.map((name) => cells[name as Column] ?? '')));
  return Buffer.from(line(header) + lines.join(''));
}
