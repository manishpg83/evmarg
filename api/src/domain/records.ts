// One station as one source describes it, and what differs between two versions of it.

export interface StationConnector {
  /** A code from connector_type. */
  type: string;
  typeAsSupplied: string | null;
  powerKw: number | null;
  quantity: number | null;
}

export interface StationCheck {
  /** Always the same day as confirmedOn. */
  checkedOn: string;
  method: 'in_person' | 'operator';
  /** Staff codes. Null only when read back after the names were cleared (24 months). */
  collector: string | null;
  reviewer: string | null;
  reviewedOn: string;
  permissionRef: string | null;
  evidenceRef: string | null;
}

export interface StationRecord {
  /** Our station ID, in capitals. */
  id: string;
  sourceRef: string;
  /** Area slug. Find it with areaAt(). */
  area: string;
  name: string;
  address: string | null;
  pinCode: string | null;
  lat: number;
  lon: number;
  roadName: string | null;
  direction: 'towards' | 'both' | 'unknown' | null;
  towards: string | null;
  /** Network slug, from networkForSpelling(). Null means "Network not known". */
  network: string | null;
  networkAsSupplied: string | null;
  operator: string | null;
  chargingPoints: number | null;
  status: 'operational' | 'out_of_service' | 'unknown' | 'removed';
  access: 'open' | 'customers_only' | 'paid_entry' | 'private' | null;
  openingHours: string | null;
  priceText: string | null;
  priceSeenOn: string | null;
  networkStationRef: string | null;
  vehiclesServed: 'car' | 'light_only' | null;
  findingNote: string | null;
  licence: string | null;
  confirmedOn: string | null;
  connectors: StationConnector[];
  /** Required for our own list, null for any other source. */
  check: StationCheck | null;
}

export interface Change {
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

const plainFields = [
  'sourceRef',
  'area',
  'name',
  'address',
  'pinCode',
  'lat',
  'lon',
  'roadName',
  'direction',
  'towards',
  'network',
  'networkAsSupplied',
  'operator',
  'chargingPoints',
  'status',
  'access',
  'openingHours',
  'priceText',
  'priceSeenOn',
  'networkStationRef',
  'vehiclesServed',
  'findingNote',
  'licence',
  'confirmedOn',
] as const satisfies (keyof StationRecord)[];

const asText = (value: string | number | null): string | null =>
  value === null ? null : String(value);

/** The order of connectors in a file means nothing. */
function connectorsText(connectors: StationConnector[]): string {
  return connectors
    .map(({ type, typeAsSupplied, powerKw, quantity }) => {
      const spelling = typeAsSupplied === null ? '' : ` (${typeAsSupplied})`;
      return `${type}${spelling} ${powerKw ?? 'unknown'} kW x${quantity ?? 'unknown'}`;
    })
    .sort()
    .join(', ');
}

/** Without the people: their names must be able to disappear from the history after 24 months. */
function checkText(check: StationCheck | null): string | null {
  if (!check) return null;
  const { checkedOn, method, reviewedOn, permissionRef, evidenceRef } = check;
  return [
    `${method} ${checkedOn}`,
    `reviewed ${reviewedOn}`,
    permissionRef && `permission ${permissionRef}`,
    evidenceRef && `evidence ${evidenceRef}`,
  ]
    .filter(Boolean)
    .join(', ');
}

const differs = (held: string | null | undefined, next: string | null | undefined): boolean =>
  typeof held === 'string' && held !== next;

/** Every field that saving the second version would change. Empty when they are the same. */
export function stationChanges(held: StationRecord, next: StationRecord): Change[] {
  const changes: Change[] = plainFields
    .filter((field) => held[field] !== next[field])
    .map((field) => ({
      field,
      oldValue: asText(held[field]),
      newValue: asText(next[field]),
    }));
  const compare = (field: string, oldValue: string | null, newValue: string | null): void => {
    if (oldValue !== newValue) changes.push({ field, oldValue, newValue });
  };
  compare('connectors', connectorsText(held.connectors), connectorsText(next.connectors));
  compare('check', checkText(held.check), checkText(next.check));
  if (
    checkText(held.check) === checkText(next.check) &&
    (differs(held.check?.collector, next.check?.collector) ||
      differs(held.check?.reviewer, next.check?.reviewer))
  ) {
    changes.push({ field: 'checkedBy', oldValue: null, newValue: null });
  }
  return changes;
}
