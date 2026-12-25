import type { SchemaSite } from '../contract/types.ts';

/**
 * The map block of GET /site (architecture.md, section 3). When the map file is made again, its name
 * changes: change it here, and put the file in /srv/evmarg/tiles before the release goes out.
 */
export const map: NonNullable<SchemaSite['map']> = {
  tilesUrl: '/tiles/region-20261222.pmtiles',
  minZoom: 7,
  maxZoom: 15,
  bounds: [71.8, 21.4, 73.8, 23.9],
  credits: [
    { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
    { text: 'Protomaps', url: 'https://protomaps.com' },
  ],
};
