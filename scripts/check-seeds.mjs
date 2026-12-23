#!/usr/bin/env node
// Summarises collector/seeds.txt: valid (uncommented) seeds per region and per domain, and the commented-out (held) URLs.
// The `# region=<key> dish=<name>` comment before a URL group is the curator's hint (the collector itself ignores it).
//   node scripts/check-seeds.mjs [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function summarizeSeeds(text) {
  const valid = [];
  const held = [];
  let region = null, dish = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const hint = line.match(/^#\s*region=([a-z-]+)\s+dish=(.+?)(?:\s{2,}※.*)?$/);
    if (hint) { region = hint[1]; dish = hint[2]; continue; }
    if (/^https?:\/\/\S+$/.test(line)) valid.push({ url: line, region, dish });
    const c = line.match(/^#\s*(https?:\/\/\S+)\s*(?:#\s*(.*))?$/);
    if (c) held.push({ url: c[1], note: c[2] ?? '' });
  }
  const tally = (list, key) => list.reduce((a, x) => { const k = key(x); a[k] = (a[k] ?? 0) + 1; return a; }, {});
  const host = (u) => new URL(u).hostname;
  return {
    valid, held,
    byRegion: tally(valid, (x) => x.region ?? 'unknown'),
    byDomain: tally(valid, (x) => host(x.url)),
    dishes: new Set(valid.map((x) => `${x.region}:${x.dish}`)).size,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = summarizeSeeds(fs.readFileSync(path.join(ROOT, 'collector/seeds.txt'), 'utf8'));
  if (process.argv.includes('--json')) console.log(JSON.stringify({ valid: s.valid.length, held: s.held.length, byRegion: s.byRegion, byDomain: s.byDomain, dishes: s.dishes }, null, 2));
  else {
    console.log(`valid seeds: ${s.valid.length} (${s.dishes} dishes) · held/commented URLs: ${s.held.length}`);
    for (const [k, n] of Object.entries(s.byRegion).sort()) console.log(`  region ${k}: ${n}`);
    for (const [k, n] of Object.entries(s.byDomain).sort()) console.log(`  domain ${k}: ${n}`);
  }
}
