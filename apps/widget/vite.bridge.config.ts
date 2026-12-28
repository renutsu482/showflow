import { defaultClientConditions, defineConfig } from 'vite';

// First script of the page that runs a custom form's code; served next to frame.js.
export default defineConfig({
  resolve: { conditions: ['@showflow/source', ...defaultClientConditions] },
  build: {
    target: 'es2020',
    outDir: 'dist/assets',
    emptyOutDir: false,
    lib: {
      entry: 'src/bridge/index.ts',
      name: 'ShowflowBridge',
      formats: ['iife'],
      fileName: () => 'bridge.js',
    },
  },
});
