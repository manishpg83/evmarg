// The API contract is docs/architecture/api-contract.yaml. This script makes code from it.
//   write  makes the files again
//   check  fails if the contract is not valid, or the files do not match it
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { Validator } from '@seriousme/openapi-schema-validator';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import openapiTS, { astToString } from 'openapi-typescript';
import { parse } from 'yaml';

const root = resolve(import.meta.dirname, '..');
const source = resolve(root, 'docs/architecture/api-contract.yaml');

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function readContract(): Json {
  return parse(readFileSync(source, 'utf8')) as Json;
}

async function generate(): Promise<Map<string, string>> {
  const note = '// Made by "npm run contract:types" from api-contract.yaml. Do not edit.\n\n';
  const ast = await openapiTS(readFileSync(source, 'utf8'), { rootTypes: true });
  const types = note + astToString(ast);
  return new Map([
    ['api/src/contract/types.ts', types],
    ['web/src/contract/types.ts', types],
    // The API checks requests, and tests check answers, against the schemas in this file.
    ['api/src/contract/openapi.json', `${JSON.stringify(readContract(), null, 2)}\n`],
  ]);
}

/** Problems in the contract itself: its OpenAPI form, and examples that break their own schema. */
export async function contractProblems(contract: Json): Promise<string[]> {
  const result = await new Validator().validate(
    structuredClone(contract) as Record<string, unknown>,
  );
  if (!result.valid) return [`Not valid OpenAPI: ${JSON.stringify(result.errors)}`];

  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats.default(ajv);
  ajv.addSchema(contract as object, 'contract');
  const problems: string[] = [];

  const visit = (node: Json, pointer: string): void => {
    if (node === null || typeof node !== 'object') return;
    if (!Array.isArray(node) && node.schema !== undefined) {
      const examples: [string, Json][] = [];
      if (node.example !== undefined) examples.push(['example', node.example]);
      if (node.examples && typeof node.examples === 'object' && !Array.isArray(node.examples)) {
        for (const [name, example] of Object.entries(node.examples)) {
          examples.push([`examples/${name}`, (example as { value: Json }).value]);
        }
      }
      for (const [name, value] of examples) {
        const validate = ajv.compile({ $ref: `contract#${pointer}/schema` });
        if (!validate(value)) {
          problems.push(`${pointer}/${name}: ${ajv.errorsText(validate.errors)}`);
        }
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === 'example' || key === 'examples') continue;
      const step = encodeURIComponent(key.replaceAll('~', '~0').replaceAll('/', '~1'));
      visit(child, `${pointer}/${step}`);
    }
  };
  visit(contract, '');
  return problems;
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command !== 'write' && command !== 'check') {
    throw new Error('Use: node scripts/contract.ts write|check');
  }
  const problems = await contractProblems(readContract());
  const files = await generate();
  for (const [name, wanted] of files) {
    const path = resolve(root, name);
    if (command === 'write') {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, wanted);
      console.log(`Wrote ${relative(root, path)}`);
      continue;
    }
    let found = '';
    try {
      found = readFileSync(path, 'utf8');
    } catch {
      // A missing file is reported below as different.
    }
    if (found !== wanted) problems.push(`${name} does not match. Run: npm run contract:types`);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
  if (command === 'check') console.log('Contract: valid, and the generated files match it.');
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
