import { defineConfig } from 'vitest/config';

// Resolve workspace packages to their TypeScript sources, so tests do not
// depend on a previous build. The rest are Vite's default server conditions.
const conditions = ['@showflow/source', 'module', 'node', 'development|production'];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: conditions } },
  test: {
    environment: 'node',
    globalSetup: ['./test/global-setup.ts'],
    // Database tests share one database and truncate it between tests.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
    },
  },
});
