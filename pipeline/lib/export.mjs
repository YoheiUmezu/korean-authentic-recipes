// Deterministic export: sorted keys, sorted rows, 2-space indent, LF, trailing newline.
import fs from 'node:fs';
import path from 'node:path';

export function stableStringify(value) {
  const sort = (v) => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])]));
    return v;
  };
  return JSON.stringify(sort(value), null, 2) + '\n';
}

/** Write only when bytes differ (keeps mtimes stable on re-runs). Returns true if written. */
export function writeIfChanged(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) return false;
  fs.writeFileSync(file, content);
  return true;
}

/**
 * Recipes without a collected photo point image_key at their category fallback (korean/fallbacks/<category>.webp), so the app
 * never requests a recipes/<slug>.webp that cannot exist. Recipes with a photo keep their key (R2 keys are untouched).
 * The web onerror chain (category fallback → recipe fallback) stays as a safety net.
 */
export function applyImageFallbacks(recipes, hasPhoto) {
  return recipes.map((r) => (hasPhoto(r.slug) ? r : { ...r, image_key: `korean/fallbacks/${r.category}.webp` }));
}

export function exportDataset({ recipes, ingredients }, categories, regions, outDir) {
  const sortedRecipes = [...recipes].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const files = {
    'recipes.json': stableStringify(sortedRecipes),
    'ingredients.json': stableStringify(ingredients),
    'categories.json': stableStringify(categories),
    'regions.json': stableStringify(regions),
  };
  const written = {};
  for (const [name, content] of Object.entries(files)) written[name] = writeIfChanged(path.join(outDir, name), content);
  return { files, written };
}
