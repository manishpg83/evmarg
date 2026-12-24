// Answers as api-contract.yaml says, from the invented data of requirements section 11 (data.json).
// All test points are on longitude 0, and areas are given by their latitudes.
import { http, HttpResponse, type JsonBodyType } from 'msw';
import type {
  AreaStatus,
  ErrorBody,
  Filters,
  NetworksPage,
  Place,
  SearchRequest,
  SearchResult,
  Site,
  StateDetail,
  StationDetail,
  StationSummary,
} from '../api/client.ts';
import { fitsState, fitsStationId, refusedFields } from './contract.ts';
import data from './data.json';
import type { Scenario } from './scenarios.ts';

export type Has = (scenario: Scenario) => boolean;

interface Station {
  id: string;
  name?: string;
  lat: number;
  network: string | null;
  connectors: [code: string, powerKw: number | null, quantity: number][];
  /** Null when no date is known */
  daysAgo: number | null;
  status?: StationDetail['status'];
  access?: StationDetail['access'];
  operator?: string;
  openingHours?: string;
  price?: string;
  findingNote?: string;
  confirmedBy?: 'operator';
  road?: StationDetail['road'];
  unchecked?: boolean;
  /** Opens at its address, but is in no search and no count */
  onlyByAddress?: boolean;
}
type Area = (typeof data.areas)[number];

const listed = data.stations as unknown as Station[];
const samples = Array.from({ length: 45 }, (_, i): Station => {
  const n = String(i + 1).padStart(2, '0');
  return {
    id: `S${n}`,
    name: data.texts.sampleName.replace('{n}', n),
    lat: 0.0015 * (i + 1),
    network: i % 9 === 4 ? null : `n${(i % 3) + 1}`,
    connectors: [['CCS2', 60, 2]],
    daysAgo: 10,
  };
});

const kmBetween = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

/** YYYY-MM-DD in India, some days ago */
const dayAgo = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    Date.now() - days * 86_400_000,
  );

const fail = (code: ErrorBody['code'], fields: ErrorBody['fields'] = []) => {
  const [status, message] = data.errors[code as keyof typeof data.errors] as [number, string];
  return HttpResponse.json(
    { error: { code, message, fields, requestId: '7f3a9c21' } satisfies ErrorBody },
    { status, headers: status === 429 ? { 'Retry-After': '60' } : {} },
  );
};
const ok = <T extends JsonBodyType>(body: T) => HttpResponse.json(body);

const types = data.connectorTypes as Filters['connectorTypes'];
const typeOf = (code: string) => types.find((type) => type.code === code)!;
const highest = (powers: (number | null)[]): number | null =>
  powers.reduce((a, b) => (a === null || (b !== null && b > a) ? b : a), null);
const fitOf = (station: Station): StationDetail['vehicleFit'] => {
  const groups = station.connectors.map(([code]) => typeOf(code).vehicleGroup);
  if (groups.includes('car')) return 'car';
  return groups.every((group) => group === 'light') ? 'light_only' : 'unclear';
};
const confirmationOf = (station: Station): StationDetail['confirmation'] => ({
  kind: station.unchecked ? 'source' : (station.confirmedBy ?? 'in_person'),
  on: station.daysAgo === null ? null : dayAgo(station.daysAgo),
});
const outOfDate = ({ daysAgo }: Station): boolean => daysAgo === null || daysAgo > 180;

/** The data with the chosen scenarios applied. */
function world(has: Has) {
  const states = has('nothing-covered')
    ? []
    : data.states.filter(({ slug }) => slug !== 'test-state-2' || has('two-states'));
  const areas = data.areas.filter(({ state }) => states.some(({ slug }) => slug === state));
  // An edge that two areas share belongs to the one that was listed first, a city.
  const areaAt = (lat: number): Area | undefined =>
    areas.find(({ south, north }) => lat >= south && lat <= north);
  const stations = [...listed, ...(has('long-list') ? samples : [])].filter(
    ({ lat, unchecked }) =>
      (areaAt(lat)?.status ?? 'not_covered') !== 'not_covered' && (!unchecked || has('unchecked')),
  );
  const visible = stations.filter(({ onlyByAddress }) => !onlyByAddress);
  // BR-21: our own list, without stations for light vehicles only
  const counted = visible.filter((s) => !s.unchecked && fitOf(s) !== 'light_only');
  return { states, areas, areaAt, stations, visible, counted };
}
type World = ReturnType<typeof world>;

