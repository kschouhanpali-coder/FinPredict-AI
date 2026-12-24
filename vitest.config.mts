import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@spendwise/shared': path.resolve(import.meta.dirname, 'shared/src/index.ts'),
    },
  },
  test: {
    globals: true,
    include: ['server/tests/**/*.test.ts', 'client/tests/**/*.test.tsx'],
    environmentMatchGlobs: [
      ['client/tests/**', 'jsdom'],
      ['server/tests/**', 'node'],
    ],
  },
});
