// What counts as Gujarat (BR-25).
import { contains, type Boundary, type State } from '../domain/areas.ts';
import type { Box, Point } from '../domain/distance.ts';

export interface Region {
  /** What a state field says when it names this state. */
  names: string[];
  /** The state's boundary once we hold one. The report says which of the two was used. */
  shape: { kind: 'boundary'; boundary: Boundary } | { kind: 'box'; box: Box };
}

/** Stands in until we hold a boundary. It also covers parts of the neighbouring states. */
const roughBox: Box = { south: 20.0, north: 24.8, west: 68.0, east: 74.6 };

/** From loadStates(). */
export function gujarat(states: Pick<State, 'slug' | 'boundary'>[]): Region {
  const held = states.find(({ slug }) => slug === 'gujarat');
  return {
    names: ['Gujarat', 'GJ'],
    shape: held ? { kind: 'boundary', boundary: held.boundary } : { kind: 'box', box: roughBox },
  };
}

export function isInside({ shape }: Region, point: Point): boolean {
  if (shape.kind === 'boundary') return contains(shape.boundary, point);
  const { south, north, west, east } = shape.box;
  return point.lat >= south && point.lat <= north && point.lon >= west && point.lon <= east;
}

// 28 states, 8 union territories, and former names that are still in use.
const statesOfIndia = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
  'Orissa',
  'Pondicherry',
  'Uttaranchal',
  'Dadra and Nagar Haveli',
  'Daman and Diu',
];

const nameKey = (name: string): string =>
  name.replaceAll('&', ' and ').replace(/\s+/g, ' ').trim().toLowerCase();
const stateKeys = new Set(statesOfIndia.map(nameKey));

export type StateSays = 'this' | 'other' | 'unclear';

/** What a state field says. "unclear" is an empty field, or no name of a state of India. */
export function stateSays({ names }: Region, state: string | null): StateSays {
  const key = nameKey(state ?? '');
  if (names.some((name) => nameKey(name) === key)) return 'this';
  return stateKeys.has(key) ? 'other' : 'unclear';
}
