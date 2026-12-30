// Checks one row of the sheet and makes a station of it (BR-7, BR-18, AC-81, AC-82, AC-116).
// No message repeats what is in a cell: a staff code or a phone number can stand in the wrong column,
// and the report is kept for longer than names may be.
import { areaAt, contains, type Area, type State } from '../domain/areas.ts';
import { dateInIndia, daysBetween, earliestDate, isDate } from '../domain/dates.ts';
import type { StationCheck, StationConnector, StationRecord } from '../domain/records.ts';
import { networkKey } from '../domain/text.ts';
import { choices, columns, connectorNumbers, networkNotKnown, type Column } from './columns.ts';
import type { SheetRow } from './read-csv.ts';
import { mayBePersonal, noteProblem, textProblem } from './text.ts';

/** What the rows are checked against. All of it is read in one transaction. */
export interface Known {
  today: string;
  source: { code: string; name: string; own: boolean; licenceName: string | null };
  states: State[];
  /** Connector codes by every form in which they may be written. See typeKey. */
  connectorTypes: Map<string, string>;
  /** Network slugs by networkKey. */
  networks: Map<string, string>;
  /** Staff codes, with the moment somebody left. */
  staff: Map<string, Date | null>;
}

export interface CheckedRow {
  row: number;
  /** Null when the cell does not hold a station ID. */
  id: string | null;
  /** Only the ID is filled in. The sheet lists IDs in advance. */
  notFilledIn: boolean;
  /** Not empty means rejected. */
  problems: string[];
  /** Null when rejected. network is null for a spelling in newNetwork. */
  record: StationRecord | null;
  newNetwork: string | null;
  noteLeftOut: string | null;
  otherTypes: string[];
  /** Only for an outside source. Our own list must say "not known" (section 8.4). */
  blankPower: string[];
  /** For a person to look at. The row is accepted. */
  remarks: string[];
  duplicateOf: string | null;
  separateFrom: string[];
}

const idPattern = /^[A-Z0-9-]{1,20}$/;

const choiceKey = (text: string): string => text.toLowerCase().replaceAll('_', ' ');

export const typeKey = (text: string): string =>
  text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** The code, the label, and the label without what is in brackets. */
export const typeKeys = ({ code, label }: { code: string; label: string }): string[] => [
  ...new Set([code, label, label.replace(/\(.*\)/, '')].map(typeKey)),
];

const nameOrSlug = (text: string, { name, slug }: { name: string; slug: string }): boolean =>
  text === slug || networkKey(text) === networkKey(name);

