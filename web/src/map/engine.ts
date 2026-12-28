// The only file that uses MapLibre and the map file. StationMap.vue loads it when a map is first on
// the screen, so that no other page has to download it.
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  addProtocol,
  Map as MapLibreMap,
  MercatorCoordinate,
  removeProtocol,
  setWorkerUrl,
} from 'maplibre-gl';
// Built as a file of our own. MapLibre would otherwise look for it beside its own code.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { FetchSource, PMTiles, TileType, type Source } from 'pmtiles';
import type { MapSettings } from '../app/api/client.ts';
import { closerThanFile, type Camera, type Position } from './grouping.ts';
import { mapStyle } from './style.ts';

export interface MapTexts {
  label: string;
  zoomWithCtrl: string;
  zoomWithCommand: string;
  moveWithTwoFingers: string;
}
export interface MapOptions {
  /** Empty, and with a size */
  container: HTMLElement;
  settings: MapSettings;
  start: Position & { zoom: number };
  language: string;
  texts: MapTexts;
  /** Stops everything that is being loaded. */
  signal: AbortSignal;
  /** At the start, and each time the map moves or changes its size */
  onCamera: (camera: Camera) => void;
  /** Once: all of the first view is there, or none of it could be loaded. */
  onFirstView: (complete: boolean) => void;
  /**
   * Each time a part of the map arrives (true) or cannot be loaded (false). "part" is its address.
   * A part that failed is only asked for again when it comes into view again.
   */
  onPart: (arrived: boolean, part: string) => void;
}
export interface Engine {
  /** Moves with the fingers. Markers go in here, so that a gesture that starts on one still works. */
  layer: HTMLElement;
  moveTo: (view: Position & { zoom: number }) => void;
  /** In zoom levels */
  zoomBy: (levels: number) => void;
  /** In pixels, to the right and down */
  panBy: (right: number, down: number) => void;
  /** The last zoom in the map file. Closer in, the map asks for the parts of this one. */
  lastZoom: number;
  /** To call when the container has changed its size */
  resize: () => void;
  remove: () => void;
}

/** No request may go to another company, whatever the settings say. */
function ownAddress(url: string): string {
  const address = new URL(url, location.href);
  if (address.origin !== location.origin) throw new Error('The map file is not on our server');
  return address.href;
}

let opened = 0;

/** Throws when the map file or WebGL is missing. */
export async function openMap(options: MapOptions): Promise<Engine> {
  const { container, settings, start, texts, signal } = options;
  const file = new FetchSource(ownAddress(settings.tilesUrl));
  const source: Source = {
    getKey: () => file.getKey(),
    getBytes: (offset, length, stop, etag) =>
      file.getBytes(offset, length, stop ? AbortSignal.any([stop, signal]) : signal, etag),
  };
  let archive = new PMTiles(source);
  const header = await archive.getHeader();
  signal.throwIfAborted();
  if (header.tileType !== TileType.Mvt) throw new Error('The map file has no vector tiles');

  let arrived = false;
  let failed = false;
  const tell = (ok: boolean, part: string): void => {
    if (ok) arrived = true;
    else failed = true;
    options.onPart(ok, part);
  };

  // A name for this map alone. Its requests come here instead of going to the network.
  const protocol = `evmarg-map-${++opened}`;
  addProtocol(protocol, async ({ url }, { signal: stop }) => {
    const [z, x, y] = url.split('/').slice(-3).map(Number) as [number, number, number];
    try {
      const tile = await archive.getZxy(z, x, y, stop);
      tell(true, url);
      // Nothing is there, as outside the region.
      return { data: tile?.data ?? new ArrayBuffer(0) };
    } catch (error) {
      if (!stop.aborted && !signal.aborted) {
        // It remembers a failed part of its index and would never ask for it again.
        archive = new PMTiles(source);
        tell(false, url);
      }
      throw error;
    }
  });

  setWorkerUrl(workerUrl);
  const [west, south, east, north] = settings.bounds as [number, number, number, number];
  const centreOf = ({ x, y }: Position) => new MercatorCoordinate(x, y).toLngLat();
  let map: MapLibreMap;
  try {
    map = new MapLibreMap({
      container,
      style: mapStyle(
        {
          tiles: `${protocol}://tile/{z}/{x}/{y}`,
          minZoom: header.minZoom,
          maxZoom: header.maxZoom,
        },
        options.language,
      ),
      center: centreOf(start),
      zoom: start.zoom,
      minZoom: settings.minZoom,
      maxZoom: settings.maxZoom + closerThanFile,
      maxBounds: [west, south, east, north],
      renderWorldCopies: false,
      // StationMap.vue shows the credit, because this one folds up on a small screen.
      attributionControl: false,
      // On a phone one finger scrolls the page and two move the map. With a mouse the wheel scrolls
      // the page, and zooms with Ctrl.
      cooperativeGestures: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      boxZoom: false,
      // Only the loading blocks may move by themselves (design.md, section 6).
      fadeDuration: 0,
      // StationMap.vue calls resize(), so that it can move the map in the same step.
      trackResize: false,
      transformRequest: (url) => ({
        url: url.startsWith(`${protocol}:`) ? url : ownAddress(url),
      }),
      locale: {
        'Map.Title': texts.label,
        'CooperativeGesturesHandler.WindowsHelpText': texts.zoomWithCtrl,
        'CooperativeGesturesHandler.MacHelpText': texts.zoomWithCommand,
        'CooperativeGesturesHandler.MobileHelpText': texts.moveWithTwoFingers,
      },
    });
  } catch (error) {
    removeProtocol(protocol);
    throw error;
  }
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();

  // Without a listener MapLibre writes every tile that fails to the console.
  map.on('error', ({ error }) => {
    if (!failed) console.error(error);
  });
  map.once('load', () => options.onFirstView(arrived || !failed));

  const tellCamera = (): void => {
    const { x, y } = MercatorCoordinate.fromLngLat(map.getCenter());
    const { clientWidth: width, clientHeight: height } = container;
    options.onCamera({ x, y, zoom: map.getZoom(), width, height });
  };
  map.on('move', tellCamera);
  tellCamera();

  return {
    layer: map.getCanvasContainer(),
    moveTo: (view) => map.jumpTo({ center: centreOf(view), zoom: view.zoom }),
    zoomBy: (levels) => map.jumpTo({ zoom: map.getZoom() + levels }),
    panBy: (right, down) => map.panBy([right, down], { animate: false }),
    lastZoom: header.maxZoom,
    resize: () => {
      map.resize();
      tellCamera();
    },
    remove: () => {
      map.remove();
      removeProtocol(protocol);
    },
  };
}
