// Vite plugin: after the bundle is written, generate dist/sw.js from sw.template.js with the precache lists and a content-hash VERSION.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function walk(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  }).sort();
}

/** → { version, shell[], fresh[] } for a built dist directory (paths relative to the scope root). */
export function collectPrecache(dist) {
  const all = walk(dist);
  const shell = all.filter((f) => /^(assets|fonts|icons)\//.test(f) || /^media\/korean\/fallbacks\//.test(f));
  const fresh = ['./', 'config.js', 'manifest.webmanifest', ...all.filter((f) => /^data\/[^/]+\.json$/.test(f))].filter((f) => f === './' || all.includes(f));
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(path.join(HERE, 'sw.template.js')));
  for (const f of [...shell, 'index.html', 'manifest.webmanifest']) if (all.includes(f)) { h.update(f); h.update(fs.readFileSync(path.join(dist, f))); }
  return { version: h.digest('hex').slice(0, 12), shell, fresh };
}

export function generateSw(dist) {
  const { version, shell, fresh } = collectPrecache(dist);
  const src = fs.readFileSync(path.join(HERE, 'sw.template.js'), 'utf8')
    .replace('__VERSION__', version)
    .replace('__SHELL__', JSON.stringify(shell))
    .replace('__FRESH__', JSON.stringify(fresh));
  fs.writeFileSync(path.join(dist, 'sw.js'), src);
  return { version, shell, fresh };
}

export default function pwaPlugin() {
  let outDir;
  return {
    name: 'krd-pwa-sw',
    apply: 'build',
    configResolved(cfg) { outDir = path.resolve(cfg.root, cfg.build.outDir); },
    closeBundle() { generateSw(outDir); },
  };
}
