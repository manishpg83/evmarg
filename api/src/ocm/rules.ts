// What happens to each record of the export (BR-25, and the tables in section 6 of the architecture).
import { dateInIndia, isDate } from '../domain/dates.ts';
import type { Point } from '../domain/distance.ts';
import { ownProvider, type ExportFile, type Names, type RawRecord } from './record.ts';
import { isInside, stateSays, type Region } from './region.ts';
import { cleanAddress, cleanText } from './text.ts';

/** In every field, null is "Not known". */
export interface LeadConnector {
  typeId: number | null;
  title: string | null;
  /** One of our types. */
  code: 'CCS2' | 'TYPE_2' | 'CHADEMO' | 'OTHER' | null;
  powerKw: number | null;
  quantity: number | null;
}

export interface Lead extends Point {
  /** Open Charge Map's ID, only digits. */
  ref: string;
  title: string;
  address: string | null;
  /** As supplied. The flag "State to check" is worked out from it. */
  state: string | null;
  operatorId: number | null;
  operator: string | null;
  connectors: LeadConnector[];
  status: string | null;
  /** The day in India on which Open Charge Map last updated the status. */
  updatedOn: string | null;
}

/** A record for a person to look at. title and address are null when they are missing or refused. */
interface NotUsed {
  ref: string;
  title: string | null;
  address: string | null;
  reasons: string[];
}

export type Decision =
  | { result: 'save'; ref: string; lead: Lead }
  /** It cannot be read or is not valid. A version we hold stays, without a new mark. */
  | ({ result: 'rejected' } & NotUsed)
  /** It says Gujarat, and its coordinates do not (AC-125). A version we hold stays as well. */
  | ({ result: 'misplaced' } & NotUsed)
  /** A version we hold is marked. Only a record with counted is in the numbers of the report. */
  | { result: 'left_out'; ref: string; why: 'provider' | 'state' | 'place'; counted: boolean };

const codes = new Map<number, LeadConnector['code']>([
  [33, 'CCS2'],
  [25, 'TYPE_2'],
  [1036, 'TYPE_2'],
  [2, 'CHADEMO'],
]);

/** "(Unknown Operator)" */
const unknownOperator = 1;
// The largest number that the database column holds.
const largestId = 2_147_483_647;
// Far above the real export for India of 2026-12-27, which has at most 11 entries in a record and a
// quantity of at most 600.
const mostConnectors = 100;
const largestQuantity = 10_000;

function pointOf({ lat, lon }: RawRecord): Point | string {
  if ((lat ?? null) === null || (lon ?? null) === null) return 'has no coordinates';
  if (typeof lat !== 'number' || typeof lon !== 'number')
    return 'has coordinates that are not valid';
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return 'has coordinates that are not valid';
  // Without "+ 0", minus zero would look like a change after it was stored.
  return { lat: lat + 0, lon: lon + 0 };
}

function dayOf(moment: unknown): string | null {
  const form = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:\d{2})?$/;
  const [, time, zone = 'Z'] = (typeof moment === 'string' && form.exec(moment)) || [];
  const date = new Date(`${time}${zone}`);
  if (time === undefined || Number.isNaN(date.getTime())) return null;
  const day = dateInIndia(date);
  return isDate(day) ? day : null;
}

function readLead(
  ref: string,
  raw: RawRecord,
  point: Point,
  names: Names,
): { lead: Lead } | { reasons: string[] } {
  const reasons: string[] = [];
  const title = cleanText(raw.title);
  const address = cleanAddress(raw.addressParts);
  if (title.problem !== null) reasons.push(`title ${title.problem}`);
  else if (title.text === '') reasons.push('title is missing');
  if (address.problem !== null) reasons.push(`address ${address.problem}`);

  /** Null when Open Charge Map does not know it either. */
  const named = (
    field: string,
    id: unknown,
    unknownId: number,
    titles: Map<number, string>,
  ): { id: number; title: string } | null => {
    if (id === undefined || id === null || id === unknownId) return null;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > largestId) {
      reasons.push(`${field} is not a valid ID`);
      return null;
    }
    return { id, title: titles.get(id) ?? `ID ${id}` };
  };

  if (raw.connections.length === 0) reasons.push('has no connector entry');
  const tooMany = raw.connections.length > mostConnectors;
  if (tooMany) reasons.push(`has more than ${mostConnectors} connector entries`);
  // One reason is enough then, instead of one for each entry.
  const entries = tooMany ? [] : raw.connections;
  const connectors = entries.map(({ typeId, powerKw, quantity }, index): LeadConnector => {
    const field = `connector ${index + 1}`;
    const type = named(`${field} type`, typeId, 0, names.connectorTypes);
    const power = powerKw ?? null;
    if (power !== null && !(typeof power === 'number' && power > 0 && power <= 1000)) {
      reasons.push(`${field} power is not above 0 and at most 1,000 kW`);
    }
    const isCount =
      typeof quantity === 'number' &&
      Number.isInteger(quantity) &&
      quantity > 0 &&
      quantity <= largestQuantity;
    return {
      typeId: type?.id ?? null,
      title: type?.title ?? null,
      code: type && (codes.get(type.id) ?? 'OTHER'),
      powerKw: power as number | null,
      quantity: isCount ? quantity : null,
    };
  });
  const operator = named('operator', raw.operatorId, unknownOperator, names.operators);
  const status = named('status', raw.statusId, 0, names.statuses);

  if (reasons.length > 0 || !title.text) return { reasons };
  return {
    lead: {
      ref,
      title: title.text,
      address: address.text || null,
      ...point,
      state: cleanText(raw.state).text || null,
      operatorId: operator?.id ?? null,
      operator: operator?.title ?? null,
      connectors,
      status: status?.title ?? null,
      updatedOn: dayOf(raw.updatedAt),
    },
  };
}

/** The first rule that fits decides. */
function decide({ id, record: raw }: ExportFile, names: Names, region: Region): Decision {
  const ref = String(id);
  if (!raw) {
    const reasons = ['cannot be read, or the ID inside is not the one in its file name'];
    return { result: 'rejected', ref, title: null, address: null, reasons };
  }
  const point = pointOf(raw);
  const inside = typeof point !== 'string' && isInside(region, point);
  const says = stateSays(region, cleanText(raw.state).text);
  if (raw.providerId !== ownProvider) {
    return { result: 'left_out', ref, why: 'provider', counted: inside && says !== 'other' };
  }
  const notUsed = (reasons: string[]): NotUsed => ({
    ref,
    title: cleanText(raw.title).text || null,
    address: cleanAddress(raw.addressParts).text || null,
    reasons,
  });
  if (!inside && says === 'this') {
    const reason =
      typeof point === 'string'
        ? point
        : `has coordinates outside ${region.names[0]}: ${point.lat}, ${point.lon}`;
    return { result: 'misplaced', ...notUsed([reason]) };
  }
  if (typeof point === 'string' || !inside) {
    return { result: 'left_out', ref, why: 'place', counted: false };
  }
  if (says === 'other') return { result: 'left_out', ref, why: 'state', counted: true };
  const read = readLead(ref, raw, point, names);
  if ('reasons' in read) return { result: 'rejected', ...notUsed(read.reasons) };
  return { result: 'save', ref, lead: read.lead };
}

/** One decision for each file, in the order of their IDs. */
export function decideAll(
  { files, names }: { files: ExportFile[]; names: Names },
  region: Region,
): Decision[] {
  return files.toSorted((a, b) => a.id - b.id).map((file) => decide(file, names, region));
}
