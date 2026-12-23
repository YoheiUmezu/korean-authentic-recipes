// Test helper: serves a temp COPY of web/dist on 127.0.0.1 whose config.js points R2_BASE_URL at a SECOND local origin
// (a different port = cross-origin, like R2) that serves dist/media WITHOUT CORS headers. Used by pwa-check / screenshots so that
// (1) nothing leaves the machine, and (2) cross-origin <img> loading (opaque responses) is exercised under the service worker.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStaticServer } from './serve-static.mjs';

export async function startLocalDist(distDir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'krd-dist-'));
  fs.cpSync(distDir, tmp, { recursive: true });
  const mediaRoot = path.join(tmp, 'media');
  const media = await startStaticServer(mediaRoot);
  const base = `http://127.0.0.1:${media.port}`;
  fs.writeFileSync(path.join(tmp, 'config.js'), `window.APP_CONFIG = { R2_BASE_URL: ${JSON.stringify(base)} };\n`);
  const app = await startStaticServer(tmp);
  return {
    appUrl: `http://127.0.0.1:${app.port}/`,
    mediaBase: base,
    close: async () => {
      await Promise.all([app, media].map((s) => new Promise((r) => s.server.close(r))));
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}
