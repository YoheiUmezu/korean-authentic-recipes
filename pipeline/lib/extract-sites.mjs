// Per-site recipe extraction for collected raw HTML (used by `node pipeline/cli.mjs extract`).
// Order: schema.org JSON-LD Recipe → site selectors → heading-based sections (재료 / 만드는 법) → generic.
// Sites (see collector/seeds.txt): 만개의레시피 10000recipe.com, 한국민족문화대백과 encykorea.aks.ac.kr, 농식품올바로 koreanfood.rda.go.kr.
// The selectors follow each site's documented page layout and were NOT checked against live pages (the seed pass saved no page text);
// every extractor therefore falls back to JSON-LD and heading-based sections, and the first live run starts with COLLECT_LIMIT=3.
// The result is a *digest for curators* (title, ingredient lines, step lines, intro, images). It never invents content and is not
// a data/collected record: translation, region, category and ingredient normalization are curation steps.
// Everything in raw/ is untrusted third-party text: it is only ever read as data here.
import * as cheerio from 'cheerio';
import { sourceKindOfHost } from '../../web/src/source-kind.js';

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const clean = (s) => String(s ?? '').replace(/[\s ]+/g, ' ').trim();

function findRecipeNode(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) { for (const n of node) { const f = findRecipeNode(n); if (f) return f; } return null; }
  if (asArray(node['@type']).includes('Recipe')) return node;
  if (node['@graph']) return findRecipeNode(node['@graph']);
  return null;
}

function flattenInstructions(ins) {
  const out = [];
  for (const i of asArray(ins)) {
    if (typeof i === 'string') out.push(...i.split(/\n+/).map(clean));
    else if (i?.itemListElement) out.push(...flattenInstructions(i.itemListElement));
    else if (i?.text) out.push(clean(i.text));
    else if (i?.name) out.push(clean(i.name));
  }
  return out.filter(Boolean);
}

const imgUrl = (i) => (typeof i === 'string' ? i : i?.url);

function fromJsonLd($) {
  let node = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (node) return;
    try { node = findRecipeNode(JSON.parse($(el).contents().text())); } catch { /* ignore broken blocks */ }
  });
  if (!node) return null;
  const ingredients = asArray(node.recipeIngredient).map(clean).filter(Boolean);
  const steps = flattenInstructions(node.recipeInstructions);
  if (!ingredients.length || !steps.length) return null;
  return { title: clean(node.name), description: clean(node.description), ingredients, steps, notes: [], images: asArray(node.image).map(imgUrl).filter(Boolean) };
}

const og = ($) => [$('meta[property="og:image"]').attr('content')].filter(Boolean);
const metaDesc = ($) => clean($('meta[name="description"]').attr('content')) || clean($('meta[property="og:description"]').attr('content'));
const texts = ($, sel) => $(sel).map((_, e) => clean($(e).text())).get().filter(Boolean);
const firstText = ($, sel) => clean($(sel).first().text());

/** Korean section headings. 주재료/부재료/양념(장)/육수 are ingredient sub-groups, so they keep the ingredient mode. */
const ING_H = /^(?:주재료|부재료|재료|식재료|재료\s*및\s*분량|재료\s*준비|준비\s*재료|필수\s*재료|양념|양념장|양념\s*재료|육수|국물|ingredients?)\s*[:：]?$/i;
const STEP_H = /^(?:만드는\s*법|만드는\s*방법|만드는\s*순서|조리\s*방법|조리법|조리\s*순서|요리\s*방법|요리\s*순서|요리\s*과정|레시피|directions?|method|instructions?)\s*[:：]?$/i;
const NOTE_H = /^(?:요리\s*팁|팁|tip|참고|유의\s*사항|조리\s*시\s*주의|알아두면\s*좋은\s*점)\s*[:：]?$/i;
const END_LINE = /^(?:관련\s*항목|참고문헌|집필자|공유|목록|이전|다음|댓글|Related)/;

/** Line-oriented section split for prose pages ("재료:" / "만드는 법:" lines). */
export function textSections(lines) {
  const out = { ingredients: [], steps: [], notes: [] };
  let mode = null;
  for (const raw of lines) {
    const t = clean(raw);
    if (!t) continue;
    if (ING_H.test(t)) { mode = 'ingredients'; continue; }
    if (STEP_H.test(t)) { mode = 'steps'; continue; }
    if (NOTE_H.test(t)) { mode = 'notes'; continue; }
    if (END_LINE.test(t)) { mode = null; continue; }
    if (mode) out[mode].push(t);
  }
  return out;
}

/** Heading-based extraction over h1–h4 / strong-like headings followed by p, li, tr. */
function sections($, root, selector = 'h1, h2, h3, h4, h5, p, li, dd, dt, tr') {
  const out = { ingredients: [], steps: [], notes: [], other: [] };
  let mode = 'other';
  root.find(selector).each((_, e) => {
    const el = $(e);
    if (el.parents('li, tr, dd, p').length && !el.is('li')) return;
    const t = clean(el.text());
    if (!t) return;
    if (el.is('h1, h2, h3, h4, h5')) {
      const h = t.replace(/\[[^\]]*\]/g, '').trim();
      mode = ING_H.test(h) ? 'ingredients' : STEP_H.test(h) ? 'steps' : NOTE_H.test(h) ? 'notes' : 'other';
      return;
    }
    if (el.is('tr')) {
      if (mode === 'ingredients') out.ingredients.push(clean(el.find('td, th').map((__, c) => clean($(c).text())).get().join(' ')));
      return;
    }
    if (el.is('li') && el.find('ul, ol').length) return;
    out[mode].push(t);
  });
  return out;
}

