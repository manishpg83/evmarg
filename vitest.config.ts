import { defineConfig } from 'vitest/config';

const database = {
  environment: 'node' as const,
  globalSetup: ['api/test/database.ts'],
  // These tests share one database, so only one file runs at a time.
  fileParallelism: false,
};

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'tools',
          environment: 'node',
          include: ['{scripts,data,ops}/**/*.test.ts'],
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: 'api',
          environment: 'node',
          include: ['api/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/dist/**', '**/*.{db,contract}.test.ts'],
          // Some start a program, which can take seconds on a busy computer.
          testTimeout: 30_000,
        },
      },
      {
        extends: './web/vite.config.ts',
        test: {
          name: 'web',
          root: './web',
          environment: 'happy-dom',
          include: ['src/**/*.test.ts'],
        },
      },
      {
        test: {
          ...database,
          name: 'db',
          include: ['api/**/*.db.test.ts'],
          testTimeout: 30_000,
        },
      },
      { test: { ...database, name: 'contract', include: ['api/src/**/*.contract.test.ts'] } },
    ],
  },
});
