// What the contract says about requests, read from the contract itself so that the two cannot differ.
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import contract from '../contract/openapi.json' with { type: 'json' };
import type { SchemaSearchRequest } from '../contract/types.ts';
import { Refused, type Fields } from './errors.ts';

const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema(contract, 'contract');
const compile = <T>(pointer: string): ValidateFunction<T> =>
  ajv.compile<T>({ $ref: `contract#${pointer}` });
const compileBody = <T>(path: keyof typeof contract.paths): ValidateFunction<T> =>
  compile(`/paths/${path.replaceAll('/', '~1')}/post/requestBody/content/application~1json/schema`);

const originForms = {
  device: compile('/components/schemas/DeviceOrigin'),
  place: compile('/components/schemas/PlaceOrigin'),
  area: compile('/components/schemas/AreaOrigin'),
};

const words = (values: unknown[]): string => values.map(String).join(', ');

/** Names fields of the contract only: a name that the sender made up could be a place (AC-37). */
function fieldOf({ instancePath, keyword, params, message }: ErrorObject): Fields[number] {
  const steps = instancePath.split('/').slice(1);
  let problem = message ?? 'is not valid';
  if (keyword === 'required') {
    steps.push(String(params.missingProperty));
    problem = 'is required';
  } else if (keyword === 'additionalProperties') {
    problem = 'has a field that is not in the contract';
  } else if (keyword === 'enum') {
    problem = `must be one of: ${words(params.allowedValues as unknown[])}`;
  }
  return { path: steps.join('.') || 'body', problem };
}

// A body of 8 KB can hold thousands of wrong values. More than this helps nobody.
const mostFields = 200;

function refuse(fields: Fields): never {
  // One problem for each field. Of a wrong type and a wrong choice, the choice comes last.
  const different = new Map(fields.map((field) => [field.path, field]));
  throw new Refused([...different.values()].slice(0, mostFields));
}

function check<T>(validate: ValidateFunction<T>, value: unknown): T {
  if (!validate(value)) refuse((validate.errors ?? []).map(fieldOf));
  return value;
}

const searchBody = compileBody<SchemaSearchRequest>('/searches');

/** The schema tries all three forms of origin. Only the form that was meant says what is wrong. */
function originProblems(origin: unknown): Fields {
  if (typeof origin !== 'object' || origin === null || Array.isArray(origin)) {
    return [{ path: 'origin', problem: 'must be object' }];
  }
  const { kind } = origin as { kind?: unknown };
  if (typeof kind !== 'string' || !Object.hasOwn(originForms, kind)) {
    return [{ path: 'origin.kind', problem: `must be one of: ${words(Object.keys(originForms))}` }];
  }
  const form = originForms[kind as keyof typeof originForms];
  if (form(origin)) return [];
  return (form.errors ?? []).map(fieldOf).map(({ path, problem }) => ({
    path: path === 'body' ? 'origin' : `origin.${path}`,
    problem,
  }));
}

export function checkSearch(body: unknown): SchemaSearchRequest {
  if (!searchBody(body)) {
    const others = (searchBody.errors ?? []).filter(
      ({ instancePath }) => !/^\/origin(\/|$)/.test(instancePath),
    );
    const { origin } = (body ?? {}) as { origin?: unknown };
    refuse([...others.map(fieldOf), ...(origin === undefined ? [] : originProblems(origin))]);
  }
  // The contract says this in words only.
  const isArea = body.origin.kind === 'area';
  if (isArea !== (body.radiusKm === null)) {
    const problem = isArea ? 'must be null for an area' : 'must be 5, 10, 25 or 50';
    refuse([{ path: 'radiusKm', problem }]);
  }
  return body;
}

const placesBody = compileBody<{ text: string }>('/places/search');

export function checkPlaceText(body: unknown): string {
  const { text } = (body ?? {}) as { text?: unknown };
  // The length is measured after trimming.
  const trimmed = typeof text === 'string' ? { ...(body as object), text: text.trim() } : body;
  return check(placesBody, trimmed).text;
}

const eventsBody = compileBody<{ type: 'station_opened' | 'directions_pressed' }>('/events');
export const checkEvent = (body: unknown) => check(eventsBody, body).type;

const inPath = {
  state: compile<string>('/components/schemas/Slug'),
  stationId: compile<string>('/paths/~1stations~1%7BstationId%7D/get/parameters/0/schema'),
};

/** A part of the address. */
export function checkParameter(name: keyof typeof inPath, value: unknown): string {
  const validate = inPath[name];
  if (!validate(value)) {
    refuse((validate.errors ?? []).map((error) => ({ ...fieldOf(error), path: name })));
  }
  return value;
}

const routes = Object.entries(contract.paths).map(([path, methods]) => ({
  address: new RegExp(`^${contract.servers[0]!.url}${path.replace(/\{\w+\}/g, '[^/]+')}$`),
  allow: Object.keys(methods)
    .map((method) => (method === 'get' ? 'GET, HEAD' : method.toUpperCase()))
    .join(', '),
}));

/** For the Allow header. Undefined when the contract has no such address. */
export function allowedMethods(url: string): string | undefined {
  const [address = ''] = url.split('?');
  return routes.find((route) => route.address.test(address))?.allow;
}
