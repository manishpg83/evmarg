// Help for the tests of this folder. Not part of the API.
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import addFormats from 'ajv-formats';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Pool } from 'pg';
import contract from '../contract/openapi.json' with { type: 'json' };
import type { SchemaSearchFilters, SchemaSearchRequest } from '../contract/types.ts';
import { createPool } from '../db/pool.ts';

export const base = '/api/v1';

/** The filters as a driver first sees them. */
export const firstFilters: SchemaSearchFilters = {
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: true,
  includeLightVehicle: false,
};

export const searchFrom = (
  origin: SchemaSearchRequest['origin'],
  radiusKm: SchemaSearchRequest['radiusKm'],
  filters: Partial<SchemaSearchFilters> = {},
  intent: SchemaSearchRequest['intent'] = 'refine',
): SchemaSearchRequest => ({ intent, origin, radiusKm, filters: { ...firstFilters, ...filters } });

export interface Answer {
  statusCode: number;
  headers: Record<string, unknown>;
  body: string;
}

interface Described {
  headers?: Record<string, unknown>;
  content?: Record<string, unknown>;
}

const ajv = addFormats.default(new Ajv2020({ strict: false, allErrors: true }));
ajv.addSchema(contract, 'contract');

/** The statuses the contract lists, such as "GET /site 200". */
export const documented = Object.entries(contract.paths).flatMap(([path, methods]) =>
  Object.entries(methods).flatMap(([method, { responses }]) =>
    Object.keys(responses as object).map((status) => ({ method, path, status: Number(status) })),
  ),
);

const step = (text: string): string => text.replaceAll('~', '~0').replaceAll('/', '~1');

/** The part of the contract at a pointer such as /components/responses/BadRequest. */
const partAt = (pointer: string): unknown =>
  pointer
    .split('/')
    .slice(1)
    .map((name) => name.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce<unknown>(
      (part, name) => (part as Record<string, unknown> | undefined)?.[name],
      contract,
    );

/** Throws when an answer is not as the contract describes it for this address and status. */
export function expectContract(method: string, path: string, answer: Answer): void {
  const problems: string[] = [];
  const { statusCode, headers, body } = answer;
  let pointer = `/paths/${step(path)}/${method.toLowerCase()}/responses/${statusCode}`;
  const shared = (partAt(pointer) as { $ref?: string } | undefined)?.$ref;
  if (shared) pointer = shared.slice(1);
  const described = partAt(pointer) as Described | undefined;
  if (!described) throw new Error(`The contract has no ${method} ${path} ${statusCode}`);

  if (!/^[0-9a-f]{8}$/.test(String(headers['x-request-id']))) problems.push('X-Request-Id');
  const mayBeKept = method.toUpperCase() === 'GET' && statusCode === 200 && path !== '/health';
  const caching = mayBeKept ? 'public, max-age=60' : 'no-store';
  if (headers['cache-control'] !== caching) problems.push('Cache-Control');
  for (const name of ['set-cookie', 'access-control-allow-origin', 'server', 'x-powered-by']) {
    if (name in headers) problems.push(`unexpected header ${name}`);
  }
  if (described.headers && 'Retry-After' in described.headers) {
    const seconds = Number(headers['retry-after']);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) problems.push('Retry-After');
  }

  if (!described.content) {
    if (body !== '') problems.push('a body');
  } else {
    if (headers['content-type'] !== 'application/json; charset=utf-8') problems.push('type');
    const validate = ajv.compile({
      $ref: `contract#${encodeURI(pointer)}/content/application~1json/schema`,
    });
    const value = JSON.parse(body) as { error?: { requestId?: string } };
    if (!validate(value)) problems.push(ajv.errorsText(validate.errors));
    if (statusCode >= 400 && value.error?.requestId !== headers['x-request-id']) {
      problems.push('requestId is not that of the header');
    }
  }
  if (problems.length > 0) {
    throw new Error(`${method} ${path} ${statusCode}: ${problems.join('; ')}`);
  }
}

/** Stands in for a pool whose connections all answer with this. */
export function poolOf(query: (text: string) => Promise<unknown>): Pool {
  const client = { query, on: () => undefined, off: () => undefined, release: () => undefined };
  return { query, connect: () => Promise.resolve(client) } as unknown as Pool;
}

const roles = ['evmarg_api', 'evmarg_command'];

/**
 * A pool that works as the API's own database role, with only its rights. Roles belong to the whole
 * database server, so remove() deletes those that were not there before.
 */
export async function createApiRolePool(
  owner: Pool,
  url: string,
): Promise<{ pool: Pool; remove: () => Promise<void> }> {
  const made: string[] = [];
  for (const role of roles) {
    const { rows } = await owner.query<{ found: string | null }>('SELECT to_regrole($1) AS found', [
      role,
    ]);
    if (rows[0]!.found !== null) continue;
    await owner.query(`CREATE ROLE ${role}`);
    made.push(role);
  }
  await owner.query('CALL grant_program_rights()');
  const address = new URL(url);
  address.searchParams.set('options', '-c role=evmarg_api');
  const pool = createPool(address.href);
  return {
    pool,
    remove: async () => {
      await pool.end();
      for (const role of made) await owner.query(`DROP OWNED BY ${role}; DROP ROLE ${role}`);
    },
  };
}

/**
 * For node --import, before the started API. Windows cannot send SIGTERM, so the process gives it to
 * itself when it gets a message. Its last line says how long after the sending of it the API ended.
 */
export const stopOnMessage = `data:text/javascript,${encodeURIComponent(`
  import { writeSync } from 'node:fs';
  process.once('message', (sentAt) => {
    const late = Date.now() - sentAt;
    const started = performance.now();
    process.once('exit', () => {
      const took = late + Math.round(performance.now() - started);
      writeSync(1, JSON.stringify({ stop: { took } }) + '\\n');
    });
    process.disconnect();
    process.emit('SIGTERM');
  });
`)}`;

export interface Stopped {
  code: number | null;
  /**
   * From the signal to the end, in milliseconds, as the API's own process measured it. It includes
   * the time in which the API was too busy to see the signal.
   */
  took: number;
  /** The same as this program saw it. On a busy computer it notices the end late. */
  seen: number;
}

/** Stops an API that was started with stopOnMessage. Its output is complete afterwards. */
export async function stopServer(server: ChildProcess, output: () => string): Promise<Stopped> {
  const started = performance.now();
  // Not 'exit': the last lines can still be on their way then.
  const ended = once(server, 'close');
  server.send(Date.now());
  const [code] = (await ended) as [number | null];
  const seen = Math.round(performance.now() - started);
  const line = /^\{"stop":.*$/m.exec(output())?.[0];
  if (!line) throw new Error(`The API ended with ${code} and did not say when:\n${output()}`);
  const { stop } = JSON.parse(line) as { stop: { took: number } };
  return { code, took: stop.took, seen };
}