const areaRef = ({ slug, name, type, status }: Area) => ({
  slug,
  name,
  type: type as 'city' | 'highway',
  status: status as AreaStatus,
});
const stateRef = ({ slug, name }: { slug: string; name: string }) => ({ slug, name });
const networkRef = (slug: string | null) => {
  const network = data.networks.find((one) => one.slug === slug);
  return network ? stateRef(network) : null;
};
const networksIn = (stations: Station[]): number =>
  new Set(stations.flatMap(({ network }) => network ?? [])).size;

function site(has: Has): Site {
  const { states, areas } = world(has);
  return {
    states: states.map((state) => ({
      ...stateRef(state),
      coveredAreas: areas
        .filter((area) => area.state === state.slug && area.status !== 'not_covered')
        .map(areaRef),
    })),
    contactEmail: has('no-email') ? null : data.contactEmail,
    map: has('no-map') ? null : (data.map as unknown as Site['map']),
  };
}

function stateDetail(slug: string, { states, areas, areaAt, counted }: World): StateDetail | null {
  const state = states.find((one) => one.slug === slug);
  if (!state) return null;
  return {
    ...stateRef(state),
    areas: areas
      .filter((area) => area.state === slug)
      .map((area) => {
        const covered = area.status !== 'not_covered';
        const inside = counted.filter(({ lat }) => areaAt(lat) === area);
        return {
          ...areaRef(area),
          verifiedOn: area.verifiedOn,
          stationCount: covered ? inside.length : null,
          networkCount: covered ? networksIn(inside) : null,
        };
      }),
  };
}

function filters({ visible }: World): Filters {
  const used = new Set(visible.flatMap(({ connectors }) => connectors.map(([code]) => code)));
  return {
    networks: data.networks
      .filter(({ slug }) => visible.some(({ network }) => network === slug))
      .map(stateRef),
    hasUnknownNetwork: visible.some(({ network }) => network === null),
    connectorTypes: types.filter(({ code }) => used.has(code)),
    hasLightVehicleOnlyStations: visible.some((station) => fitOf(station) === 'light_only'),
  };
}

function networksPage({ states, areas, areaAt, counted }: World): NetworksPage {
  const covered = areas.filter(({ status }) => status !== 'not_covered');
  return {
    areas: covered.map((area) => ({
      ...areaRef(area),
      state: stateRef(states.find(({ slug }) => slug === area.state)!),
    })),
    networks: data.networks.flatMap((network) => {
      const own = counted.filter((station) => station.network === network.slug);
      if (own.length === 0) return [];
      return {
        ...stateRef(network),
        stationCount: own.length,
        hasLiveStatus: false,
        byArea: covered.flatMap((area) => {
          const stationCount = own.filter(({ lat }) => areaAt(lat) === area).length;
          return stationCount ? { state: area.state, area: area.slug, stationCount } : [];
        }),
      };
    }),
  };
}

const nameOf = ({ id, name }: Station): string =>
  name ?? data.texts.stationName.replace('{id}', id);

function stationDetail(station: Station, { states, areaAt }: World): StationDetail {
  const area = areaAt(station.lat)!;
  const network = data.networks.find(({ slug }) => slug === station.network);
  const confirmation = confirmationOf(station);
  const { name, licenceName, licenceUrl } = data.uncheckedSource;
  return {
    id: station.id,
    name: nameOf(station),
    lat: station.lat,
    lon: 0,
    address: station.unchecked
      ? null
      : data.texts.address.replace('{id}', station.id).replace('{area}', area.name),
    state: stateRef(states.find(({ slug }) => slug === area.state)!),
    area: areaRef(area),
    road: station.road ?? null,
    network: network ?? null,
    operator: station.operator ?? null,
    connectors: station.connectors.map(([code, powerKw, quantity]) => ({
      code,
      label: typeOf(code).label,
      powerKw,
      quantity,
    })),
    chargingPoints: station.connectors.reduce((sum, [, , quantity]) => sum + quantity, 0),
    status: station.status ?? 'operational',
    vehicleFit: fitOf(station),
    access: station.access ?? (station.unchecked ? null : 'open'),
    openingHours: station.openingHours ?? null,
    price:
      station.price && confirmation.on ? { text: station.price, seenOn: confirmation.on } : null,
    findingNote: station.findingNote ?? null,
    confirmation,
    outOfDate: outOfDate(station),
    uncheckedSource: station.unchecked ? data.uncheckedSource : null,
    sources: [
      station.unchecked
        ? { name, licenceName, licenceUrl, isOwnList: false, updatedOn: confirmation.on }
        : {
            name: data.ownSource,
            licenceName: null,
            licenceUrl: null,
            isOwnList: true,
            updatedOn: confirmation.on,
          },
    ],
    live: { state: 'none' },
  };
}

