import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, expect, test } from 'vitest';

// QA, T14: the two promise rules in .vue files, on the kind of code that pages contain.
const cwd = resolve(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd });
const rules = ['@typescript-eslint/no-floating-promises', '@typescript-eslint/no-misused-promises'];

test.each([
  'web/src/pages/home/Home.vue',
  'web/src/pages/browse/Browse.vue',
  'web/src/pages/networks/Networks.vue',
  'web/src/pages/about/About.vue',
  'web/src/pages/privacy/Privacy.vue',
  'web/src/pages/results/Results.vue',
  'web/src/pages/station/Station.vue',
  'web/src/pages/station/Example.vue',
  'web/src/map/MapView.vue',
  'web/src/app/components/BaseSelect.vue',
  'web/src/pages/results/filters.ts',
])('both rules are errors in %s', async (file) => {
  const config = (await eslint.calculateConfigForFile(resolve(cwd, file))) as {
    rules: Record<string, unknown[]>;
  };
  expect(rules.map((rule) => config.rules[rule]?.[0])).toEqual([2, 2]);
});

const start = `import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
const router = useRouter();
const id = ref('');
async function save(): Promise<void> {}
`;

// Returns "rule: code of the line" for each report. The file name must be one that exists.
async function reports(lines: string[]): Promise<string[]> {
  const code = `<script setup lang="ts">\n${start}${lines.join('\n')}\n</script>\n\n<template>\n  <p />\n</template>\n`;
  const [result] = await eslint.lintText(code, { filePath: resolve(cwd, 'web/src/app/App.vue') });
  const fatal = result?.messages.find((message) => message.fatal);
  if (fatal) throw new Error(fatal.message);
  return (result?.messages ?? [])
    .filter(({ ruleId, severity }) => ruleId && rules.includes(ruleId) && severity === 2)
    .map(({ ruleId, line }) => `${ruleId?.split('/')[1]}: ${code.split('\n')[line - 1]}`);
}

// The first check loads the plugins and the types of the whole website. That is nearly all the time of
// this file: 12 s of processor time, and far more on a busy computer. It has its own limit here, so
// that the tests below are not stopped for it.
beforeAll(async () => {
  await reports([]);
}, 180_000);

test('reports lost promises and async functions where nobody waits', async () => {
  const floating = [
    'save();',
    "router.push('/');",
    'nextTick();',
    'save().then(() => undefined);',
    'onMounted(() => { save(); });',
    'Promise.all([save()]);',
  ];
  const misused = [
    'if (save()) id.value = "";',
    '[1].forEach(async () => { await save(); });',
    "window.addEventListener('resize', async () => { await save(); });",
    'setTimeout(async () => { await save(); }, 1);',
  ];
  expect(await reports([...floating, ...misused])).toEqual([
    ...floating.map((line) => `no-floating-promises: ${line}`),
    ...misused.map((line) => `no-misused-promises: ${line}`),
  ]);
});

test('accepts async hooks and watchers, and promises that are handled', async () => {
  expect(
    await reports([
      'onMounted(save);',
      'onMounted(async () => { await nextTick(); await save(); });',
      'onUnmounted(async () => { await save(); });',
      'watch(id, save);',
      'watch(id, async () => { await save(); }, { immediate: true });',
      'save().catch(console.error);',
      'save().then(() => undefined, console.error);',
      "void router.push('/');",
      "const open = async (): Promise<void> => { await router.push('/'); };",
      'await Promise.all([save(), open()]);',
    ]),
  ).toEqual([]);
});
