import type { Pool } from 'pg';
import Fastify, {
  LogController,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import {
  coveredStates,
  getAboutData,
  getFilters,
  getNetworks,
  getSettings,
  getState,
  getStation,
} from '../db/lists.ts';
import { searchPlaces } from '../db/places.ts';
import { search } from '../db/search.ts';
import { createStatesCache } from '../db/states.ts';
import { addTotals } from '../db/totals.ts';
import { dateInIndia } from '../domain/dates.ts';
import {
  allowedMethods,
  checkEvent,
  checkParameter,
  checkPlaceText,
  checkSearch,
} from './contract.ts';
import { watched } from './database.ts';
import {
  answerError,
  answerUnreadable,
  forLog,
  newRequestId,
  Refused,
  sendError,
} from './errors.ts';
import { addressOf, clientOf, createLimit } from './limits.ts';
import { map } from './map.ts';
import { endInTime } from './stop.ts';
import { createTotalsWriter } from './totals.ts';

export interface HttpOptions {
  pool: Pool;
  /** Off in tests, or a place to write to. */
  log?: boolean | { write(line: string): void };
  /** For tests: today in India. */
  today?: () => string;
  /** For tests: the clock of the rate limits, in milliseconds. */
  now?: () => number;
}

const base = '/api/v1';
const health = `${base}/health`;

/** Builds the API without listening. api/src/server.ts calls it. */
export function buildApp({
  pool,
  log = true,
  today = dateInIndia,
  now,
}: HttpOptions): FastifyInstance {
  const app = Fastify({
    bodyLimit: 8 * 1024,
    // The default line of each request holds the address and the path, which must not be logged.
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: newRequestId,
    logger: log && { level: 'info', ...(log !== true && { stream: log }) },
    // Fastify and Node answer some requests themselves, without the error body of the contract.
    // An address with a wrong %, or a part over 100 letters, never reaches the hook that counts.
    frameworkErrors: (error, request, reply) => {
      if (!refuseOverLimit(request, reply)) answerError(error, request, reply);
    },
    clientErrorHandler: answerUnreadable,
    // While the API stops, it finishes the requests that still arrive on open connections.
    return503OnClosing: false,
    // Node would refuse a request without Host with an empty answer. The hook below does it.
    http: { requireHostHeader: false },
  });
  // Node would answer an unknown Expect header with an empty 417. It may be ignored (RFC 9110).
  app.server.on('checkExpectation', (request, response) => {
    app.server.emit('request', request, response);
  });
  // Fastify also reads plain text by default. The contract refuses it with 415.
  app.removeContentTypeParser('text/plain');
  app.setErrorHandler(answerError);

  const ending = new AbortController();
  const db = watched(pool, ending.signal);
  const states = createStatesCache(db);
  const totals = createTotalsWriter(watched(pool), (lost, error) =>
    app.log.error(
      { ...(error === undefined ? { type: 'stopping' } : forLog(error)), lost },
      'totals_not_saved',
    ),
  );
  endInTime(app, {
    endQueries: () => ending.abort(),
    finishTotals: (limitMs) => totals.finish(limitMs),
  });

  const getLimit = createLimit(300, now);
  const postLimits = new Map([
    [`${base}/searches`, createLimit(60, now)],
    [`${base}/places/search`, createLimit(120, now)],
    [`${base}/events`, createLimit(120, now)],
  ]);
  const limitOf = ({ method, routeOptions }: FastifyRequest) => {
    if (method === 'GET' || method === 'HEAD') return getLimit;
    return method === 'POST' ? postLimits.get(routeOptions.url ?? '') : undefined;
  };

  /** Counts the request. Over the limit, it sends the 429 and returns true. */
  const refuseOverLimit = (request: FastifyRequest, reply: FastifyReply): boolean => {
    const wait = limitOf(request)?.(clientOf(addressOf(request.raw))) ?? 0;
    if (wait === 0) return false;
    totals.add(today(), [{ metric: 'request_refused', bucket: 'all' }]);
    sendError(reply.header('Retry-After', wait), 'rate_limited');
    return true;
  };

  // This runs before the body is read, so that invalid requests count too and cost little.
  app.addHook('onRequest', async (request, reply) => {
    reply.headers({ 'X-Request-Id': request.id, 'Cache-Control': 'no-store' });
    if (refuseOverLimit(request, reply)) return reply;
    if (request.raw.httpVersion === '1.1' && request.headers.host === undefined) {
      return sendError(reply, 'invalid_request');
    }
    if (request.is404) {
      const allow = allowedMethods(request.url);
      if (allow === undefined) return sendError(reply, 'route_not_found');
      return sendError(reply.header('Allow', allow), 'method_not_allowed');
    }
    // The contract gives /health no 400. The name is not repeated: it could be a place (AC-37).
    if (Object.keys(request.query as object).length > 0 && request.routeOptions.url !== health) {
      throw new Refused([{ path: 'query', problem: 'must be empty' }]);
    }
  });

  app.get(health, async (request, reply) => {
    try {
      await db.query('SELECT 1');
    } catch (error) {
      request.log.error(forLog(error), 'service_unavailable');
      return sendError(reply, 'service_unavailable');
    }
    return { status: 'ok' };
  });

  const get = (path: string, answer: (params: Record<string, unknown>) => Promise<object>) =>
    app.get(base + path, async (request, reply) => {
      const body = await answer(request.params as Record<string, unknown>);
      return reply.header('Cache-Control', 'public, max-age=60').send(body);
    });

  get('/site', async () => {
    const [held, { contactEmail, mapOn }] = await Promise.all([states(), getSettings(db)]);
    return { states: coveredStates(held), contactEmail, map: mapOn ? map : null };
  });
  get('/states/:state', async (params) => {
    const slug = checkParameter('state', params.state);
    return getState(db, await states(), today(), slug);
  });
  get('/filters', () => getFilters(db, today()));
  get('/networks', async () => getNetworks(db, await states(), today()));
  get('/about-data', () => getAboutData(db));
  get('/stations/:stationId', async (params) =>
    getStation(db, today(), checkParameter('stationId', params.stationId)),
  );

  const post = (path: string, answer: (body: unknown) => Promise<object | undefined>) =>
    app.post(base + path, async (request, reply) => {
      // Fastify lets a request without a body and without a type through.
      if (request.body === undefined) return sendError(reply, 'unsupported_media_type');
      const body = await answer(request.body);
      return body === undefined ? reply.status(204).send() : reply.send(body);
    });

  post('/searches', async (body) => {
    const request = checkSearch(body);
    const day = today();
    const found = await search(db, await states(), day, request);
    totals.add(day, found.totals);
    return found.result;
  });
  post('/places/search', async (body) => {
    const text = checkPlaceText(body);
    return { places: await searchPlaces(db, await states(), text) };
  });
  post('/events', async (body) => {
    await addTotals(db, today(), [{ metric: checkEvent(body), bucket: 'all' }]);
    return undefined;
  });

  return app;
}
