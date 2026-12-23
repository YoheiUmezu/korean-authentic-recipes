#!/usr/bin/env node
// Pipeline CLI: node pipeline/cli.mjs <extract|normalize|validate|export|all> [options]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { defaults, defaultSourceDir, ROOT } from './lib/paths.mjs';
import { loadDictionary } from './lib/normalize.mjs';
import { loadSourceRecords, loadRegions, normalizeAll, excludedReportMarkdown } from './lib/build.mjs';
import { validateDictionary, validateRecipes, validateRegions, validateDb, printErrors } from './lib/validate.mjs';
import { openDb, upsertAll, counts, readDataset } from './lib/db.mjs';
import { exportDataset, applyImageFallbacks, stableStringify, writeIfChanged } from './lib/export.mjs';
import { extractPage, draftFromPage } from './lib/extract-sites.mjs';

const { positionals, values: o } = parseArgs({
  allowPositionals: true,
  options: {
    source: { type: 'string', default: defaults.source },
    dictionary: { type: 'string', default: defaults.dictionary },
    categories: { type: 'string', default: defaults.categories },
    regions: { type: 'string', default: defaults.regions },
    db: { type: 'string', default: defaults.db },
    out: { type: 'string', default: defaults.outData },
    build: { type: 'string', default: defaults.buildDir },
    raw: { type: 'string', default: defaults.raw },
    'out-extracted': { type: 'string', default: defaults.extracted },
    quiet: { type: 'boolean', default: false },
    'allow-sample': { type: 'boolean', default: false },
  },
});
const cmd = positionals[0] ?? 'all';
const log = (...a) => { if (!o.quiet) console.log(...a); };

function fail(title, errs) {
  console.error(`\n✖ ${title} — ${errs.length} error(s)`);
  printErrors(errs);
  process.exit(1);
}

function cmdExtract() {
  // Curator digests: one JSON per collected page, keyed by the manifest id. Not data/collected records.
  const manifestFile = path.join(o.raw, 'manifest.json');
  if (!fs.existsSync(manifestFile)) { console.error(`no manifest at ${manifestFile}; run the collector first`); process.exit(1); }
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  let n = 0, empty = 0;
  for (const [url, e] of Object.entries(manifest.entries).sort()) {
    if (e.status !== 'ok') continue;
    const html = fs.readFileSync(path.join(o.raw, e.html), 'utf8');
    const meta = e.meta ? JSON.parse(fs.readFileSync(path.join(o.raw, e.meta), 'utf8')) : {};
    const page = extractPage(html, { url });
    const draft = { id: e.id, ...draftFromPage(page, { url, source_name: meta.source_name, source_tier: meta.source_tier }), image_files: (e.images ?? []).map((i) => i.file) };
    writeIfChanged(path.join(o['out-extracted'], `${e.id}.json`), stableStringify(draft));
    n++;
    if (!page.ingredients.length || !page.steps.length) empty++;
    log(`  ${e.id.slice(0, 44).padEnd(44)} ${page.method.padEnd(16)} ingredients=${String(page.ingredients.length).padStart(2)} steps=${String(page.steps.length).padStart(2)}  ${page.title.slice(0, 24)}`);
  }
  log(`extract: ${n} page digest(s) → ${path.relative(process.cwd(), o['out-extracted'])} (${empty} without both ingredients and steps: non-recipe or prose pages)`);
}

