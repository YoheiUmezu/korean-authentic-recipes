#!/usr/bin/env node
// Generates all WebP media into web/public/media. EVERY output path lives under korean/ (recipes/, ingredients/, fallbacks/),
// so the keys can be uploaded to the shared R2 bucket without touching the Italian / Chinese projects' objects.
// - Recipes: ONLY real photos (originals at <originals>/recipes/<slug>.(jpg|png|webp), converted to 720×540 WebP).
//   A recipe without a usable photo gets NO recipes/<slug>.webp: the app falls back to korean/fallbacks/<category>.webp.
//   (--placeholders writes a non-photographic placeholder for such recipes; only the sample/test build uses it.)
// - Ingredients: one 192×192 thumbnail each (real original at <originals>/ingredients/<canonical>.* else a drawn placeholder).
// - Fallbacks: one per ingredient category, per recipe category, and korean/fallbacks/recipe.webp.
// - Prune: *.webp under <out>/korean/{recipes,ingredients,fallbacks} that the served data does not reference are deleted, so the
//   directory (and `media/upload-r2.mjs --dry-run`) lists exactly the keys the served data needs.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { svgToWebp, photoToWebp, SIZES } from './convert.mjs';
import { ingredientSvg, recipeSvg, fallbackSvg } from './art.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.avif'];

function pruneMedia(out, keep) {
  const removed = [];
  for (const sub of ['recipes', 'ingredients', 'fallbacks']) {
    const dir = path.join(out, 'korean', sub);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const key = `korean/${sub}/${f}`;
      if (f.endsWith('.webp') && !keep.has(key)) { fs.unlinkSync(path.join(dir, f)); removed.push(key); }
    }
  }
  return removed;
}

export async function generateMedia({
  data = path.join(ROOT, 'web/public/data'),
  out = path.join(ROOT, 'web/public/media'),
  originals = path.join(ROOT, 'media/originals'),
  placeholders = false,
} = {}) {
  const findOriginal = (kind, name) => REAL_EXT.map((e) => path.join(originals, kind, name + e)).find((p) => fs.existsSync(p));
  const recipes = JSON.parse(fs.readFileSync(path.join(data, 'recipes.json'), 'utf8'));
  const ingredients = JSON.parse(fs.readFileSync(path.join(data, 'ingredients.json'), 'utf8'));
  const categories = JSON.parse(fs.readFileSync(path.join(data, 'categories.json'), 'utf8'));
  const regions = JSON.parse(fs.readFileSync(path.join(data, 'regions.json'), 'utf8'));
  const stats = { recipes: 0, ingredients: 0, fallbacks: 0, photos: 0, recipesWithoutPhoto: 0, written: 0, pruned: [], needsReexport: [] };
  const keep = new Set();
  const note = (w) => { if (w) stats.written++; };

  for (const r of recipes) {
    // A recipe's photo always lives at recipes/<slug>.webp, even when the exported image_key already points at a category fallback.
    const photoKey = `korean/recipes/${r.slug}.webp`;
    const file = path.join(out, photoKey);
    const real = findOriginal('recipes', r.slug);
    if (real) { note(await photoToWebp(real, file, SIZES.recipe)); stats.photos++; keep.add(photoKey); if (r.image_key !== photoKey) stats.needsReexport.push(r.slug); }
    else if (placeholders) { note(await svgToWebp(recipeSvg({ ...r, regionLabel: regions.regions[r.region]?.label_ja }, SIZES.recipe.width, SIZES.recipe.height), file)); keep.add(photoKey); }
    else stats.recipesWithoutPhoto++;
    stats.recipes++;
  }
  for (const [canonical, i] of Object.entries(ingredients)) {
    const file = path.join(out, i.image_key);
    const real = findOriginal('ingredients', canonical);
    if (real) { note(await photoToWebp(real, file, SIZES.ingredient)); stats.photos++; }
    else note(await svgToWebp(ingredientSvg({ ...i, canonical }, SIZES.ingredient.width), file));
    keep.add(i.image_key);
    stats.ingredients++;
  }
  const fb = (key) => path.join(out, 'korean', 'fallbacks', `${key}.webp`);
  const fallback = async (key, spec, size) => { note(await svgToWebp(fallbackSvg({ key, ...spec }, size.width, size.height), fb(key))); keep.add(`korean/fallbacks/${key}.webp`); stats.fallbacks++; };
  for (const [key, label] of Object.entries(categories.ingredient_categories)) await fallback(key, { label, kind: 'ingredient' }, SIZES.fallbackCategory);
  for (const [key, label] of Object.entries(categories.recipe_categories)) await fallback(key, { label, kind: 'course' }, SIZES.fallbackCourse);
  await fallback('recipe', { label: '韓国料理', kind: 'recipe' }, SIZES.fallbackCourse);
  stats.pruned = pruneMedia(out, keep);
  return stats;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: o } = parseArgs({ options: {
    data: { type: 'string', default: path.join(ROOT, 'web/public/data') },
    out: { type: 'string', default: path.join(ROOT, 'web/public/media') },
    originals: { type: 'string', default: path.join(ROOT, 'media/originals') },
    placeholders: { type: 'boolean', default: false },
    quiet: { type: 'boolean', default: false },
  } });
  const s = await generateMedia(o);
  if (s.needsReexport.length) console.log(`media: ${s.needsReexport.length} recipe(s) now have a photo but image_key still points at a fallback — re-run pipeline export: ${s.needsReexport.join(', ')}`);
  if (!o.quiet) console.log(`media: recipes=${s.recipes} (photos ${s.photos}; ${s.recipesWithoutPhoto} without photo → category fallback) ingredients=${s.ingredients} fallbacks=${s.fallbacks} (files written this run: ${s.written}; pruned stale: ${s.pruned.length}) → ${path.relative(process.cwd(), o.out)}`);
}
