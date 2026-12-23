// Pure search / match / sort logic (no DOM) — unit-tested in tests/web-search.test.mjs.
import { fold } from './fold.js';
import { SOURCE_KIND_ORDER } from './source-kind.js';

export { fold };

/** Build the autocomplete index from ingredients.json (label_ja, label_ko, romaja, canonical, every alias). */
export function buildIndex(ingredients) {
  return Object.entries(ingredients).map(([canonical, i]) => ({
    canonical,
    fields: [
      { text: fold(i.label_ja), raw: i.label_ja, kind: 'ja' },
      { text: fold(i.label_ko), raw: i.label_ko, kind: 'ko' },
      { text: fold(i.romaja), raw: i.romaja, kind: 'romaja' },
      { text: fold(canonical), raw: canonical, kind: 'canonical' },
      ...i.aliases.map((a) => ({ text: fold(a), raw: a, kind: 'alias' })),
    ],
  }));
}

/** Ranked suggestions: exact (0) < prefix (1) < substring (2). Returns [{canonical, hit, rank}]. */
export function suggest(index, query, exclude = new Set(), limit = 8) {
  const q = fold(query);
  if (!q) return [];
  const nonAscii = /[^\x00-\x7f]/.test(q);
  const out = [];
  for (const entry of index) {
    if (exclude.has(entry.canonical)) continue;
    let best = null;
    for (const f of entry.fields) {
      let rank = null;
      if (f.text === q) rank = 0;
      else if (f.text.startsWith(q)) rank = 1;
      else if (nonAscii ? [...q].length >= 2 && f.text.includes(q) : q.length >= 3 && f.text.includes(q)) rank = 2; // Latin needs 3 chars; one Hangul/kana char is too loose as a substring
      if (rank !== null && (!best || rank < best.rank)) best = { rank, hit: f };
    }
    if (best) out.push({ canonical: entry.canonical, rank: best.rank, hit: best.hit });
  }
  out.sort((a, b) => a.rank - b.rank || (a.canonical < b.canonical ? -1 : 1));
  return out.slice(0, limit);
}

/**
 * Dish-name search: katakana reading (title_kana), the whole Japanese title and the Korean title (title_ko).
 * Input is folded like the ingredient search (hiragana → katakana, spaces / ・ ignored), so "きむち", "キムチ" and "김치"
 * all find キムチチゲ. Several words (space separated) must all match.
 */
export function nameMatches(recipe, query) {
  const hay = fold([recipe.title_kana ?? '', recipe.title_ja, recipe.title_ko].join(' '));
  const words = String(query ?? '').normalize('NFKC').split(/[\s　]+/).map(fold).filter(Boolean);
  return words.length > 0 && words.every((w) => hay.includes(w));
}

/**
 * Match every recipe against the selected ingredient set.
 * rate = matchedRequired / totalRequired ; missing = required ingredients not selected.
 * Filters: region (key incl. national / north-origin), province (key), category (course), sourceKind. All combine (AND).
 */
export function matchRecipes(recipes, selected, { region = '', province = '', category = '', sourceKind = '', name = '' } = {}) {
  const out = [];
  for (const recipe of recipes) {
    if (name && !nameMatches(recipe, name)) continue;
    if (region && recipe.region !== region) continue;
    if (province && recipe.province !== province) continue;
    if (sourceKind && recipe.source_kind !== sourceKind) continue;
    if (category && recipe.category !== category) continue;
    const required = recipe.ingredients.filter((i) => i.required);
    const optional = recipe.ingredients.filter((i) => !i.required);
    const missing = required.filter((i) => !selected.has(i.canonical)).map((i) => i.canonical);
    const matchedRequired = required.length - missing.length;
    const matchedOptional = optional.filter((i) => selected.has(i.canonical)).length;
    const touches = recipe.ingredients.some((i) => selected.has(i.canonical));
    out.push({
      recipe, matchedRequired, totalRequired: required.length, missing, matchedOptional, totalOptional: optional.length,
      rate: required.length ? matchedRequired / required.length : 0, touches,
    });
  }
  // With a selection, hide dishes sharing no ingredient at all.
  return selected.size ? out.filter((m) => m.touches) : out;
}

export const SORTS = {
  match: '一致率が高い順',
  missing: '不足が少ない順',
  authenticity: '伝統度が高い順',
  name: '料理名（日本語）順',
};

export function sortResults(list, sort) {
  const byName = (a, b) => a.recipe.title_ja.localeCompare(b.recipe.title_ja, 'ja') || (a.recipe.slug < b.recipe.slug ? -1 : 1);
  const cmp = {
    match: (a, b) => b.rate - a.rate || a.missing.length - b.missing.length || b.recipe.authenticity_score - a.recipe.authenticity_score || byName(a, b),
    missing: (a, b) => a.missing.length - b.missing.length || b.rate - a.rate || b.recipe.authenticity_score - a.recipe.authenticity_score || byName(a, b),
    authenticity: (a, b) => b.recipe.authenticity_score - a.recipe.authenticity_score || b.rate - a.rate || a.missing.length - b.missing.length || byName(a, b),
    name: byName,
  }[sort] ?? byName;
  return [...list].sort(cmp);
}

/** Source kinds present in the data (display order) with recipe counts, optionally restricted to a region: [[key, n], …]. */
export function sourceKindCounts(recipes, region = '') {
  const n = {};
  for (const r of recipes) if (!region || r.region === region) n[r.source_kind] = (n[r.source_kind] ?? 0) + 1;
  return SOURCE_KIND_ORDER.filter((k) => recipes.some((r) => r.source_kind === k)).map((k) => [k, n[k] ?? 0]);
}

/** Provinces (道・市) selectable for a region ('' = every province that occurs in the data), as [key, entry] pairs in table order. */
export function provincesFor(regions, recipes, region = '') {
  const used = new Set(recipes.filter((r) => !region || r.region === region).map((r) => r.province).filter(Boolean));
  return Object.entries(regions.provinces).filter(([k]) => used.has(k));
}

/** Image URL resolution: R2_BASE_URL + "/" + image_key, plus the ordered fallback chain (all under korean/). */
export function imageChain(base, key, category) {
  const b = String(base ?? '').replace(/\/+$/, '');
  return [`${b}/${key}`, `${b}/korean/fallbacks/${category}.webp`, `${b}/korean/fallbacks/recipe.webp`];
}