/** 만개의레시피 10000recipe.com: `.view2_summary h3` title, `#divConfirmedMaterialArea` / `.ready_ingre3` ingredient rows (name + `.ingre_unit`), `.view_step_cont` steps, `.view_step` tip. */
function tenThousand($) {
  const ingredients = [];
  $('#divConfirmedMaterialArea li, .ready_ingre3 li').each((_, e) => {
    const el = $(e);
    const n = clean(el.find('.ingre_list_name, .ingre_name, a').first().text());
    const u = clean(el.find('.ingre_unit, .ingre_list_ea').first().text());
    if (n) ingredients.push(u ? `${n} ${u}` : n);
    else { const t = clean(el.text()); if (t) ingredients.push(t); }
  });
  const steps = texts($, '.view_step_cont, .view_step .media-body');
  const tip = firstText($, '.view_step_tip, .recipe_tip, .view_tip');
  return { title: firstText($, '.view2_summary h3, h3.tit') || firstText($, 'h1'), description: firstText($, '.view2_summary_in, .view2_summary_info') || metaDesc($), ingredients, steps, notes: tip ? [tip] : [], images: og($) };
}

/** 한국민족문화대백과 encykorea.aks.ac.kr: prose article; sections headed 재료 / 만드는 법 (or 조리법) inside the article body. */
function encykorea($) {
  const root = $('.article-body, .article_view, #content, article, main, body').first();
  root.find('script, style, nav, header, footer, .reference, sup').remove();
  let s = sections($, root);
  if (!s.ingredients.length || !s.steps.length) {
    const t = textSections(root.text().split(/\n+/));
    s = { ...s, ingredients: s.ingredients.length ? s.ingredients : t.ingredients, steps: s.steps.length ? s.steps : t.steps };
  }
  return { title: firstText($, 'h1, .article-title'), description: firstText($, '.article-summary, .summary, .lead') || metaDesc($) || s.other.slice(0, 2).join(' '), ingredients: s.ingredients, steps: s.steps, notes: s.notes, images: og($), other: s.other };
}

/** 농식품올바로 koreanfood.rda.go.kr: 향토음식 / 김치 detail pages — headed blocks (재료 table or list; 만드는 법 numbered list). */
function rda($) {
  const root = $('#contents, .contents, .cont_area, main, article, body').first();
  root.find('script, style').remove();
  let s = sections($, root);
  if (!s.ingredients.length || !s.steps.length) {
    const t = textSections(root.text().split(/\n+/));
    s = { ...s, ingredients: s.ingredients.length ? s.ingredients : t.ingredients, steps: s.steps.length ? s.steps : t.steps };
  }
  return { title: firstText($, 'h1, .tit_area h2, h2.tit, h3.tit'), description: metaDesc($) || s.other.slice(0, 2).join(' '), ingredients: s.ingredients, steps: s.steps, notes: s.notes, images: og($), other: s.other };
}

const SITE_EXTRACTORS = [
  [/(^|\.)10000recipe\.com$/, '10000recipe', tenThousand],
  [/(^|\.)encykorea\.aks\.ac\.kr$/, 'encykorea', encykorea],
  [/(^|\.)koreanfood\.rda\.go\.kr$/, 'rda', rda],
];

export function extractPage(html, { url = '' } = {}) {
  const $ = cheerio.load(html);
  const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
  const ld = fromJsonLd($);
  let r = ld ? { ...ld, method: 'jsonld' } : null;
  if (!r) {
    const site = SITE_EXTRACTORS.find(([re]) => re.test(host));
    if (site) {
      r = { ...site[2]($), method: site[1] };
      if (!(r.ingredients ?? []).length || !(r.steps ?? []).length) { // layout changed or prose page: fill the gaps from heading-based sections
        const root = $('main, article, #content, .content, body').first();
        root.find('script, style').remove();
        const s = sections($, root);
        r = { ...r, ingredients: r.ingredients?.length ? r.ingredients : s.ingredients, steps: r.steps?.length ? r.steps : s.steps, method: `${site[1]}+sections` };
      }
    } else {
      const root = $('main, article, #content, body').first();
      root.find('script, style').remove();
      const s = sections($, root);
      r = { title: clean($('h1').first().text()), description: metaDesc($), ingredients: s.ingredients, steps: s.steps, notes: s.notes, images: og($), method: s.ingredients.length || s.steps.length ? 'sections' : 'generic' };
    }
  }
  r.ingredients = (r.ingredients ?? []).map(clean).filter(Boolean);
  r.steps = (r.steps ?? []).map(clean).filter(Boolean);
  r.source_kind = sourceKindOfHost(host); // hint for the curator (null = host not in the table → set "source_kind" by hand)
  return r;
}

/** A curator draft for one page. title_kana / title_ja / steps[].ja / region / category are left empty on purpose: validation stops an unreviewed draft. */
export function draftFromPage(page, meta = {}) {
  return {
    slug: '', title_ko: page.title, title_ja: '', title_kana: '',
    region: '', province: '', region_basis: '', category: '',
    source_kind: page.source_kind, data_status: 'collected', source_url: meta.url ?? '', source_name: meta.source_name ?? '', source_tier: meta.source_tier ?? 'blog',
    text_ko: page.description ?? '', text_ja: '',
    ingredients: page.ingredients.map((l) => ({ name: l, required: true, amount_label: '' })),
    steps_ko: page.steps, steps: [], notes_alt: [], needs_review: true, extraction: page.method, image_urls: page.images ?? [],
  };
}