function summary(station: Station, distanceKm: number): StationSummary {
  const byPower = [...station.connectors].sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  return {
    id: station.id,
    name: nameOf(station),
    lat: station.lat,
    lon: 0,
    distanceKm,
    network: networkRef(station.network),
    connectorTypes: byPower.map(([code]) => ({ code, label: typeOf(code).label })),
    maxPowerKw: highest(station.connectors.map(([, power]) => power)),
    status: station.status ?? 'operational',
    vehicleFit: fitOf(station),
    road: station.road ?? null,
    confirmation: confirmationOf(station),
    outOfDate: outOfDate(station),
    uncheckedSource: station.unchecked ? data.uncheckedSource : null,
    live: { state: 'none' },
  };
}

type Coverage = SearchResult['coverage'];

/** Rule 2 of POST /searches. */
function coverageOf(
  origin: SearchRequest['origin'],
  from: { lat: number; lon: number },
  { states, areas, areaAt, visible }: World,
): Coverage {
  if (origin.kind === 'area') {
    const state = stateRef(states.find(({ slug }) => slug === origin.state)!);
    if (origin.area === 'rest') return { case: 'rest_of_state', state, area: null };
    const area = areaRef(
      areas.find((one) => one.state === origin.state && one.slug === origin.area)!,
    );
    if (area.status === 'not_covered') return { case: 'area_not_covered', state, area };
    return { case: area.status === 'verified' ? 'none' : 'partly_covered', state, area };
  }
  const near = Math.abs(from.lon) <= 0.5;
  const inState = states.find(({ south, north }) => near && from.lat >= south && from.lat <= north);
  const state = inState ? stateRef(inState) : null;
  const area = Math.abs(from.lon) <= 0.05 ? areaAt(from.lat) : undefined;
  if (area && area.status !== 'not_covered') {
    return {
      case: area.status === 'verified' ? 'none' : 'partly_covered',
      state,
      area: areaRef(area),
    };
  }
  if (visible.some(({ lat }) => kmBetween(from, { lat, lon: 0 }) <= 50)) {
    return { case: 'outside_areas', state, area: null };
  }
  return { case: state ? 'state_part_not_covered' : 'state_not_covered', state, area: null };
}

/** Rules 1, 3 and 4 of POST /searches. */
function search({ origin, radiusKm, filters: chosen }: SearchRequest, all: World) {
  const { states, areas, areaAt, visible } = all;
  let centre: SearchResult['centre'] = null;
  let from = { lat: 0, lon: 0 };
  let area: Area | undefined;
  if (origin.kind === 'device') {
    from = { lat: origin.lat, lon: origin.lon };
  } else if (origin.kind === 'place') {
    const place = data.places.find(({ id }) => id === origin.placeId);
    if (!place || !states.some(({ slug }) => slug === place.state)) return fail('place_not_found');
    centre = { lat: place.lat, lon: 0, label: place.name };
  } else {
    if (!states.some(({ slug }) => slug === origin.state)) return fail('state_not_found');
    area = areas.find((one) => one.state === origin.state && one.slug === origin.area);
    if (!area && origin.area !== 'rest') return fail('area_not_found');
    centre = area?.centre ?? null;
  }
  if (centre) from = { lat: centre.lat, lon: centre.lon };

  const coverage = coverageOf(origin, from, all);
  const omitted = { lightVehicleOnly: 0, outOfService: 0, unknownPower: 0 };
  const found: StationSummary[] = [];
  const candidates = ['none', 'partly_covered', 'outside_areas'].includes(coverage.case)
    ? visible
    : [];
  for (const station of candidates) {
    const distance = kmBetween(from, { lat: station.lat, lon: 0 });
    if (area ? areaAt(station.lat) !== area : distance > (radiusKm ?? 0)) continue;
    if (chosen.networks.length && !chosen.networks.includes(station.network ?? 'unknown')) continue;
    const kept = station.connectors.filter(
      ([code]) => !chosen.connectorTypes.length || chosen.connectorTypes.includes(code),
    );
    if (!kept.length) continue;
    const minimum = chosen.minPowerKw;
    const strong = minimum === null || kept.some(([, kw]) => kw !== null && kw >= minimum);
    if (!strong && !kept.some(([, kw]) => kw === null)) continue;
    if (fitOf(station) === 'light_only' && !chosen.includeLightVehicle) omitted.lightVehicleOnly++;
    else if (station.status === 'out_of_service' && chosen.hideOutOfService) omitted.outOfService++;
    else if (!strong) omitted.unknownPower++;
    else found.push(summary(station, distance));
  }
  found.sort((a, b) => a.distanceKm - b.distanceKm || a.name.localeCompare(b.name));
  return ok({
    coverage,
    centre,
    total: found.length,
    networkCount: new Set(found.flatMap(({ network }) => network?.slug ?? [])).size,
    omitted,
    stations: found,
  } satisfies SearchResult);
}

