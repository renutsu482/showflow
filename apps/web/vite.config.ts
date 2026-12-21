import react from '@vitejs/plugin-react';
import { defaultClientConditions, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

import { PRODUCT_NAME } from './src/config/product.ts';

// Workspace packages expose their TypeScript sources under this condition.
const conditions = ['@showflow/source', ...defaultClientConditions];

/** Replaces %PRODUCT_NAME% in index.html with the single product name constant. */
function productName(): Plugin {
  return {
    name: 'showflow-product-name',
    transformIndexHtml: (html) => html.replaceAll('%PRODUCT_NAME%', PRODUCT_NAME),
  };
}

export default defineConfig({
  plugins: [react(), productName()],
  resolve: { conditions },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change less often than app code: separate chunks cache longer.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
            },
            { name: 'vendor', test: /node_modules/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Same origin for the browser: the session cookie and the Origin check
      // work without CORS. The Origin header is passed through unchanged.
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3001',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Full user flows in jsdom are slow when all workspaces test in parallel.
    testTimeout: 15_000,
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
