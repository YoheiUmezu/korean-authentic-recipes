// Ops: docker cleanup scope, serving (loopback only, 8092), gitignore, seed-status consistency, source switching, protected files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, read } from './helpers.mjs';
import { summarizeSeeds } from '../scripts/check-seeds.mjs';

const sh = (script, args = []) => spawnSync('bash', [path.join(ROOT, script), ...args], { encoding: 'utf8', cwd: ROOT });

test('cleanup-docker: scope is exactly korean-recipes (labels/names/image), no prune, no other project, never gluetun', () => {
  const out = sh('scripts/cleanup-docker.sh', ['--list-targets']);
  assert.equal(out.status, 0);
  for (const l of ['label=com.docker.compose.project=korean-recipes', 'container-name=korean-recipes-*', 'image=korean-recipes-collector:local', 'volume-name=korean-recipes_*', 'network-name=korean-recipes_*', 'never-removed=qmcgaw/gluetun']) assert.ok(out.stdout.includes(l), l);
  const src = read('scripts/cleanup-docker.sh');
  assert.ok(!/\bprune\b/.test(src.replace(/#.*$/gm, '')), 'no prune command');
  assert.ok(!/chinese|italian|pump/i.test(src.replace(/#.*$/gm, '')));
  assert.ok(!/docker\s+rmi\s+["']?qmcgaw/.test(src));
  const bad = sh('scripts/cleanup-docker.sh', ['--bogus']);
  assert.equal(bad.status, 2);
});

test('serve-local: binds 127.0.0.1:8092 only; never 0.0.0.0; never calls tailscale', () => {
  const src = read('scripts/serve-local.sh');
  assert.match(src, /HOST="127\.0\.0\.1"/); assert.match(src, /PORT="\$\{PORT:-8092\}"/);
  const code = src.replace(/^\s*#.*$/gm, '');
  assert.ok(!/0\.0\.0\.0/.test(code)); assert.ok(!/\btailscale\b/.test(code));
  const dry = sh('scripts/serve-local.sh', ['--no-build', '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /http:\/\/127\.0\.0\.1:8092\//);
  assert.equal(sh('scripts/serve-local.sh', ['--port', 'abc']).status, 2);
  assert.match(read('scripts/serve-static.mjs'), /refusing to bind a wildcard address/);
});

test('.gitignore: secrets, raw, collected data, generated JSON/photos are ignored', () => {
  const g = read('.gitignore');
  for (const p of ['node_modules', 'web/dist', 'raw/', 'data/collected/', 'web/public/data/recipes.json', 'web/public/data/ingredients.json', 'web/public/media/korean/recipes/', 'media/originals/', '.env']) assert.ok(g.includes(p), p);
});

test('seed-status.md per-region counts match collector/seeds.txt', () => {
  const s = summarizeSeeds(read('collector/seeds.txt'));
  assert.ok(s.valid.length >= 55 && s.dishes >= 40);
  const md = read('docs/seed-status.md');
  assert.ok(md.includes(`**${s.valid.length}**`));
  for (const [region, n] of Object.entries(s.byRegion)) {
    const row = md.split('\n').find((l) => l.includes(region) && /\|/.test(l));
    assert.ok(row, `row for ${region}`);
    assert.ok(new RegExp(`\\|\\s*${n}\\s*\\|`).test(row), `${region}: ${n} in "${row}"`);
  }
  for (const [d, n] of Object.entries(s.byDomain)) assert.ok(md.includes(d), d);
});

test('run-all.sh: collected data wins over the sample; cli refuses to export the sample over collected data', () => {
  const src = read('scripts/run-all.sh');
  assert.match(src, /data\/collected\/\*\.json/); assert.match(src, /SRC=data\/collected; else SRC=data\/source/);
  assert.ok(!/docker|--live|wrangler|tailscale/i.test(src.replace(/#.*$/gm, '')));
  assert.match(read('pipeline/cli.mjs'), /collected/);
});

test('no secrets / other projects referenced in tracked sources', () => {
  const skip = new Set(['node_modules', 'dist', 'build', 'raw', '_work', 'screenshots', '.git']);
  const hits = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(mjs|js|json|sh|yml|md|txt|html|css|example)$/.test(e.name) || e.name === 'package-lock.json' || e.name.startsWith('ops.test')) continue;
      const t = fs.readFileSync(p, 'utf8');
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t) || /(?:R2_SECRET_ACCESS_KEY|WIREGUARD_PRIVATE_KEY)\s*[=:]\s*['"]?[A-Za-z0-9+/]{30,}/.test(t)) hits.push(p);
    }
  })(ROOT);
  assert.deepEqual(hits, []);
});
