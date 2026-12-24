// Checks values against docs/architecture/api-contract.yaml itself, so that the mock API refuses what
// the real one refuses, and its rules cannot differ from the contract.
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import contract from '../../../../api/src/contract/openapi.json';
import type { ErrorBody } from '../api/client.ts';

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats.default(ajv);
ajv.addSchema(contract, 'contract');

// Reading a schema is slow, so each is read once.
const known = new Map<string, ValidateFunction>();
function validatorFor(pointer: string): ValidateFunction {
  const validate = known.get(pointer) ?? ajv.compile({ $ref: `contract#${pointer}` });
  known.set(pointer, validate);
  return validate;
}

/** What is wrong with a value, in words for developers. Empty when it fits "components/schemas". */
export function schemaProblems(schema: string, value: unknown): string {
  const validate = validatorFor(`/components/schemas/${schema}`);
  return validate(value) ? '' : `${schema}: ${ajv.errorsText(validate.errors)}`;
}

type Fields = ErrorBody['fields'];

function fieldOf({ instancePath, keyword, params, message = '' }: ErrorObject): Fields[number] {
  const steps = instancePath.split('/').slice(1);
  if (keyword === 'required') steps.push(String(params.missingProperty));
  if (keyword === 'additionalProperties') steps.push(String(params.additionalProperty));
  return { path: steps.join('.'), problem: message };
}

const originSchemas: Record<string, string> = {
  device: 'DeviceOrigin',
  place: 'PlaceOrigin',
  area: 'AreaOrigin',
};

/** The fields of a request body that the contract refuses. */
export function refusedFields(path: '/searches' | '/places/search' | '/events', body: unknown) {
  const step = path.replaceAll('/', '~1');
  const validate = validatorFor(`/paths/${step}/post/requestBody/content/application~1json/schema`);
  if (validate(body)) return [];
  const errors = (validate.errors ?? []).map(fieldOf);
  // A wrong origin breaks all three forms of it. Only the form that was meant says what is wrong.
  const origin = (body as { origin?: { kind?: unknown } } | null)?.origin;
  const meant = originSchemas[String(origin?.kind)];
  if (!origin || !meant) return errors;
  const check = validatorFor(`/components/schemas/${meant}`);
  const own = check(origin) ? [] : (check.errors ?? []).map(fieldOf);
  return [
    ...errors.filter((field) => !/^origin(\.|$)/.test(field.path)),
    ...own.map((field) => ({ ...field, path: `origin.${field.path}` })),
  ];
}

/** Whether a value fits a pattern of the contract: a state in an address, or a station ID. */
export const fitsState = (value: string): boolean => schemaProblems('Slug', value) === '';
export const fitsStationId = (value: string): boolean =>
  validatorFor('/paths/~1stations~1%7BstationId%7D/get/parameters/0/schema')(value) as boolean;
