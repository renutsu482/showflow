import { defaultClientConditions, defineConfig } from 'vite';

// Form page shown in the iframe; served by the API under /widget/assets.
export default defineConfig({
  base: './',
  resolve: { conditions: ['@showflow/source', ...defaultClientConditions] },
  build: {
    target: 'es2020',
    outDir: 'dist/assets',
    assetsDir: '',
    emptyOutDir: false,
    lib: {
      entry: 'src/frame/index.ts',
      name: 'ShowflowWidgetFrame',
      formats: ['iife'],
      fileName: () => 'frame.js',
      cssFileName: 'frame',
    },
  },
});
