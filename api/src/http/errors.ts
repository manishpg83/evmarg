// Every answer of 400 or above has the Error body of the contract.
import { STATUS_CODES, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SchemaError } from '../contract/types.ts';
import { NotFound } from '../domain/problems.ts';

const answers = {
  invalid_request: [400, 'Some values are not valid.'],
  state_not_found: [404, 'State not found.'],
  area_not_found: [404, 'Area not found.'],
  place_not_found: [404, 'Place not found.'],
  station_not_listed: [404, 'This station is not listed.'],
  route_not_found: [404, 'Not found.'],
  method_not_allowed: [405, 'This method is not allowed.'],
  body_too_large: [413, 'The request is too large.'],
  unsupported_media_type: [415, 'Send application/json.'],
  rate_limited: [429, 'Too many requests. Try again shortly.'],
  internal_error: [500, 'Something went wrong.'],
  place_search_unavailable: [503, 'Place search is unavailable.'],
  service_unavailable: [503, 'The service is unavailable.'],
} as const satisfies Record<SchemaError['error']['code'], [status: number, message: string]>;

type ErrorCode = keyof typeof answers;
export type Fields = SchemaError['error']['fields'];

/** The contract's code for a status that Fastify, or a route, throws. */
const codeOfStatus: Record<number, ErrorCode> = {
  404: 'route_not_found',
  405: 'method_not_allowed',
  413: 'body_too_large',
  415: 'unsupported_media_type',
  429: 'rate_limited',
};

/** The request breaks the contract. The fields must never repeat what was sent (AC-37). */
export class Refused extends Error {
  readonly fields: Fields;

  constructor(fields: Fields) {
    super('invalid_request');
    this.fields = fields;
  }
}

/** The database cannot be reached, or took too long. */
export class Unavailable extends Error {}

export const newRequestId = (): string => crypto.randomUUID().slice(0, 8);

const errorBody = (code: ErrorCode, requestId: string, fields: Fields = []): SchemaError => ({
  error: { code, message: answers[code][1], fields, requestId },
});

export function sendError(reply: FastifyReply, code: ErrorCode, fields?: Fields): FastifyReply {
  const { id } = reply.request;
  // The contract asks for these two headers. A route that knows better has already set them.
  if (code === 'rate_limited' && !reply.hasHeader('Retry-After')) reply.header('Retry-After', 60);
  if (code === 'method_not_allowed' && !reply.hasHeader('Allow')) reply.header('Allow', '');
  return reply
    .status(answers[code][0])
    .headers({ 'Cache-Control': 'no-store', 'X-Request-Id': id })
    .send(errorBody(code, id, fields));
}

/**
 * Where it failed, without the message: PostgreSQL and JavaScript can repeat a value in theirs, and
 * a value can be a position or a typed place (AC-37).
 */
export function forLog(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { type: typeof error };
  if (error instanceof Unavailable && error.cause !== undefined) return forLog(error.cause);
  const { name, message, stack = '', code } = error as Error & { code?: unknown };
  const start = stack.indexOf(message);
  const frames = start < 0 ? '' : stack.slice(start + message.length);
  return { type: name, code, stack: frames.trim() };
}

/** Answers whatever was thrown, which can also be undefined or a text. */
export function answerError(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  if (error instanceof Refused) {
    sendError(reply, 'invalid_request', error.fields);
  } else if (error instanceof NotFound) {
    sendError(reply, error.code);
  } else if (error instanceof Unavailable) {
    request.log.error(forLog(error), 'service_unavailable');
    const isPlaceSearch = request.routeOptions.url === '/api/v1/places/search';
    sendError(reply, isPlaceSearch ? 'place_search_unavailable' : 'service_unavailable');
  } else {
    const status = (error as { statusCode?: unknown } | null | undefined)?.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      sendError(reply, codeOfStatus[status] ?? 'invalid_request');
    } else {
      request.log.error(forLog(error), 'internal_error');
      sendError(reply, 'internal_error');
    }
  }
}

const unreadable: Record<string, number> = {
  ERR_HTTP_REQUEST_TIMEOUT: 408,
  HPE_CHUNK_EXTENSIONS_OVERFLOW: 413,
  HPE_HEADER_OVERFLOW: 431,
};

/**
 * Answers what Node cannot read as a request, such as an address that is too long. There is no
 * request or reply yet, so the answer is written by hand. The error holds the address: never log it.
 */
export function answerUnreadable(error: NodeJS.ErrnoException, socket: Socket): void {
  // Node keeps the answer it is sending here, and its own handler looks at it too. When a part of
  // that answer has gone out, a second one would land inside it.
  const { _httpMessage: current } = socket as Socket & { _httpMessage?: ServerResponse | null };
  if (error.code !== 'ECONNRESET' && socket.writable && !current?.headersSent) {
    const status = unreadable[error.code ?? ''] ?? 400;
    const id = newRequestId();
    const body = JSON.stringify(
      errorBody(status === 413 ? 'body_too_large' : 'invalid_request', id),
    );
    const head = [
      `HTTP/1.1 ${status} ${STATUS_CODES[status]}`,
      'Connection: close',
      'Cache-Control: no-store',
      'Content-Type: application/json; charset=utf-8',
      `Content-Length: ${Buffer.byteLength(body)}`,
      `X-Request-Id: ${id}`,
    ];
    socket.write(`${head.join('\r\n')}\r\n\r\n${body}`);
  }
  socket.destroy();
}
