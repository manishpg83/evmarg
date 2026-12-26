// The columns of the Stations tab and its lists of fixed choices (architecture, section 6).
// data/templates/set-up-sheet.gs holds the same names. A test compares the two.

export const connectorNumbers = [1, 2, 3, 4, 5, 6] as const;
type ConnectorNumber = (typeof connectorNumbers)[number];

const beforeConnectors = [
  'station_id',
  'state',
  'area',
  'name',
  'address',
  'pin_code',
  'latitude',
  'longitude',
  'accuracy_m',
  'road',
  'direction',
  'towards',
  'network',
  'operator',
] as const;

const afterConnectors = [
  'charging_points',
  'status',
  'access',
  'opening_hours',
  'price',
  'price_seen_on',
  'printed_number',
  'vehicles_served',
  'how_checked',
  'checked_on',
  'collector',
  'reviewer',
  'reviewed_on',
  'source',
  'licence',
  'permission_ref',
  'evidence_ref',
  'finding_note',
  'duplicate_of',
  'separate_from',
] as const;

export type Column =
  | (typeof beforeConnectors)[number]
  | (typeof afterConnectors)[number]
  | `connector_${ConnectorNumber}_${'type' | 'quantity' | 'power_kw'}`;

export const columns: readonly Column[] = [
  ...beforeConnectors,
  ...connectorNumbers.flatMap((n): Column[] => [
    `connector_${n}_type`,
    `connector_${n}_quantity`,
    `connector_${n}_power_kw`,
  ]),
  ...afterConnectors,
];

/** What the sheet offers, and what the database holds. The import accepts both. */
export const choices = {
  direction: { towards: 'towards', both: 'both', 'not known': 'unknown' },
  status: {
    Operational: 'operational',
    'Out of service': 'out_of_service',
    Unknown: 'unknown',
    Removed: 'removed',
  },
  access: {
    'Open to all': 'open',
    'Customers only': 'customers_only',
    'Paid entry': 'paid_entry',
    Private: 'private',
  },
  vehicles_served: { Cars: 'car', 'Two- and three-wheelers only': 'light_only' },
  how_checked: { 'In person': 'in_person', 'By the operator': 'operator' },
  // For our own list. A row from an outside source names that source instead.
  source: { 'Own check': 'in_person', 'Operator permission': 'operator' },
} as const;

export const networkNotKnown = 'Network not known';
