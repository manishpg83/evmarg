import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import vue from 'eslint-plugin-vue';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { noTextInComponents } from './scripts/lint/no-text-in-components.ts';

export default defineConfig(
  globalIgnores([
    '**/dist/',
    '**/node_modules/',
    '**/test-results/',
    '**/playwright-report/',
    'coverage/',
    'release/',
    'docs/',
    '.agency/',
    '.claude/',
    'web/public/mockServiceWorker.js',
    '*/src/contract/types.ts',
  ]),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  tseslint.configs.recommended,
  vue.configs['flat/recommended'],
  {
    files: ['**/*.{js,ts}'],
    ignores: ['web/src/**'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['web/src/**', 'e2e/**'],
    languageOptions: { globals: globals.browser },
  },
  {
    // A forgotten "await" can lose an error or a database change.
    // In a test it can turn a failure into a pass.
    // Not for .vue files: TypeScript then refuses every file name that does not exist, and the tests
    // of the lint rule below use such names. Reviewers look for it there.
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    // Interface text belongs in web/src/i18n/ (AC-44). Mock answers are data, not interface text.
    files: ['web/src/**/*.{ts,vue}'],
    ignores: ['web/src/{i18n,contract,mocks}/**', '**/*.test.ts'],
    plugins: { evmarg: { rules: { 'no-text-in-components': noTextInComponents } } },
    rules: { 'evmarg/no-text-in-components': 'error' },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      // Text from the sheet is plain text (BR-23).
      'vue/no-v-html': 'error',
      // Pages are named after their folder, such as Home.vue.
      'vue/multi-word-component-names': 'off',
      // TypeScript reports these.
      'no-undef': 'off',
    },
  },
  prettier,
);
