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
    files: ['**/*.{ts,vue}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        // The same for .ts and .vue: a difference makes TypeScript load everything again.
        extraFileExtensions: ['.vue'],
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    // The tests in scripts/tests/ use this name for their examples. The file does not exist, and
    // TypeScript refuses such files. (allowDefaultProject accepts it, but takes three times as long.)
    files: ['web/src/pages/example/Example.vue'],
    languageOptions: { parserOptions: { projectService: false } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'off',
      '@typescript-eslint/no-misused-promises': 'off',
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
