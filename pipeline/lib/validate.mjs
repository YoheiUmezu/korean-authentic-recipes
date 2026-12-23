// Strict validation. Pure functions → arrays of { code, where, message }.
import { leaksAlternative } from './steps.mjs';
import { SOURCE_KINDS, sourceKindOfHost, hostOf } from '../../web/src/source-kind.js';
import { hasHangul } from '../../web/src/fold.js';

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// R2 is shared with the Italian and Chinese projects (bucket italian-recipe): EVERY Korean key must live under korean/.
export const R2_PREFIX = 'korean/';
export const RECIPE_IMAGE_RE = /^korean\/recipes\/[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/;
export const INGREDIENT_IMAGE_RE = /^korean\/ingredients\/[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/;
export const FALLBACK_IMAGE_RE = /^korean\/fallbacks\/[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/;
export const REGION_KEYS = ['seoul-gyeonggi', 'gangwon', 'chungcheong', 'jeolla', 'gyeongsang', 'jeju', 'national', 'north-origin'];
/** 料理名の読み: カタカナのみ（長音ー・中黒・は可）。ハングル・ローマ字・ひらがな・漢字は不可。 */
export const KANA_RE = /^[ァ-ヶー・]+$/;
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

export function validateRegions(regions) {
  const errs = [];
  for (const k of REGION_KEYS) {
    const e = regions.regions?.[k];
    if (!e) { errs.push({ code: 'BAD_REGION_TABLE', where: 'regions.json', message: `region ${k} missing` }); continue; }
    for (const f of ['label_ja', 'label_ko', 'hint']) if (!nonEmpty(e[f])) errs.push({ code: 'BAD_REGION_TABLE', where: `region:${k}`, message: `missing ${f}` });
    if (!['region', 'special'].includes(e.kind)) errs.push({ code: 'BAD_REGION_TABLE', where: `region:${k}`, message: `kind must be region/special (got ${e.kind})` });
  }
  for (const k of Object.keys(regions.regions ?? {})) if (!REGION_KEYS.includes(k)) errs.push({ code: 'BAD_REGION_TABLE', where: `region:${k}`, message: 'unknown region key' });
  for (const [p, e] of Object.entries(regions.provinces ?? {})) {
    if (!REGION_KEYS.includes(e.region) || e.region === 'national') errs.push({ code: 'BAD_REGION_TABLE', where: `province:${p}`, message: `region ${e.region} (a province cannot belong to national)` });
    for (const f of ['label_ja', 'label_ko']) if (!nonEmpty(e[f])) errs.push({ code: 'BAD_REGION_TABLE', where: `province:${p}`, message: `missing ${f}` });
    if (!SLUG_RE.test(p)) errs.push({ code: 'BAD_REGION_TABLE', where: `province:${p}`, message: 'province key must be kebab-case ascii' });
  }
  return errs;
}

export function validateDictionary(dictionary, categories, collisions = []) {
  const errs = [];
  for (const c of collisions) errs.push({ code: 'ALIAS_COLLISION', where: c.key, message: `alias "${c.key}" claimed by ${c.a} and ${c.b}` });
  for (const [canonical, e] of Object.entries(dictionary)) {
    const w = `ingredient:${canonical}`;
    if (!SLUG_RE.test(canonical)) errs.push({ code: 'BAD_CANONICAL', where: canonical, message: 'canonical must be kebab-case ascii' });
    for (const f of ['label_ja', 'label_ko', 'romaja', 'category']) if (!nonEmpty(e[f])) errs.push({ code: 'MISSING_FIELD', where: w, message: `missing ${f}` });
    if (!Array.isArray(e.aliases)) errs.push({ code: 'MISSING_FIELD', where: w, message: 'aliases must be an array' });
    if (categories && e.category && !categories.ingredient_categories[e.category]) errs.push({ code: 'BAD_CATEGORY', where: w, message: `unknown ingredient category ${e.category}` });
    const key = e.image_key ?? `korean/ingredients/${canonical}.webp`;
    if (!INGREDIENT_IMAGE_RE.test(key)) errs.push({ code: 'BAD_IMAGE_KEY', where: w, message: `image_key must be korean/ingredients/<canonical>.webp (got ${key})` });
    if (nonEmpty(e.label_ko) && !hasHangul(e.label_ko)) errs.push({ code: 'LANG_MISMATCH', where: w, message: `label_ko must contain Hangul (got ${e.label_ko})` });
  }
  return errs;
}

/** Validate normalized recipes against the registered dictionary and region table. `metas` (from normalizeAll) carries curator-declared values. */
export function validateRecipes(recipes, dictionary, categories, regions, metas = {}) {
  const errs = [];
  const seen = new Map();
  for (const r of recipes) {
    const w = `recipe:${r.slug ?? '(no slug)'}`;
    const meta = metas[r.slug]?.[0] ?? {};
    if (!nonEmpty(r.slug) || !SLUG_RE.test(r.slug)) errs.push({ code: 'BAD_SLUG', where: w, message: 'slug missing or not kebab-case' });
    seen.set(r.slug, (seen.get(r.slug) ?? 0) + 1);
    for (const f of ['title_ja', 'title_ko', 'category', 'image_key']) {
      if (!nonEmpty(r[f])) errs.push({ code: 'MISSING_FIELD', where: w, message: `missing required field ${f}` });
    }
    if (nonEmpty(r.title_ko) && !hasHangul(r.title_ko)) errs.push({ code: 'BAD_TITLE_KO', where: w, message: `title_ko must be the Korean original written in Hangul (got ${r.title_ko})` });
    // --- 料理名: title_kana = カタカナの読み、title_ja = 「title_kana（日本語の説明）」 ---
    if (!nonEmpty(r.title_kana)) errs.push({ code: 'MISSING_TITLE_KANA', where: w, message: 'title_kana (カタカナ読み) is required' });
    else {
      if (!KANA_RE.test(r.title_kana)) errs.push({ code: 'BAD_TITLE_KANA', where: w, message: `title_kana must be katakana only (ー・ allowed): ${r.title_kana}` });
      if (nonEmpty(r.title_ja) && !(r.title_ja.startsWith(`${r.title_kana}（`) && /^（[^（）]+）$/.test(r.title_ja.slice(r.title_kana.length)))) errs.push({ code: 'BAD_TITLE_JA_FORMAT', where: w, message: `title_ja must be "title_kana（日本語の説明）": ${r.title_ja}` });
    }
    // --- region: a province decides the region; without a province only `national` is valid, and every record states its basis ---
    if (!REGION_KEYS.includes(r.region)) errs.push({ code: 'BAD_REGION', where: w, message: `region must be one of ${REGION_KEYS.join('/')} (got ${r.region})` });
    if (nonEmpty(r.province)) {
      const p = regions.provinces[r.province];
      if (!p) errs.push({ code: 'BAD_PROVINCE', where: w, message: `unknown province ${r.province}` });
      else if (meta.declared_region && meta.declared_region !== p.region) errs.push({ code: 'REGION_MISMATCH', where: w, message: `declared region ${meta.declared_region} ≠ table value ${p.region} for province ${r.province}` });
    } else if (r.region !== 'national') errs.push({ code: 'MISSING_PROVINCE', where: w, message: `province is required unless region is national (region ${r.region}) — a region is never assigned without a concrete place` });
    if (r.region === 'national' && nonEmpty(r.province)) errs.push({ code: 'REGION_MISMATCH', where: w, message: 'national dishes must not carry a province' });
    if (!nonEmpty(r.region_basis)) errs.push({ code: 'MISSING_REGION_BASIS', where: w, message: 'region_basis (地域を決めた根拠、または全国扱いの理由) is required' });
    // --- source kind (出典種別) ---
    if (r.source_kind == null || r.source_kind === '') errs.push({ code: 'SOURCE_KIND_MISSING', where: w, message: 'source_kind could not be determined: the source host is not in the table — set "source_kind" explicitly on the record' });
    else if (!SOURCE_KINDS[r.source_kind]) errs.push({ code: 'BAD_SOURCE_KIND', where: w, message: `source_kind must be ${Object.keys(SOURCE_KINDS).join('/')} (got ${r.source_kind})` });
    else if (r.data_status === 'sample' && r.source_kind !== 'sample') errs.push({ code: 'BAD_SOURCE_KIND', where: w, message: 'sample records must have source_kind sample' });
    else if (r.data_status === 'collected') {
      if (r.source_kind === 'sample') errs.push({ code: 'BAD_SOURCE_KIND', where: w, message: 'collected records cannot be source_kind sample' });
      const hostKind = sourceKindOfHost(hostOf(r.source_url));
      if (hostKind && hostKind !== r.source_kind && !nonEmpty(meta.kind_override_reason)) errs.push({ code: 'SOURCE_KIND_HOST_MISMATCH', where: w, message: `source host ${hostOf(r.source_url)} is ${hostKind}, record says ${r.source_kind} (an override needs "source_kind_override_reason")` });
    }
    // --- provenance ---
    if (!['sample', 'collected'].includes(r.data_status)) errs.push({ code: 'BAD_DATA_STATUS', where: w, message: `data_status must be sample or collected (got ${r.data_status})` });
    if (r.data_status === 'collected' && !nonEmpty(r.source_url)) errs.push({ code: 'MISSING_SOURCE_URL', where: w, message: 'source_url is required for collected data (null is allowed only for data_status "sample")' });
    if (nonEmpty(r.source_url) && !/^https:\/\/[^\s]+$/.test(r.source_url)) errs.push({ code: 'BAD_SOURCE_URL', where: w, message: `source_url must be https URL: ${r.source_url}` });
    if (r.source_url != null && !nonEmpty(r.source_url)) errs.push({ code: 'BAD_SOURCE_URL', where: w, message: 'source_url must be null or an https URL' });
    if (nonEmpty(r.category) && categories && !categories.recipe_categories[r.category]) errs.push({ code: 'BAD_CATEGORY', where: w, message: `unknown recipe category ${r.category}` });
    if (!Number.isInteger(r.authenticity_score) || r.authenticity_score < 1 || r.authenticity_score > 5) errs.push({ code: 'BAD_SCORE', where: w, message: `authenticity_score must be integer 1-5 (got ${JSON.stringify(r.authenticity_score)})` });
    if (nonEmpty(r.image_key)) {
      if (!RECIPE_IMAGE_RE.test(r.image_key)) errs.push({ code: 'BAD_IMAGE_KEY', where: w, message: `image_key must be korean/recipes/<slug>.webp (got ${r.image_key})` });
      else if (nonEmpty(r.slug) && r.image_key !== `korean/recipes/${r.slug}.webp`) errs.push({ code: 'BAD_IMAGE_KEY', where: w, message: `image_key must equal korean/recipes/${r.slug}.webp (got ${r.image_key})` });
    }
    if (!Array.isArray(r.ingredients) || r.ingredients.length === 0) errs.push({ code: 'MISSING_FIELD', where: w, message: 'ingredients must be a non-empty array' });
    else {
      const seenIng = new Set();
      let required = 0;
      for (const [i, ing] of r.ingredients.entries()) {
        if (!ing.canonical) errs.push({ code: 'UNREGISTERED_CANONICAL', where: w, message: `ingredient #${i + 1} "${ing.unresolved_name ?? ''}" could not be normalized` });
        else if (!dictionary[ing.canonical]) errs.push({ code: 'UNREGISTERED_CANONICAL', where: w, message: `canonical "${ing.canonical}" is not registered in ingredients` });
        if (ing.canonical && seenIng.has(ing.canonical)) errs.push({ code: 'DUPLICATE_INGREDIENT', where: w, message: `canonical "${ing.canonical}" listed twice` });
        seenIng.add(ing.canonical);
        if (typeof ing.required !== 'boolean') errs.push({ code: 'MISSING_FIELD', where: w, message: `ingredient #${i + 1} required must be boolean` });
        else if (ing.required) required++;
        if (!nonEmpty(ing.amount_label)) errs.push({ code: 'MISSING_FIELD', where: w, message: `ingredient #${i + 1} (${ing.canonical}) missing amount_label` });
      }
      if (required === 0) errs.push({ code: 'NO_REQUIRED_INGREDIENT', where: w, message: 'at least one required ingredient is needed' });
    }
    if (!Array.isArray(r.steps) || r.steps.length === 0) errs.push({ code: 'MISSING_FIELD', where: w, message: 'steps must be a non-empty array of {ja, ko}' });
    else for (const [i, s] of r.steps.entries()) {
      if (!nonEmpty(s?.ja) || !nonEmpty(s?.ko)) errs.push({ code: 'MISSING_STEP_LANG', where: w, message: `step ${i + 1} needs both ja (Japanese) and ko (original Korean)` });
      else if (!hasHangul(s.ko)) errs.push({ code: 'MISSING_STEP_LANG', where: w, message: `step ${i + 1}: ko must be the Korean original (Hangul)` });
      else if (leaksAlternative(s)) errs.push({ code: 'NOTES_IN_STEPS', where: w, message: `step ${i + 1} contains alternative/substitute commentary — move it to notes_alt` });
    }
    if (!Array.isArray(r.notes_alt) || r.notes_alt.some((s) => !nonEmpty(s))) errs.push({ code: 'MISSING_FIELD', where: w, message: 'notes_alt must be an array of non-empty strings (may be empty)' });
  }
  for (const [slug, n] of seen) if (n > 1) errs.push({ code: 'DUPLICATE_SLUG', where: `recipe:${slug}`, message: `slug appears ${n} times (one slug per dish; a second post of the same dish is a spare source, not a second record)` });
  return errs;
}

/** Post-load checks run as SQL against the SQLite database (second line of defence). */
export function validateDb(db) {
  const errs = [];
  const q = (sql) => db.prepare(sql).all();
  for (const r of q(`SELECT slug, COUNT(*) n FROM recipes GROUP BY slug HAVING n > 1`)) errs.push({ code: 'DUPLICATE_SLUG', where: `recipe:${r.slug}`, message: 'duplicate slug in db' });
  for (const r of q(`SELECT ri.recipe_slug s, ri.canonical c FROM recipe_ingredients ri LEFT JOIN ingredients i ON i.canonical = ri.canonical WHERE i.canonical IS NULL`)) errs.push({ code: 'UNREGISTERED_CANONICAL', where: `recipe:${r.s}`, message: `canonical "${r.c}" not in ingredients table` });
  for (const r of q(`SELECT ri.recipe_slug s FROM recipe_ingredients ri LEFT JOIN recipes r ON r.slug = ri.recipe_slug WHERE r.slug IS NULL`)) errs.push({ code: 'ORPHAN_ROW', where: `recipe:${r.s}`, message: 'recipe_ingredients row without recipe' });
  for (const r of q(`SELECT slug FROM recipes WHERE slug='' OR title_ja='' OR title_kana='' OR title_ko='' OR region='' OR region_basis='' OR image_key='' OR steps_json='[]'`)) errs.push({ code: 'MISSING_FIELD', where: `recipe:${r.slug}`, message: 'empty required column' });
  for (const r of q(`SELECT slug FROM recipes WHERE region <> 'national' AND (province IS NULL OR province = '')`)) errs.push({ code: 'MISSING_PROVINCE', where: `recipe:${r.slug}`, message: 'non-national recipe without province' });
  for (const r of q(`SELECT slug FROM recipes WHERE region = 'national' AND province IS NOT NULL`)) errs.push({ code: 'REGION_MISMATCH', where: `recipe:${r.slug}`, message: 'national recipe with province' });
  for (const r of q(`SELECT slug FROM recipes WHERE data_status='collected' AND (source_url IS NULL OR source_url='')`)) errs.push({ code: 'MISSING_SOURCE_URL', where: `recipe:${r.slug}`, message: 'collected recipe without source_url' });
  for (const r of q(`SELECT slug FROM recipes WHERE image_key NOT LIKE 'korean/recipes/%'`)) errs.push({ code: 'BAD_IMAGE_KEY', where: `recipe:${r.slug}`, message: 'image_key outside korean/' });
  for (const r of q(`SELECT canonical FROM ingredients WHERE image_key NOT LIKE 'korean/ingredients/%'`)) errs.push({ code: 'BAD_IMAGE_KEY', where: `ingredient:${r.canonical}`, message: 'image_key outside korean/' });
  for (const r of q(`SELECT slug, authenticity_score s FROM recipes WHERE typeof(authenticity_score) != 'integer' OR authenticity_score NOT BETWEEN 1 AND 5`)) errs.push({ code: 'BAD_SCORE', where: `recipe:${r.slug}`, message: `score ${r.s}` });
  for (const r of q(`SELECT slug FROM recipes r WHERE NOT EXISTS (SELECT 1 FROM recipe_ingredients ri WHERE ri.recipe_slug = r.slug AND ri.required = 1)`)) errs.push({ code: 'NO_REQUIRED_INGREDIENT', where: `recipe:${r.slug}`, message: 'no required ingredient rows' });
  return errs;
}

export function printErrors(errs, log = console.error) {
  const by = {};
  for (const e of errs) (by[e.code] ??= []).push(e);
  for (const [code, list] of Object.entries(by).sort()) {
    log(`  ✖ ${code}: ${list.length}`);
    for (const e of list.slice(0, 20)) log(`      - ${e.where}: ${e.message}`);
    if (list.length > 20) log(`      … ${list.length - 20} more`);
  }
}
