// QA tests for T9: the area file through the real area rules, with a stand-in for the state (AC-88).
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { areaAt, boundaryProblem, type Boundary, type State } from '../../api/src/domain/areas.ts';

const file = JSON.parse(readFileSync(new URL('areas.geojson', import.meta.url), 'utf8')) as {
  features: { properties: Record<string, never>; geometry: Boundary }[];
};
const highway = file.features.find(
  ({ properties }) => properties['slug'] === 'ahmedabad-karjan-highway',
)!;
const state = {
  id: 1,
  slug: 'gujarat',
  name: 'Gujarat',
  boundary: highway.geometry,
  areas: [
    {
      id: 1,
      slug: 'ahmedabad-karjan-highway',
      type: 'highway',
      name: 'Highway',
      status: 'partly_covered',
      verifiedOn: null,
      boundary: highway.geometry,
      reference: { name: 'Start', lat: 22.929, lon: 72.595 },
    },
  ],
} satisfies State;

test('the importer check accepts every boundary', () => {
  expect(file.features.map(({ geometry }) => boundaryProblem(geometry))).toEqual(
    file.features.map(() => null),
  );
});

test.each([
  ['Aslali, on NH-48', true, 22.915, 72.59],
  ['Vasad, on NH-48', true, 22.4516, 73.0672],
  ['Por, on NH-48', true, 22.1376, 73.1873],
  ['Nadiad town', false, 22.6896, 72.8714],
  ['Bharuch', false, 21.708, 72.9957],
  ['inside the ring road', false, 22.996, 72.6],
])('%s in the highway area: %s', (_, inside, lat, lon) => {
  expect(areaAt([state], { lat, lon }) !== null).toBe(inside);
});
