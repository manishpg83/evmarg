import { GRAYSCALE, layers, type Flavor } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

// How the map looks. NO BOUNDARIES: the site must not draw or name a country, state or district
// (architecture.md, section 3, "Showing maps of India"). Therefore only what is listed here gets
// through. style.test.ts checks it, also against what a new version of the package adds.
//
// There is no "sprite" and no "glyphs" in the style. The map then has no small pictures, and
// MapLibre draws names with the fonts of the device, so neither is asked for on any server.

/** Parts of the map file that are drawn. "boundaries" and "pois" (shops and so on) are left out. */
const drawnParts = new Set(['earth', 'landuse', 'water', 'roads', 'buildings', 'places']);
/** Names of places: towns, villages and parts of towns. Not "region" (states) or "country". */
const namedPlaces = new Set(['places_locality', 'places_subplace']);
/** Only arrows, which would be a picture. */
const pictureLayers = new Set(['roads_oneway']);

// Colours next to docs/design/tokens.css. No green, because green beside a charger reads as "free
// now" (tokens.css), so parks are grey.
const ink = '#4E5B62';
const land = '#EEF1F0';
const building = '#DFE3E3';
const area = '#E4E8E9';
const water = '#BFD0DC';
const road = '#FFFFFF';
const roadEdge = '#C2C9CB';
const mainRoadEdge = '#8D989D';

const flavor: Flavor = {
  ...GRAYSCALE,
  background: land,
  earth: land,
  park_a: area,
  park_b: area,
  hospital: area,
  industrial: area,
  school: area,
  wood_a: area,
  wood_b: area,
  pedestrian: area,
  scrub_a: area,
  scrub_b: area,
  glacier: land,
  sand: area,
  beach: area,
  aerodrome: area,
  zoo: area,
  military: area,
  runway: road,
  water,
  buildings: building,
  minor_service_casing: roadEdge,
  minor_casing: roadEdge,
  link_casing: mainRoadEdge,
  major_casing_early: roadEdge,
  major_casing_late: mainRoadEdge,
  highway_casing_early: mainRoadEdge,
  highway_casing_late: mainRoadEdge,
  other: road,
  minor_service: road,
  minor_a: road,
  minor_b: road,
  link: road,
  major: road,
  highway: road,
  railway: roadEdge,
  bridges_other_casing: roadEdge,
  bridges_minor_casing: roadEdge,
  bridges_link_casing: mainRoadEdge,
  bridges_major_casing: mainRoadEdge,
  bridges_highway_casing: mainRoadEdge,
  bridges_other: road,
  bridges_minor: road,
  bridges_link: road,
  bridges_major: road,
  bridges_highway: road,
  roads_label_minor: ink,
  roads_label_minor_halo: road,
  roads_label_major: ink,
  roads_label_major_halo: road,
  ocean_label: ink,
  subplace_label: ink,
  subplace_label_halo: land,
  city_label: '#1B2429',
  city_label_halo: land,
  address_label: ink,
  address_label_halo: road,
};

function isDrawn(layer: LayerSpecification): boolean {
  if (layer.type === 'background') return true;
  const part = 'source-layer' in layer ? layer['source-layer'] : undefined;
  if (!part || !drawnParts.has(part) || pictureLayers.has(layer.id)) return false;
  return part !== 'places' || namedPlaces.has(layer.id);
}

/**
 * The names of a place in ordinary letters. For Hindi the package reads "pgf:name:hi" and the like,
 * which hold codes for a font of Protomaps. In a font of the device they are empty boxes (AC-70).
 */
function ordinaryNames<T>(layout: T): T {
  return JSON.parse(JSON.stringify(layout).replaceAll('"pgf:', '"')) as T;
}

/** Without pictures, capitals-only words and letter spacing (design.md, section 7). */
function plain(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== 'symbol') return layer;
  const layout = Object.fromEntries(
    Object.entries(ordinaryNames(layer.layout ?? {})).filter(
      ([name]) => !/^(icon-.*|text-transform|text-letter-spacing)$/.test(name),
    ),
  );
  if (layer.id !== 'roads_shields') return { ...layer, layout };
  // The number of a road, such as NH48. The package puts it on a small picture.
  return {
    ...layer,
    layout: { ...layout, 'text-size': 12 },
    paint: { 'text-color': '#1B2429', 'text-halo-color': road, 'text-halo-width': 2 },
  };
}

export interface MapFile {
  /** The address of a tile, with {z}, {x} and {y} */
  tiles: string;
  minZoom: number;
  maxZoom: number;
}

/** "language" is the one of the names on the map, such as "en" or "hi". */
export function mapStyle(file: MapFile, language: string): StyleSpecification {
  return {
    version: 8,
    sources: {
      region: {
        type: 'vector',
        tiles: [file.tiles],
        minzoom: file.minZoom,
        maxzoom: file.maxZoom,
      },
    },
    layers: (layers('region', flavor, { lang: language }) as LayerSpecification[])
      .filter(isDrawn)
      .map(plain),
  };
}
