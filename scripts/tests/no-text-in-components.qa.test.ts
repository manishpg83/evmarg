import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, expect, test } from 'vitest';

// QA, T1: text that a visitor would see but that the first version of the rule let through (AC-44).
const cwd = resolve(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd });

async function isReported(template: string, script = ''): Promise<boolean> {
  const code = `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n  ${template}\n</template>\n`;
  const filePath = resolve(cwd, 'web/src/pages/example/Example.vue');
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result?.messages.find((message) => message.fatal);
  if (fatal) throw new Error(fatal.message);
  return Boolean(
    result?.messages.some(
      ({ ruleId, severity }) => ruleId === 'evmarg/no-text-in-components' && severity === 2,
    ),
  );
}

// The first check loads the plugins, which is slow on a busy computer. It has its own limit here, so
// that the first test is not stopped for it.
beforeAll(async () => {
  await isReported('<p />');
}, 300_000);

test.each([
  ['the label of a submit button', '<input type="submit" value="Search" />'],
  ['a lookup in an object', "<p>{{ { open: 'Open', closed: 'Closed' }[status] }}</p>"],
  ['a lookup in an array', "<p>{{ ['Yes', 'No'][index] }}</p>"],
  ['a string with a type', "<p>{{ 'Yes' as string }}</p>"],
  ['v-bind with an object', '<img v-bind="{ alt: \'Map\' }" />'],
  ['a bound textContent', '<p :textContent="\'Hello\'" />'],
])('reports %s', async (_name, template) => {
  expect(await isReported(template)).toBe(true);
});

test.each([
  ['a sentence in lower case', "const a = 'no stations found';"],
  ['a sentence that starts with a number', "const a = '20 stations found';"],
  ['a template that starts with a value', 'const a = `${n} stations found nearby`;'],
  ['a template with a value inside', 'const a = `Found ${n} stations`;'],
  ['text given to a function such as showError', "const a = showError('Please try again');"],
])('reports %s in the script', async (_name, script) => {
  expect(await isReported('<p>{{ a }}</p>', script)).toBe(true);
});

test.each([
  ['a font name', "const a = 'Noto Sans';"],
  ['an SVG path', "const a = 'M10 20 L30 40';"],
])('accepts %s in the script', async (_name, script) => {
  expect(await isReported('<p :data-a="a" />', script)).toBe(false);
});

test('accepts a translation key that looks like text', async () => {
  expect(await isReported("<p>{{ t('Yes') }}</p>")).toBe(false);
});
