import { defineConfig } from 'vite';
import pwaPlugin from './pwa-plugin.mjs';

// Static build → web/dist. `public/` (data/, media/, icons/, config.js) is copied as-is, so dist/data/*.json and dist/media/** exist.
export default defineConfig({
  plugins: [pwaPlugin()],
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', sourcemap: false },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
});
