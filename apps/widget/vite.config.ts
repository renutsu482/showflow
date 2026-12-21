/// <reference types="vitest/config" />
import { defaultClientConditions, defineConfig } from 'vite';

// Loader script embedded by customer websites: one small, self-contained IIFE.
// The form itself is a separate build (vite.frame.config.ts).
export default defineConfig({
  resolve: { conditions: ['@showflow/source', ...defaultClientConditions] },
  build: {
    target: 'es2020',
    emptyOutDir: true,
    lib: {
      entry: 'src/loader/index.ts',
      name: 'ShowflowWidgetLoader',
      formats: ['iife'],
      fileName: () => 'widget.js',
    },
  },
  test: {
    environment: 'jsdom',
  },
});
