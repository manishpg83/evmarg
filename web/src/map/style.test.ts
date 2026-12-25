import { layers, namedFlavor } from '@protomaps/basemaps';
import {
  featureFilter,
  validateStyleMin,
  type FilterSpecification,
} from '@maplibre/maplibre-gl-style-spec';
import { expect, test } from 'vitest';
import { mapStyle } from './style.ts';

const file = { tiles: 'evmarg-map-1://tile/{z}/{x}/{y}', minZoom: 7, maxZoom: 15 };
const style = mapStyle(file, 'en');
interface Layer {
  id: string;
  'source-layer'?: string;
  filter?: FilterSpecification;
}
const drawn = style.layers as Layer[];

/** The layers that would draw a feature of the map file with these values */
function drawing(all: Layer[], part: string, properties: Record<string, unknown>): string[] {
  return all
    .filter((layer) => layer['source-layer'] === part)
    .filter(({ filter }) =>
      [1, 2, 3].some((type) =>
        [7, 10, 15, 18].some((zoom) =>
          featureFilter(filter as FilterSpecification, 'filter').filter({ zoom }, {
            type,
            properties,
          } as never),
        ),
      ),
    )
    .map(({ id }) => id);
}

test('MapLibre accepts the style', () => {
  expect(validateStyleMin(style)).toEqual([]);
});

// architecture.md, section 3, "Showing maps of India". Do not loosen this test.
test('no boundary is drawn, and no country or state is named', () => {
  expect(drawn.filter((layer) => layer['source-layer'] === 'boundaries')).toEqual([]);
  expect(JSON.stringify(style)).not.toMatch(/boundar|country|region_|"region"\]/i);
  for (const kind of ['country', 'region', 'state', 'county', 'district', 'disputed']) {
    expect(drawing(drawn, 'places', { kind }), kind).toEqual([]);
    expect(drawing(drawn, 'boundaries', { kind, kind_detail: 2 }), kind).toEqual([]);
  }
  expect([...new Set(drawn.map((layer) => layer['source-layer'] ?? layer.id))].sort()).toEqual([
    'background',
    'buildings',
    'earth',
    'landuse',
    'places',
    'roads',
    'water',
  ]);
});

test('the check above can fail: the package itself does draw them', () => {
  const all = layers('region', namedFlavor('light'), { lang: 'en' }) as Layer[];
  expect(drawing(all, 'boundaries', { kind: 'country', kind_detail: 2 })).not.toEqual([]);
  expect(drawing(all, 'places', { kind: 'country' })).toEqual(['places_country']);
  expect(drawing(all, 'places', { kind: 'region' })).toEqual(['places_region']);
});

test('towns, parts of towns and roads are drawn', () => {
  expect(drawing(drawn, 'places', { kind: 'locality' })).toEqual(['places_locality']);
  expect(drawing(drawn, 'places', { kind: 'neighbourhood' })).toEqual(['places_subplace']);
  expect(drawing(drawn, 'roads', { kind: 'highway', shield_text: 'NH48' })).toContain(
    'roads_shields',
  );
});

test.each(['en', 'hi'])('names in "%s" need no server: no fonts, no pictures', (language) => {
  const text = JSON.stringify(mapStyle(file, language));
  expect(text).not.toMatch(/https?:|"glyphs"|"sprite"|icon-image|text-transform|letter-spacing/);
});

test.each(['en', 'hi'])('AC-70: names in "%s" are ordinary letters, not codes', (language) => {
  // The package reads "pgf:name" and others. Those are codes for a font of Protomaps.
  const theirs = JSON.stringify(layers('region', namedFlavor('light'), { lang: language }));
  expect(theirs).toContain('"pgf:name');
  const text = JSON.stringify(mapStyle(file, language));
  expect(text).not.toContain('pgf:');
  expect(text).toContain(`["get","name:${language}"]`);
});
