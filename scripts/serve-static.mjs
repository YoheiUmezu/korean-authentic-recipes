// Tiny static file server used by serve-local.sh, screenshots and tests. Binds to the given host only (default 127.0.0.1), never 0.0.0.0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json; charset=utf-8', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8' };

// Revalidate everything (sw.js, index.html, manifest, config.js, data) except content-hashed bundles under /assets/.
export function cacheControl(rel) {
  return /^\/assets\/.+-[\w-]{8}\.(js|css)$/.test(rel) ? 'public, max-age=31536000, immutable' : 'no-cache';
}

export function startStaticServer(root, { host = '127.0.0.1', port = 0, cors = false } = {}) {
  if (host === '0.0.0.0' || host === '::') throw new Error('refusing to bind a wildcard address');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(path.resolve(root))) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found'); return; }
      const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': cacheControl(rel) };
      if (cors) headers['access-control-allow-origin'] = '*';
      res.writeHead(200, headers).end(buf);
    });
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve({ server, port: server.address().port, host })));
}

// CLI: node scripts/serve-static.mjs <root> <host> <port>
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [root = 'web/dist', host = '127.0.0.1', port = '8092'] = process.argv.slice(2);
  const { server, port: p } = await startStaticServer(path.resolve(root), { host, port: Number(port) });
  console.log(`serving ${root} on http://${host}:${p}/  (Ctrl-C to stop)`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
}
