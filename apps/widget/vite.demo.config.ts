import { defineConfig } from 'vite';

// Fictional customer website that embeds the widget (port must match the
// allowed origin of the seeded demo forms).
export default defineConfig({
  root: 'demo',
  server: { port: 5174, strictPort: true },
});