const simple = (text: string): string => text.toLowerCase().replace(/[\s-]/g, '');

function places(text: string, { states }: World): Place[] {
  return data.places
    .filter(({ name, state }) => {
      const covered = states.some(({ slug }) => slug === state);
      return covered && simple(name).includes(simple(text));
    })
    .slice(0, 5)
    .map(({ id, name, context, covered }) => ({ id, name, context, covered }));
}

/** The JSON body of a request, or the answer that refuses it. */
async function bodyOf<T>(
  request: Request,
  path: Parameters<typeof refusedFields>[0],
): Promise<T | Response> {
  const type = request.headers.get('Content-Type') ?? '';
  if (!/^application\/json\s*(;|$)/i.test(type)) return fail('unsupported_media_type');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > 8 * 1024) return fail('body_too_large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail('invalid_request');
  }
  // The length of a typed place is measured after trimming.
  const typed = body as { text?: unknown } | null;
  if (path === '/places/search' && typeof typed?.text === 'string') {
    body = { ...typed, text: typed.text.trim() };
  }
  const refused = refusedFields(path, body);
  return refused.length > 0 ? fail('invalid_request', refused) : (body as T);
}

export function handlers(has: Has) {
  const url = '*/api/v1';
  return [
    http.all(`${url}/*`, async ({ request }) => {
      if (has('never-answers')) await new Promise(() => undefined);
      if (has('offline')) return HttpResponse.error();
      if (has('server-error')) return fail('internal_error');
      const { pathname, searchParams } = new URL(request.url);
      if (has('limit') && /\/(searches|places\/search)$/.test(pathname))
        return fail('rate_limited');
      // No address of the API has a query parameter.
      const extra = [...searchParams.keys()];
      if (extra.length === 0) return undefined;
      return fail(
        'invalid_request',
        extra.map((path) => ({ path, problem: 'unknown' })),
      );
    }),
    http.get(`${url}/site`, () => ok(site(has))),
    http.get(`${url}/states/:state`, ({ params }) => {
      const slug = String(params.state);
      if (!fitsState(slug)) return fail('invalid_request', [{ path: 'state', problem: 'form' }]);
      const state = stateDetail(slug, world(has));
      return state ? ok(state) : fail('state_not_found');
    }),
    http.get(`${url}/filters`, () => ok(filters(world(has)))),
    http.get(`${url}/networks`, () => ok(networksPage(world(has)))),
    http.get(`${url}/about-data`, () => ok(data.aboutData)),
    http.get(`${url}/stations/:id`, ({ params }) => {
      const id = String(params.id);
      if (!fitsStationId(id)) {
        return fail('invalid_request', [{ path: 'stationId', problem: 'form' }]);
      }
      const all = world(has);
      const station = all.stations.find((one) => one.id === id.toUpperCase());
      return station ? ok(stationDetail(station, all)) : fail('station_not_listed');
    }),
    http.post(`${url}/searches`, async ({ request }) => {
      const body = await bodyOf<SearchRequest>(request, '/searches');
      if (body instanceof Response) return body;
      // The contract says this in words only: a radius belongs to a point, and not to an area.
      if ((body.origin.kind === 'area') !== (body.radiusKm === null)) {
        return fail('invalid_request', [{ path: 'radiusKm', problem: 'not-allowed' }]);
      }
      return search(body, world(has));
    }),
    http.post(`${url}/places/search`, async ({ request }) => {
      const body = await bodyOf<{ text: string }>(request, '/places/search');
      if (body instanceof Response) return body;
      if (has('places-down')) return fail('place_search_unavailable');
      return ok({ places: places(body.text, world(has)) });
    }),
    http.post(`${url}/events`, async ({ request }) => {
      const body = await bodyOf<{ type: string }>(request, '/events');
      return body instanceof Response ? body : new HttpResponse(null, { status: 204 });
    }),
  ];
}