function runAll({ withExport }) {
  const dictionary = loadDictionary(o.dictionary);
  const categories = JSON.parse(fs.readFileSync(o.categories, 'utf8'));
  const regions = loadRegions(o.regions);
  const regionErrs = validateRegions(regions);
  if (regionErrs.length) fail('region table invalid', regionErrs);
  // Guard: the committed sample (data/source) must never overwrite the served output while curated data exists.
  const sampleDir = path.join(ROOT, 'data', 'source');
  if (withExport && path.resolve(o.source) === sampleDir && path.resolve(o.out) === path.resolve(defaults.outData) && defaultSourceDir() !== sampleDir && !o['allow-sample']) {
    console.error('refusing to export the sample data/source over web/public/data while data/collected exists (use --source data/collected, or --allow-sample / --out <dir> for a throw-away export)');
    process.exit(2);
  }
  log(`source: ${path.relative(process.cwd(), path.resolve(o.source)) || '.'}`);
  const source = loadSourceRecords(o.source);
  const norm = normalizeAll(source, dictionary, regions);
  const dictErrs = validateDictionary(dictionary, categories, norm.collisions);
  if (dictErrs.length) fail('ingredient dictionary invalid', dictErrs);

  fs.mkdirSync(o.build, { recursive: true });
  writeIfChanged(path.join(o.build, 'excluded-report.json'), stableStringify(norm.excluded));
  writeIfChanged(path.join(o.build, 'excluded-report.md'), excludedReportMarkdown(norm.excluded, source.length));
  log(`normalize: ${source.length} source record(s) → ${norm.recipes.length} accepted, ${norm.excluded.length} excluded (build/excluded-report.md)`);
  for (const e of norm.excluded) log(`  − excluded ${e.slug}: ${[...new Set(e.hits.map((h) => h.rule))].join(', ')}`);

  const errs = validateRecipes(norm.recipes, dictionary, categories, regions, norm.metas);
  if (errs.length) fail('record validation failed (nothing was written to the database)', errs);

  const db = openDb(o.db);
  upsertAll(db, { dictionary, recipes: norm.recipes, metas: norm.metas });
  const dbErrs = validateDb(db);
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length) dbErrs.push({ code: 'FOREIGN_KEY', where: 'db', message: `${fk.length} foreign key violation(s)` });
  const c = counts(db);
  if (dbErrs.length) { db.close(); fail('database integrity check failed', dbErrs); }
  const dup = db.prepare('SELECT COUNT(*) n FROM (SELECT slug FROM recipes GROUP BY slug HAVING COUNT(*)>1)').get().n;
  log('integrity check: OK');
  log(`  recipes=${c.recipes} ingredients=${c.ingredients} recipe_ingredients=${c.recipe_ingredients}`);
  const byRegion = db.prepare('SELECT region r, COUNT(*) n FROM recipes GROUP BY region ORDER BY region').all().map((r) => `${r.r}=${r.n}`).join(' ');
  log(`  by region: ${byRegion}`);
  log(`  duplicate slugs=${dup} missing required fields=0 unregistered canonicals=0 bad scores=0 image keys outside korean/=0`);
  const usedCount = new Set(norm.recipes.flatMap((r) => r.ingredients.map((i) => i.canonical))).size;
  log(`  ingredients referenced by recipes: ${usedCount}/${c.ingredients}`);

  if (withExport) {
    const ds = readDataset(db);
    // Only for the served output: throw-away exports (--out <dir>) keep the canonical recipes/<slug>.webp keys.
    if (path.resolve(o.out) === path.resolve(defaults.outData)) {
      const photoDir = path.join(ROOT, 'web', 'public', 'media', 'korean', 'recipes');
      ds.recipes = applyImageFallbacks(ds.recipes, (slug) => fs.existsSync(path.join(photoDir, `${slug}.webp`)));
      log(`image_key: ${ds.recipes.filter((r) => r.image_key.startsWith('korean/fallbacks/')).length} recipe(s) without photo → category fallback`);
    }
    const { written } = exportDataset(ds, categories, regions, o.out);
    log(`export: ${Object.entries(written).map(([f, w]) => `${f}${w ? ' (written)' : ' (unchanged)'}`).join(', ')} → ${path.relative(process.cwd(), o.out)}`);
  }
  db.close();
  return { counts: c, excluded: norm.excluded.length };
}

switch (cmd) {
  case 'extract': cmdExtract(); break;
  case 'normalize': case 'validate': runAll({ withExport: false }); break;
  case 'export': case 'all': runAll({ withExport: true }); break;
  default: console.error(`unknown command ${cmd}`); process.exit(2);
}
