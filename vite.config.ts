import { defineConfig } from 'vite';
import { pwa } from './build/pwa-plugin';

// Base path: BASE_PATH env or `vite build --base=/play/smelt/`. Defaults to "/".
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [pwa('plummet')],
  build: { chunkSizeWarningLimit: 800 },
  server: { host: '127.0.0.1', port: 5391, strictPort: true },
  preview: { host: '127.0.0.1', port: 5392, strictPort: true },
});
