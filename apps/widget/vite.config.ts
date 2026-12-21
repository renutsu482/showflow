import { defineConfig } from 'vite';

// Builds the embeddable loader as a single self-contained IIFE script.
export default defineConfig({
  build: {
    target: 'es2020',
    lib: {
      entry: 'src/index.ts',
      name: 'ShowflowWidget',
      formats: ['iife'],
      fileName: () => 'widget.js',
    },
  },
});
