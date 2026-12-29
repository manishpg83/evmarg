import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, expect, test } from 'vitest';

// Uses the real eslint.config.js, so it also proves that the rule is switched on for pages.
const cwd = resolve(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd });

async function problems(code: string, file: string, rule: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: resolve(cwd, file) });
  const fatal = result?.messages.find((message) => message.fatal);
  if (fatal) throw new Error(fatal.message);
  return (
    result?.messages.filter(({ ruleId, severity }) => ruleId === rule && severity === 2).length ?? 0
  );
}

const rule = 'evmarg/no-text-in-components';
const textProblems = (template: string, script = ''): Promise<number> =>
  problems(
    `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n  ${template}\n</template>\n`,
    'web/src/pages/example/Example.vue',
    rule,
  );

// lintText needs a file that TypeScript knows, so these use the name of one that exists.
const inTypeScript = (code: string): Promise<number> => problems(code, 'web/src/main.ts', rule);

const awaitRule = '@typescript-eslint/no-floating-promises';
const testFiles = ['e2e/playwright.config.ts', 'web/src/app/App.test.ts', 'api/test/env.test.ts'];

// The first check loads the plugins, and the first one in each of web, e2e and api loads the types
// there. That is nearly all the time of this file, and far more on a busy computer. It has its own
// limit here, so that the tests below are not stopped for it.
beforeAll(async () => {
  await textProblems('<p />');
  await inTypeScript('');
  for (const file of testFiles) await problems('', file, awaitRule);
}, 300_000);

test.each([
  ['text between tags', '<p>Find a charger</p>'],
  ['Hindi text', '<p>चार्जर खोजें</p>'],
  ['an attribute', '<input placeholder="Place" />'],
  ['an attribute for screen readers', '<button aria-label="Close" />'],
  ['a property of a component', '<InfoBox heading="Sorry" />'],
  ['a string in an expression', "<p>{{ ok ? 'Yes' : t('no') }}</p>"],
  ['a template string', '<p>{{ `${distance} km` }}</p>'],
  ['a bound attribute', '<img :alt="\'Map\'" />'],
  ['v-text', '<p v-text="\'Hello\'" />'],
])('reports %s', async (_name, template) => {
  expect(await textProblems(template)).toBe(1);
});

test('reports a sentence in the script', async () => {
  expect(await textProblems('<p>{{ a }}</p>', "const a = 'No stations found';")).toBe(1);
});

test.each([
  ['translated text', "<p :title=\"t('a.b')\">{{ t('home.title') }}</p>"],
  ['punctuation and numbers', '<p>{{ a }} · 24/7 &nbsp;</p>'],
  ['classes, types and links', '<RouterLink class="big" to="/about-data" />'],
  ['a comparison', "<p v-if=\"kind === 'city'\">{{ kind === 'city' }}</p>"],
])('accepts %s', async (_name, template) => {
  expect(await textProblems(template)).toBe(0);
});

test('accepts classes and messages for developers in the script', async () => {
  const script = "const a = 'card card-wide';\nif (!a) throw new Error('Map file is missing');";
  expect(await textProblems('<p :class="a" />', script)).toBe(0);
});

test.each([
  ['a value inside "as"', "<p>{{ (ok ? 'Yes' : t('no')) as string }}</p>"],
  ['a value with "!"', "<p>{{ ('yes')! }}</p>"],
  ['a method of a string', "<p>{{ 'yes'.trim() }}</p>"],
  ['the separator of a list', "<p>{{ names.join(' and ') }}</p>"],
  ['a function that is called at once', "<p>{{ (() => 'yes')() }}</p>"],
  ['an argument of a function', "<p>{{ format('Out of service') }}</p>"],
  ['a value for a translation', "<p>{{ t('a.b', { place: 'Your location' }) }}</p>"],
  ['a list in v-for', '<p v-for="x in [\'Fast\', name]" :key="x">{{ x }}</p>'],
  ['a list for a property', '<InfoBox :options="[\'Fast\', name]" />'],
  ['an event handler', '<button @click="message = \'Saved\'" />'],
  ['v-html', '<p v-html="\'<b>open</b>\'" />'],
  ['v-bind with a lookup', '<img v-bind="ok ? { alt: \'map\' } : {}" />'],
  ['a value typed in a search box', '<input value="Surat" />'],
  ['a property named by the rule', '<InfoBox button-text="retry" />'],
  ['the same in camelCase', '<InfoBox emptyMessage="nothing" />'],
  ['the same when bound', '<InfoBox :tooltip="\'nothing\'" />'],
  ['a capitalised word in any property', '<InfoBox confirm="Delete" />'],
  ['a sentence in any property', '<InfoBox confirm="yes, delete it" />'],
  ['a sentence in a data attribute', '<p data-tip="Open all day" />'],
])('reports %s once', async (_name, template) => {
  // vue/no-v-html also reports v-html, but only this rule is counted.
  expect(await textProblems(template)).toBe(1);
});

