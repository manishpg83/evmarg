// Our own list: a station fact may change only with a later review (BR-18, AC-32).
import type { Change, StationRecord } from '../domain/records.ts';

/** What stationChanges reports and is no station fact. Any other field counts, also a new one. */
const notFacts = new Set([
  'sourceRef',
  'area',
  // The network itself is compared. Another spelling of the same one is no change (BR-17).
  'networkAsSupplied',
  // Holds the review date too, so its other parts are compared below.
  'check',
  'checkedBy',
]);

const checkFacts = ['method', 'permissionRef', 'evidenceRef'] as const;

/** The columns of the sheet, where they have another name than the field. */
const columnOf: Record<string, string> = {
  pinCode: 'pin_code',
  lat: 'latitude',
  lon: 'longitude',
  roadName: 'road',
  chargingPoints: 'charging_points',
  openingHours: 'opening_hours',
  priceText: 'price',
  priceSeenOn: 'price_seen_on',
  networkStationRef: 'printed_number',
  vehiclesServed: 'vehicles_served',
  findingNote: 'finding_note',
  confirmedOn: 'checked_on',
  method: 'how_checked',
  permissionRef: 'permission_ref',
  evidenceRef: 'evidence_ref',
};

/**
 * Why the row is rejected, or null. Pass what stationChanges found between the two versions. The reason
 * names the columns and never what they hold.
 */
export function unreviewedChange(
  held: StationRecord,
  next: StationRecord,
  changes: Change[],
): string | null {
  if (!held.check || !next.check) return null;
  if (next.check.reviewedOn > held.check.reviewedOn) return null;
  const changed = [
    ...changes.map(({ field }) => field).filter((field) => !notFacts.has(field)),
    ...checkFacts.filter((field) => held.check![field] !== next.check![field]),
  ].map((field) => columnOf[field] ?? field);
  if (changed.length === 0) return null;
  return (
    `reviewed_on must be later than ${held.check.reviewedOn}, the review that we hold, because ` +
    `this changed: ${changed.join(', ')}`
  );
}
