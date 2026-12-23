#!/usr/bin/env node
// Writes title_kana + title_ja ("カタカナ読み（日本語の説明）") into data/collected from data/title-readings.json.
// The table is the single place where a reading is decided; re-running is idempotent. Records of 99-excluded-samples.json are
// filter fixtures (never reach the app) and are left untouched. The table's `ko` must equal the record's title_ko.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../pipeline/lib/paths.mjs';

const table = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'title-readings.json'), 'utf8'));
const bySlug = new Map();
for (const g of table) for (const s of g.slugs) {
  if (bySlug.has(s)) throw new Error(`slug ${s} is listed in two groups`);
  bySlug.set(s, g);
}
const used = new Set();
const missing = [];
const mismatched = [];
// Production only: data/source holds test fixtures whose titles are already written in the files.
for (const dir of ['collected']) {
  const d = path.join(ROOT, 'data', dir);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.json')).sort()) {
    if (f.startsWith('99-')) continue;
    const file = path.join(d, f);
    const recs = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const r of recs) {
      const g = bySlug.get(r.slug);
      if (!g) { missing.push(`${dir}/${f}:${r.slug}`); continue; }
      if (r.title_ko !== g.ko) { mismatched.push(`${r.slug}: record ${r.title_ko} ≠ table ${g.ko}`); continue; }
      used.add(r.slug);
      r.title_kana = g.kana;
      r.title_ja = `${g.kana}（${g.desc}）`;
    }
    fs.writeFileSync(file, JSON.stringify(recs, null, 2) + '\n');
  }
}
const unused = [...bySlug.keys()].filter((s) => !used.has(s));
if (missing.length) { console.error('no reading for:', missing.join(', ')); process.exit(1); }
if (mismatched.length) { console.error('title_ko mismatch:', mismatched.join('; ')); process.exit(1); }
if (unused.length) { console.error('table slugs without a record:', unused.join(', ')); process.exit(1); }
console.log(`applied ${used.size} slugs / ${table.length} dishes`);
