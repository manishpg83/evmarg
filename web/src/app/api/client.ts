// The only place that talks to the API. Types come from docs/architecture/api-contract.yaml.
import type { components, operations } from '../../contract/types.ts';

type Schemas = components['schemas'];
export type Site = Schemas['Site'];
export type MapSettings = NonNullable<Site['map']>;
export type StateDetail = Schemas['StateDetail'];
export type Filters = Schemas['Filters'];
export type SearchRequest = Schemas['SearchRequest'];
export type SearchFilters = Schemas['SearchFilters'];
export type SearchResult = Schemas['SearchResult'];
export type StationSummary = Schemas['StationSummary'];
export type StationDetail = Schemas['StationDetail'];
export type Place = Schemas['Place'];
export type NetworksPage = Schemas['NetworksPage'];
export type AboutData = Schemas['AboutData'];
export type AreaStatus = Schemas['AreaStatus'];
export type EventType =
  operations['recordEvent']['requestBody']['content']['application/json']['type'];
export type ErrorBody = Schemas['Error']['error'];
type ErrorCode = ErrorBody['code'] | 'offline';

const base = '/api/v1';
/** A server that never answers is treated as one that is down. */
const longestWait = 15_000;

/** Choose the words for the driver from "code" or "kind". Never show "message": it is for developers. */
export class ApiError extends Error {
  readonly code: ErrorCode;
  /** 0 when there was no answer. */
  readonly status: number;
  readonly fields: ErrorBody['fields'];
  /** Whole seconds to wait, when the API says so. */
  readonly retryAfter: number | null;
  /** The API refused a value that came from the web address, such as a state (FC-10). */
  readonly badAddress: boolean;

  constructor(
    code: ErrorCode,
    status = 0,
    details: {
      message?: string;
      fields?: ErrorBody['fields'];
      retryAfter?: number | null;
      badAddress?: boolean;
    } = {},
  ) {
    super(details.message ?? code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.fields = details.fields ?? [];
    this.retryAfter = details.retryAfter ?? null;
    this.badAddress = details.badAddress ?? false;
  }

  /** What to tell the driver. An unknown code is judged by its status, as the contract asks. */
  get kind(): 'offline' | 'limit' | 'not-found' | 'failed' {
    if (this.code === 'offline') return 'offline';
    if (this.status === 429) return 'limit';
    // Also an answer that is not JSON, whatever its status: it did not come from the API.
    if (this.code === 'service_unavailable') return 'failed';
    return this.status === 404 || this.badAddress ? 'not-found' : 'failed';
  }
}

const noAnswer = (): ApiError => new ApiError(navigator.onLine ? 'service_unavailable' : 'offline');

/** These have a state or station of the web address in them. A search sends the state and area. */
const fromAddress = (path: string, fields: ErrorBody['fields'] = []): boolean =>
  /^\/(states|stations)\//.test(path) ||
  fields.some((field) => field.path === 'origin.state' || field.path === 'origin.area');

async function errorFrom(response: Response, path: string): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as { error?: Partial<ErrorBody> } | null;
  const error = body?.error;
  if (typeof error?.code !== 'string') return new ApiError('service_unavailable', response.status);
  const seconds = Number(response.headers.get('Retry-After'));
  return new ApiError(error.code, response.status, {
    message: error.message,
    fields: error.fields,
    retryAfter: seconds > 0 ? seconds : null,
    badAddress: response.status === 400 && fromAddress(path, error.fields),
  });
}

/** Throws an ApiError, or the reason of "signal" when the caller stopped the request. */
async function call<T>(path: string, signal?: AbortSignal, body?: unknown): Promise<T> {
  const limit = AbortSignal.timeout(longestWait);
  try {
    const response = await fetch(base + path, {
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
      ...(body !== undefined && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) throw await errorFrom(response, path);
    return (await response.json()) as T;
  } catch (error) {
    signal?.throwIfAborted();
    throw error instanceof ApiError ? error : noAnswer();
  }
}

const part = encodeURIComponent;

export const api = {
  /** Use useSite() in components. It asks once per visit. */
  getSite: (signal?: AbortSignal) => call<Site>('/site', signal),
  getState: (state: string, signal?: AbortSignal) =>
    call<StateDetail>(`/states/${part(state)}`, signal),
  getFilters: (signal?: AbortSignal) => call<Filters>('/filters', signal),
  search: (request: SearchRequest, signal?: AbortSignal) =>
    call<SearchResult>('/searches', signal, request),
  /** Needs 3 to 80 characters after trimming. */
  searchPlaces: async (text: string, signal?: AbortSignal): Promise<Place[]> =>
    (await call<{ places: Place[] }>('/places/search', signal, { text: text.trim() })).places,
  getStation: (id: string, signal?: AbortSignal) =>
    call<StationDetail>(`/stations/${part(id)}`, signal),
  getNetworks: (signal?: AbortSignal) => call<NetworksPage>('/networks', signal),
  getAboutData: (signal?: AbortSignal) => call<AboutData>('/about-data', signal),
};

/** Adds one to a daily total (AC-36). It never waits, fails or shows anything. */
export function recordEvent(type: EventType): void {
  fetch(`${base}/events`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type }),
  }).catch(() => undefined);
}
