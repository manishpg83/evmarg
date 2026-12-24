// Makes places.csv from two saved OpenStreetMap answers and our own additions.csv.
// See README.md in this folder for the steps.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseRows, stringify } from './csv.ts';
import { checkSize, newNames, placeRows, withAdditions, type Answer } from './rows.ts';

const [placesFile, districtsFile] = process.argv.slice(2);
if (!placesFile || !districtsFile) {
  console.error('Usage: node data/places/build.ts <places.json> <districts.json>');
  process.exit(2);
}
const read = (file: string | URL) => readFileSync(file, 'utf8');
const answer = (file: string) => JSON.parse(read(file)) as Answer;

const { rows, report } = placeRows(answer(placesFile), answer(districtsFile));
checkSize(rows);
const additions = parseRows(read(new URL('additions.csv', import.meta.url)));
const all = withAdditions(rows, additions);
const list = new URL('places.csv', import.meta.url);
const added = newNames(existsSync(list) ? parseRows(read(list)) : [], all);
writeFileSync(list, stringify(all));
console.log({ ...report, additions: additions.length, written: all.length });
console.log(`${added.length} new names. Read each one before you use the list (README.md):`);
for (const line of added) console.log(`  ${line}`);
