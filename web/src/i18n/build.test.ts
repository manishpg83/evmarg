// @vitest-environment node
import { resolve } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { build } from 'vite';

afterEach(() => vi.unstubAllEnvs());

/** The code of a build of this folder, as "npm run build" makes it. */
async function builtTexts(setting: string | undefined): Promise<string> {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('VITE_TEST_LANGUAGES', setting);
  const result = await build({
    configFile: false,
    root: resolve(import.meta.dirname, '../..'),
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'src/i18n/index.ts', formats: ['es'], fileName: 'texts' },
      rollupOptions: { external: ['vue', 'vue-i18n'] },
    },
  });
  const outputs = [result].flat() as { output: { fileName: string; code?: string }[] }[];
  return outputs
    .flatMap(({ output }) => output.map(({ fileName, code }) => fileName + (code ?? '')))
    .join('\n');
}

const hindi = /[\u0900-\u097F]/;

// Q-12: Hindi reaches drivers only after a native speaker has checked it.
test.each([undefined, '', 'off'])(
  'a build has no unchecked text: setting %s',
  async (setting) => {
    const code = await builtTexts(setting);
    expect(code.includes('Skip to content')).toBe(true);
    expect(hindi.test(code)).toBe(false);
    expect(code.includes('hi-test')).toBe(false);
  },
  60_000,
);

test('a build for staging and browser tests has it', async () => {
  const code = await builtTexts('on');
  expect(hindi.test(code)).toBe(true);
  expect(code.includes('hi-test')).toBe(true);
}, 60_000);
