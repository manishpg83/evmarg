import { STATUS_CODES, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { SchemaError } from '../contract/types.ts';
import Fastify, {
  LogController,
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { Pool } from 'pg';

export interface HttpOptions {
  pool: Pool;
  /** Off in tests. */
  log?: boolean;
}

const messages = {
  invalid_request: 'Some values are not valid.',
  route_not_found: 'Not found.',
  body_too_large: 'The request is too large.',
  unsupported_media_type: 'Send application/json.',
  internal_error: 'Something went wrong.',
  service_unavailable: 'The service is unavailable.',
} as const;

type ErrorCode = keyof typeof messages;

const newRequestId = (): string => crypto.randomUUID().slice(0, 8);

const errorBody = (code: ErrorCode, requestId: string): SchemaError => ({
  error: { code, message: messages[code], fields: [], requestId },
});

function sendError(reply: FastifyReply, status: number, code: ErrorCode): FastifyReply {
  const { id } = reply.request;
  return reply
    .status(status)
    .headers({ 'Cache-Control': 'no-store', 'X-Request-Id': id })
    .send(errorBody(code, id));
}

function answerError(
  // Code can also throw undefined.
  error: FastifyError | undefined,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  const status = error?.statusCode ?? 500;
  if (status === 413) sendError(reply, 413, 'body_too_large');
  else if (status === 415) sendError(reply, 415, 'unsupported_media_type');
  else if (status < 500) sendError(reply, 400, 'invalid_request');
  else {
    request.log.error({ stack: error?.stack }, 'internal_error');
    sendError(reply, 500, 'internal_error');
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
function answerUnreadable(error: NodeJS.ErrnoException, socket: Socket): void {
  // Node keeps the answer it is sending here, and looks at it in the same way. When a part of that
  // answer has gone out, a second one would land inside it.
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

/** Builds the API without listening. api/src/server.ts calls it. Task T10 owns this folder. */
export function buildApp({ pool, log = true }: HttpOptions): FastifyInstance {
  const app = Fastify({
    bodyLimit: 8 * 1024,
    // The default line of each request holds the address and the path, which must not be logged.
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: newRequestId,
    logger: log && { level: 'info' },
    // Fastify removes unknown fields by default. The contract refuses them.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
    // Fastify and Node answer some requests themselves, without the error body of the contract.
    frameworkErrors: answerError,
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

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
    if (request.raw.httpVersion === '1.1' && request.headers.host === undefined) {
      return sendError(reply, 400, 'invalid_request');
    }
  });
  app.setNotFoundHandler((_request, reply) => sendError(reply, 404, 'route_not_found'));
  app.setErrorHandler(answerError);

  app.get('/api/v1/health', async (request, reply) => {
    try {
      await pool.query('SELECT 1');
    } catch (error) {
      request.log.error({ stack: (error as Error).stack }, 'service_unavailable');
      return sendError(reply, 503, 'service_unavailable');
    }
    return reply.header('Cache-Control', 'no-store').send({ status: 'ok' });
  });

  return app;
}
