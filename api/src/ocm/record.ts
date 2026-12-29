// Reads one file of the export and the names for its numbers. Only the fields named here are read.
// Comments, photos, contacts and everything else in a file are dropped at once.
import { ExportProblem } from './problem.ts';
import { cleanText } from './text.ts';

/** The fields we use, as they came. Nothing in them has been checked. */
export interface RawRecord {
  providerId: unknown;
  operatorId: unknown;
  statusId: unknown;
  updatedAt: unknown;
  title: unknown;
  /** Two address lines, town and postcode. */
  addressParts: unknown[];
  state: unknown;
  lat: unknown;
  lon: unknown;
  connections: { typeId: unknown; powerKw: unknown; quantity: unknown }[];
}

export interface ExportFile {
  /** From the file name. */
  id: number;
  /** Null when the file cannot be read as the record with this ID. */
  record: RawRecord | null;
}

type Fields = Record<string, unknown>;

/** The fields of an object, and none for anything else. */
const fieldsOf = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {};
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}

/** The number in OCM-<number>.json, or null for any other name. */
export function idInName(name: string): number | null {
  const [, digits] = /^OCM-([1-9][0-9]{0,9})\.json$/.exec(name) ?? [];
  return digits === undefined ? null : Number(digits);
}

export function readFile(id: number, bytes: Uint8Array): ExportFile {
  const file = fieldsOf(parseJson(bytes));
  if (file.ID !== id) return { id, record: null };
  const place = fieldsOf(file.AddressInfo);
  return {
    id,
    record: {
      providerId: file.DataProviderID,
      operatorId: file.OperatorID,
      statusId: file.StatusTypeID,
      updatedAt: file.DateLastStatusUpdate,
      title: place.Title,
      addressParts: [place.AddressLine1, place.AddressLine2, place.Town, place.Postcode],
      state: place.StateOrProvince,
      lat: place.Latitude,
      lon: place.Longitude,
      connections: listOf(file.Connections).map((entry) => {
        const { ConnectionTypeID, PowerKW, Quantity } = fieldsOf(entry);
        return { typeId: ConnectionTypeID, powerKw: PowerKW, quantity: Quantity };
      }),
    },
  };
}

/** Names by ID, from data/referencedata.json. */
export interface Names {
  operators: Map<number, string>;
  connectorTypes: Map<number, string>;
  statuses: Map<number, string>;
}

/** Open Charge Map's own contributors. */
export const ownProvider = 1;

function namesIn(list: unknown): Map<number, string> {
  if (!Array.isArray(list))
    throw new ExportProblem('The reference data has another form than usual.');
  const names = new Map<number, string>();
  for (const entry of list) {
    const { ID, Title } = fieldsOf(entry);
    const { text } = cleanText(Title);
    // Without a usable name the record shows "ID <number>".
    if (typeof ID === 'number' && text) names.set(ID, text);
  }
  return names;
}

/** Refuses the export when our reason to use its records is gone (AS-11). */
export function readReference(bytes: Uint8Array): Names {
  const data = fieldsOf(parseJson(bytes));
  const provider = listOf(data.DataProviders)
    .map(fieldsOf)
    .find(({ ID }) => ID === ownProvider);
  if (typeof provider?.License !== 'string' || !/\bCC[ -]BY 4\.0\b/i.test(provider.License)) {
    throw new ExportProblem(
      "The export no longer says that its own contributors' records are under CC BY 4.0. " +
        'Read its terms before the sync is used again.',
    );
  }
  return {
    operators: namesIn(data.Operators),
    connectorTypes: namesIn(data.ConnectionTypes),
    statuses: namesIn(data.StatusTypes),
  };
}
