import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, expect, test } from 'vitest';

// QA, T1: tries the lint rule of AC-44 on the real wording of the approved mockups, and on page code
// that keeps its text in the translation files.
const cwd = resolve(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd });

async function reportedLines(code: string): Promise<Set<number>> {
  const filePath = resolve(cwd, 'web/src/pages/example/Example.vue');
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result?.messages.find((message) => message.fatal);
  if (fatal) throw new Error(fatal.message);
  const found = result?.messages.filter(({ ruleId }) => ruleId === 'evmarg/no-text-in-components');
  return new Set(found?.map(({ line }) => line));
}

// The first check loads the plugins, which is slow on a busy computer. It has its own limit here, so
// that the first test is not stopped for it.
beforeAll(async () => {
  await reportedLines('<template>\n<p />\n</template>\n');
}, 300_000);

function mockupTexts(): string[] {
  const folder = resolve(cwd, 'docs/design/mockups');
  const texts = readdirSync(folder).flatMap((name) => {
    const html = readFileSync(resolve(folder, name), 'utf8').replace(
      /<(style|script)[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g,
      '',
    );
    return [...html.matchAll(/>([^<>]+)</g)].map(([, text = '']) =>
      text
        .replace(/&[a-z#\d]+;/gi, ' ')
        .replace(/[{}"]/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
  });
  return [...new Set(texts)].filter((text) => /\p{L}/u.test(text));
}

test.each([
  ['between tags', (text: string) => `<p>${text}</p>`],
  ['in an expression', (text: string) => `<p>{{ ok ? ${JSON.stringify(text)} : a }}</p>`],
  ['in a label for screen readers', (text: string) => `<p aria-label="${text}" />`],
])('reports every text of the mockups %s', async (_name, write) => {
  const texts = mockupTexts();
  expect(texts.length).toBeGreaterThan(100);
  const lines = await reportedLines(`<template>\n${texts.map(write).join('\n')}\n</template>\n`);
  expect(texts.filter((_text, i) => !lines.has(i + 2))).toEqual([]);
});

test('accepts a page that takes its text from the translation files', async () => {
  const code = `<script setup lang="ts">
const statusKeys = { operational: 'results.status.operational', unknown: 'results.status.unknown' };
const title = computed(() => t('results.title', { count: props.stations.length }));
const sortOptions = [{ value: 'distance', label: t('results.sort.distance') }];
const cardClass = (ok: boolean) => ['card', ok ? 'card card--ok' : 'card card--off'];
const url = \`https://www.google.com/maps/dir/?api=1&destination=\${place}\`;
const media = window.matchMedia('(min-width: 900px)');
const date = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' });
if (['ArrowDown', 'Home', 'End'].includes(event.key)) event.preventDefault();
</script>
<template>
  <section class="results results--wide" aria-labelledby="results-title" :aria-busy="loading">
    <h1 id="results-title" tabindex="-1">{{ title }}</h1>
    <button v-for="v in ['list', 'map']" :key="v" role="tab" @click="view = v">
      {{ t(\`results.view.\${v}\`) }}
    </button>
    <BaseSelect :options="sortOptions" name="sort" size="small" :label="t('results.sort')" />
    <RouterLink :to="{ name: 'station', params: { id } }">{{ name }}</RouterLink>
    <time :datetime="checkedOn">{{ d(checkedOn, 'short') }}</time>
  </section>
</template>
`;
  expect([...(await reportedLines(code))]).toEqual([]);
});