export function checkRow({ row, cells }: SheetRow, known: Known): CheckedRow {
  const { source, today } = known;
  const problems: string[] = [];
  const remarks: string[] = [];
  const bad = (column: Column, message: string): null => {
    problems.push(`${column} ${message}`);
    return null;
  };

  const isStaffCode = (value: string): boolean =>
    [...known.staff.keys()].some((code) => code.toUpperCase() === value.toUpperCase());

  /** Free text. Null when it is empty or wrong. */
  const text = (column: Column, limit: number, required = false): string | null => {
    const value = cells[column];
    if (value === '') return required ? bad(column, 'is missing') : null;
    const problem = textProblem(value, limit);
    if (problem) return bad(column, problem);
    // It would be kept in the report, and drivers would see most of these columns.
    if (column !== 'collector' && column !== 'reviewer' && isStaffCode(value)) {
      return bad(column, 'is a staff code. Is it in the wrong column? If not, add a word to it');
    }
    return value;
  };
  const publicText = (column: Column, limit: number, required = false): string | null => {
    const value = text(column, limit, required);
    if (value !== null && mayBePersonal(value)) {
      remarks.push(`${column} may hold a phone number, an email address or a vehicle number`);
    }
    return value;
  };
  const choice = <K extends keyof typeof choices>(
    column: K,
    required: boolean,
  ): (typeof choices)[K][keyof (typeof choices)[K]] | null => {
    const value = cells[column];
    if (value === '') return required ? bad(column, 'is missing') : null;
    const options = Object.entries(choices[column]);
    const found = options.find(([label, code]) =>
      [choiceKey(label), choiceKey(code)].includes(choiceKey(value)),
    );
    if (found) return found[1] as (typeof choices)[K][keyof (typeof choices)[K]];
    return bad(column, `must be one of: ${options.map(([label]) => label).join(', ')}`);
  };
  const date = (column: Column, required: boolean): string | null => {
    const value = cells[column];
    if (value === '') return required ? bad(column, 'is missing') : null;
    if (!isDate(value)) {
      return bad(column, 'must be a date written YYYY-MM-DD, such as 2026-01-31');
    }
    return value > today ? bad(column, 'is in the future') : value;
  };
  /** The date of a check or a price. The limit is only for our own list (BR-7). */
  const dateSeen = (column: 'checked_on' | 'price_seen_on', required: boolean): string | null => {
    const value = date(column, required);
    if (value === null || !source.own || value >= earliestDate) return value;
    return bad(column, `is before ${earliestDate}, the earliest date that we accept`);
  };
  const whole = (column: Column, required: boolean): number | null => {
    const value = cells[column];
    if (value === '') return required ? bad(column, 'is missing') : null;
    if (/^0*[1-9][0-9]{0,2}$/.test(value)) return Number(value);
    return bad(column, 'must be a whole number from 1 to 999');
  };
  const decimal = (column: Column, limit: number): number | null => {
    const value = cells[column];
    if (value === '') return bad(column, 'is missing');
    const number = /^-?[0-9]{1,3}(\.[0-9]{1,20})?$/.test(value) ? Number(value) + 0 : NaN;
    if (Math.abs(number) <= limit) return number;
    return bad(column, `must be a number from -${limit} to ${limit}, with a point, such as 1.2345`);
  };

  const readId = (): string | null => {
    const value = cells.station_id.toUpperCase();
    if (value === '') return bad('station_id', 'is missing');
    if (!idPattern.test(value)) {
      return bad('station_id', 'must be 1 to 20 letters, digits or hyphens, such as GJ0001');
    }
    // It is part of a public web address. For another source it is the ID that the source uses.
    if (source.own && /[0-9]{7}/.test(value.replaceAll('-', ''))) {
      return bad('station_id', 'has 7 or more digits in a row, like a phone number');
    }
    if (known.staff.has(value)) return bad('station_id', 'is a staff code, not a station ID');
    return value;
  };

  const id = readId();
  const result: CheckedRow = {
    row,
    id,
    notFilledIn: id !== null && columns.every((c) => c === 'station_id' || cells[c] === ''),
    problems,
    record: null,
    newNetwork: null,
    noteLeftOut: null,
    otherTypes: [],
    blankPower: [],
    remarks,
    duplicateOf: null,
    separateFrom: [],
  };
  if (result.notFilledIn) return result;

  const howChecked = choiceKey(cells.how_checked);
  const readPosition = (): { lat: number; lon: number; area: Area } | null => {
    const lat = decimal('latitude', 90);
    const lon = decimal('longitude', 180);
    const accuracy = cells.accuracy_m;
    if (accuracy !== '') {
      if (!/^[0-9]{1,6}(\.[0-9]{1,10})?$/.test(accuracy)) bad('accuracy_m', 'must be a number');
      else if (Number(accuracy) > 20) {
        bad('accuracy_m', 'is more than 20. Stand at the charger and take the position again');
      }
    } else if (source.own && !['by the operator', 'operator'].includes(howChecked)) {
      bad('accuracy_m', 'is missing');
    }
    if (source.own) {
      if (cells.state === '') bad('state', 'is missing');
      if (cells.area === '') bad('area', 'is missing');
    }
    if (lat === null || lon === null) return null;

    const found = areaAt(known.states, { lat, lon });
    if (!found) {
      const swapped = Math.abs(lon) <= 90 && areaAt(known.states, { lat: lon, lon: lat });
      const hint = swapped ? '. They look swapped' : '';
      problems.push(`latitude and longitude are in no area that we hold${hint}`);
      return null;
    }
    const { state, area } = found;
    if (cells.state !== '' && !nameOrSlug(cells.state, state)) {
      bad('state', `does not fit the position, which is in ${state.name}`);
    }
    if (cells.area !== '' && !nameOrSlug(cells.area, area)) {
      // Where two areas overlap, the sheet may name either. BR-19 decides.
      const named = state.areas.find((other) => nameOrSlug(cells.area, other));
      if (named && contains(named.boundary, { lat, lon })) {
        remarks.push(`area is saved as ${area.name}, because two areas overlap here`);
      } else bad('area', `does not fit the position, which is in ${area.name}`);
    }
    return { lat, lon, area };
  };

  const readConnectors = (): StationConnector[] => {
    const connectors: StationConnector[] = [];
    let anything = false;
    for (const n of connectorNumbers) {
      const typeColumn: Column = `connector_${n}_type`;
      const powerColumn: Column = `connector_${n}_power_kw`;
      const quantityColumn: Column = `connector_${n}_quantity`;
      const power = cells[powerColumn];
      if (cells[typeColumn] === '' && power === '' && cells[quantityColumn] === '') continue;
      anything = true;
      const supplied = text(typeColumn, 60, true);
      const quantity = whole(quantityColumn, source.own);
      let powerKw: number | null = null;
      if (power === '') {
        if (source.own) {
          bad(powerColumn, 'is missing. Write the number from the label, or "not known"');
        } else result.blankPower.push(typeColumn.replace('_type', ''));
      } else if (!['not known', 'unknown'].includes(choiceKey(power))) {
        powerKw = /^[0-9]{1,6}(\.[0-9]{1,10})?$/.test(power) ? Number(power) : NaN;
        if (!(powerKw > 0 && powerKw <= 1000)) {
          bad(
            powerColumn,
            'must be "not known", or a number above 0 and at most 1000, without "kW"',
          );
        }
      }
      if (supplied === null) continue;
      const code = known.connectorTypes.get(typeKey(supplied));
      if (code === undefined) result.otherTypes.push(supplied);
      connectors.push({
        type: code ?? 'OTHER',
        typeAsSupplied: code === undefined ? supplied : null,
        powerKw,
        quantity,
      });
    }
    if (!anything) bad('connector_1_type', 'is missing. A station needs at least one connector');
    return connectors;
  };

  const readNetwork = (): { slug: string | null; supplied: string | null } => {
    const none = { slug: null, supplied: null };
    const supplied = publicText('network', 80, source.own);
    if (supplied === null) return none;
    const key = networkKey(supplied);
    if ([networkKey(networkNotKnown), 'not known', 'unknown'].includes(key)) return none;
    if (!/[\p{L}\p{N}]/u.test(supplied)) {
      bad('network', `must be a name, or "${networkNotKnown}"`);
      return none;
    }
    const slug = known.networks.get(key) ?? null;
    if (slug === null) result.newNetwork = supplied;
    return { slug, supplied };
  };

  const person = (column: 'collector' | 'reviewer', on: string | null): string | null => {
    const code = text(column, 40, true);
    if (code === null) return null;
    const left = known.staff.get(code);
    if (left === undefined) return bad(column, 'is not a code in our staff list');
    if (left && on !== null && dateInIndia(left) < on) {
      return bad(column, 'had already left on that date');
    }
    return code;
  };

  const readCheck = (checkedOn: string | null): StationCheck | null => {
    const method = ['by phone', 'phone'].includes(howChecked)
      ? bad(
          'how_checked',
          'is "By phone". A phone call is not a check: visit, or get it in writing',
        )
      : choice('how_checked', true);
    const reviewedOn = date('reviewed_on', true);
    if (checkedOn !== null && reviewedOn !== null && reviewedOn < checkedOn) {
      bad('reviewed_on', 'is before checked_on');
    }
    const collector = person('collector', checkedOn);
    const reviewer = person('reviewer', reviewedOn);
    if (cells.collector !== '' && cells.collector === cells.reviewer) {
      bad('reviewer', 'must be a different person from the collector');
    }
    const from = choice('source', true);
    if (from !== null && method !== null && from !== method) {
      bad('source', 'does not fit how_checked: "Own check" is for "In person"');
    }
    const permissionRef = text('permission_ref', 200);
    if (method === 'operator' && cells.permission_ref === '') {
      bad('permission_ref', 'is missing. The operator must allow us to publish, in writing');
    }
    const evidenceRef = text('evidence_ref', 200, true);
    if (!checkedOn || !method || !reviewedOn) return null;
    return { checkedOn, method, collector, reviewer, reviewedOn, permissionRef, evidenceRef };
  };

  const position = readPosition();
  const name = publicText('name', 150, true);
  const address = publicText('address', 300, source.own);
  const pinCode = cells.pin_code.replaceAll(' ', '') || null;
  if (pinCode === null && source.own) bad('pin_code', 'is missing');
  if (pinCode !== null && !/^[0-9]{6}$/.test(pinCode)) bad('pin_code', 'must be 6 digits');

  const onHighway = source.own && position?.area.type === 'highway';
  const roadName = publicText('road', 100, onHighway);
  const direction = choice('direction', onHighway);
  const towards = publicText('towards', 100, direction === 'towards');
  const directionRead = direction !== null || cells.direction === '';
  if (cells.towards !== '' && directionRead && direction !== 'towards') {
    bad('towards', 'names a place, so direction must be "towards"');
  }

  const network = readNetwork();
  const operator = publicText('operator', 100);
  const connectors = readConnectors();
  const chargingPoints = whole('charging_points', source.own);
  const status = choice('status', true);
  const access = choice('access', source.own);
  const openingHours = publicText('opening_hours', 200);
  const priceText = publicText('price', 200);
  const priceSeenOn = dateSeen('price_seen_on', false);
  if (cells.price !== '' && cells.price_seen_on === '') {
    bad('price_seen_on', 'is missing. A price needs the date it was seen');
  }
  if (cells.price === '' && cells.price_seen_on !== '') {
    bad('price', 'is missing, but it has a date');
  }
  const networkStationRef = text('printed_number', 60);
  const vehiclesServed = choice('vehicles_served', false);
  const confirmedOn = dateSeen('checked_on', source.own);
  const licence = text('licence', 200, true);

  let check: StationCheck | null = null;
  if (source.own) check = readCheck(confirmedOn);
  else {
    if (cells.source === '') bad('source', 'is missing');
    else if (!nameOrSlug(cells.source, { name: source.name, slug: source.code })) {
      bad('source', `must be ${source.name}, because this import is for that source`);
    }
    // Records under other terms are left out (BR-22).
    if (licence !== null && source.licenceName !== null && licence !== source.licenceName) {
      bad('licence', `must be ${source.licenceName}. We may not use records under other terms`);
    }
  }

  let findingNote: string | null = null;
  if (cells.finding_note !== '') {
    result.noteLeftOut = source.own
      ? (noteProblem(cells.finding_note) ??
        (isStaffCode(cells.finding_note) ? 'is a staff code' : null))
      : 'comes from an outside source, and we do not keep those';
    if (result.noteLeftOut === null) {
      findingNote = cells.finding_note;
      if (mayBePersonal(findingNote)) {
        remarks.push('finding_note may hold a phone number, an address or a vehicle number');
      }
    }
  }

  const readIds = (column: 'duplicate_of' | 'separate_from'): string[] => {
    const ids = [...new Set(cells[column].toUpperCase().split(/[\s,;]+/))].filter(Boolean);
    if (!ids.every((other) => idPattern.test(other))) {
      bad(column, 'must hold station IDs, with commas between them');
      return [];
    }
    if (id !== null && ids.includes(id)) bad(column, 'names the station itself');
    return ids;
  };
  const duplicateOf = readIds('duplicate_of');
  result.separateFrom = readIds('separate_from');
  if (duplicateOf.length > 1) bad('duplicate_of', 'must hold one station ID');
  result.duplicateOf = duplicateOf[0] ?? null;
  if (result.duplicateOf !== null && result.separateFrom.includes(result.duplicateOf)) {
    bad('separate_from', 'and duplicate_of name the same station. Clear one of them');
  }

  if (problems.length > 0 || !id || !position || !name || !status) return result;
  if (source.own && confirmedOn !== null && daysBetween(confirmedOn, today) > 365) {
    remarks.push('was checked more than 365 days ago, so drivers do not see it');
  }
  result.record = {
    id,
    sourceRef: id,
    area: position.area.slug,
    name,
    address,
    pinCode,
    lat: position.lat,
    lon: position.lon,
    roadName,
    direction,
    towards,
    network: network.slug,
    networkAsSupplied: network.supplied,
    operator,
    chargingPoints,
    status,
    access,
    openingHours,
    priceText,
    priceSeenOn,
    networkStationRef,
    vehiclesServed,
    findingNote,
    licence,
    confirmedOn,
    connectors,
    check,
  };
  return result;
}