test.each([
  ['identifiers of other elements', '<input aria-describedby="hint error" />'],
  ['classes', "<p :class=\"['card active', { 'is open': ok }, cx('big card')]\" />"],
  ['styles', '<p style="color: red" :style="{ border: \'thin solid\' }" />'],
  ['drawings', '<svg viewBox="0 0 24 24"><path d="M12 2 L4 20 L20 20 Z" /></svg>'],
  ['the value of a radio button', '<input type="radio" value="Fast" />'],
  ['a route', '<RouterLink :to="{ name: \'Home\' }" />'],
  ['a key chosen from a list', "<p>{{ t({ a: 'home.open', b: 'home.closed' }[k]) }}</p>"],
  ['a key press', "<p @keydown=\"$event.key === 'Enter' && emit('close')\" />"],
  ['a list of values', '<p v-for="kind in [\'fast\', \'slow\']" :key="kind" />'],
])('accepts %s', async (_name, template) => {
  expect(await textProblems(template)).toBe(0);
});

test.each([
  ['a sentence', "export const a = 'No stations found near you';"],
  ['two words in lower case', "export const a = 'try again';"],
  ['a number with a unit', 'export const a = `${b} km`;'],
  ['a word with an end', "export const a = 'Loading…';"],
  ['words with a hyphen', "export const a = 'Wi-Fi available';"],
  ['HTML', 'export const a = `<strong>Open</strong><p>${b}</p>`;'],
  ['Hindi', "export const a = 'खोजें';"],
  ['a word under a name for text', "export const title = 'Search';"],
  ['a list of labels', "export const statusLabels = { open: 'Open', other };"],
  ['a computed label', "export const label = computed(() => (ok ? 'Open' : other));"],
  ['a function that returns a label', "export function labelFor() { if (a) return 'Open'; }"],
  ['a word given to a reference', "message.value = 'Saved';"],
  ['a word put on the page', "node.textContent = 'Open';"],
  ['the name of the site', "document.title = 'EVMarg';"],
  ['a word in a pop-up', "new Popup().setText('open');"],
  ['a label for screen readers', "node.setAttribute('aria-label', 'close');"],
  ['a child of h()', "h('p', { class: 'big' }, 'open');"],
  ['a label on the map', "const layout = { 'text-field': 'Charger' };"],
])('reports %s in a .ts file once', async (_name, code) => {
  expect(await inTypeScript(code)).toBe(1);
});

test.each([
  [
    'map fonts',
    "const layout = { 'text-font': ['Noto Sans Devanagari Regular v1', 'Open Font'] };",
  ],
  ['a list of fonts', "const a = 'Noto Sans, Arial, sans-serif';"],
  ['closed and relative SVG paths', "const a = ['M12 2 L4 20 L20 20 Z', 'm1.5,2c-1 0 2 3 4 5z'];"],
  ['CSS', "const a = ['0 auto', '1px solid red', 'top left', 'opacity 0.2s ease'];"],
  ['options of a window', "window.open(a, '_blank', 'noopener noreferrer');"],
  ['a media query', "const a = '(min-width: 600px) and (max-width: 900px)';"],
  ['selectors', "document.querySelector('main button');"],
  ['classes', "const cardClass = 'card active'; node.classList.add('big card');"],
  ['a class with a value', 'const a = `card ${size}`;'],
  ['types and comparisons', "type A = 'Fast charger'; if (a === 'Fast charger') b();"],
  ['names of data', "const a = { type: 'FeatureCollection' }; const b = 'Point';"],
  ['a translation key under a name for text', "const title = 'home.title';"],
  ['messages for developers', "console.warn('No map file'); throw new TypeError('Not a map');"],
  ['addresses', 'const a = `/api/v1/stations/${id}`;'],
])('accepts %s in a .ts file', async (_name, code) => {
  expect(await inTypeScript(code)).toBe(0);
});

test('a missing await is reported in browser tests, page tests and API tests', async () => {
  const code = 'async function open() {}\nopen();\n';
  for (const file of testFiles) {
    expect(await problems(code, file, awaitRule), file).toBe(1);
  }
});

test('a missing await is reported in the script of a page, and correct code is accepted', async () => {
  const missing = (call: string): Promise<number> =>
    problems(
      `<script setup lang="ts">\nasync function open(): Promise<void> {}\n${call}\n</script>\n\n<template>\n  <p />\n</template>\n`,
      'web/src/app/App.vue',
      awaitRule,
    );
  expect(await missing('open();')).toBe(1);
  expect(await missing('await open();')).toBe(0);
  expect(await missing('open().catch(console.error);')).toBe(0);
});

test('no real page has the name that eslint.config.js leaves out of the await check', () => {
  expect(existsSync(resolve(cwd, 'web/src/pages/example/Example.vue'))).toBe(false);
});
