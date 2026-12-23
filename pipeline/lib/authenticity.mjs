// Authenticity filter + traditional-ness score (1..5) for Korean recipes.
//
// Exclusion rules. Scope:
//   'title' → title_ja / title_ko only                      (weak words that can legitimately appear inside an intro or a step: 간단, 대신, 쉬운 …)
//   'meta'  → titles + intro text (text_ja / text_ko)       (unambiguous shortcut / light / substitute / fusion markers)
//   'steps' → additionally the step lines                   (only unambiguous appliance / diet markers; these also apply to titles and intros)
// notes_alt is intentionally NOT scanned: that is where substitutions legitimately live.
//
// Korean is matched as written (NFKC) with WORD-AWARE patterns, never on space-stripped text and never by substring of a stem:
//   * 대체 is excluded only as a word — "대체로" ("generally") is ordinary Korean;
//   * 대신 only in a TITLE ("소고기 대신 두부 …"); in an intro or a step "대신 국물이 진하다" is a normal sentence;
//   * 간단 / 간편 / 쉬운 only in a TITLE — "간단히 데친다" inside a step or "간단하게 말하면" in an intro are ordinary prose;
//   * 간장 (soy sauce), 대추 (jujube), 대구 (cod / the city), 대게 (snow crab) share syllables with the markers but never match.
// Japanese is matched on folded text (hiragana → katakana).
import { fold } from '../../web/src/fold.js';

const nfkc = (s) => String(s ?? '').normalize('NFKC');

export const EXCLUDE_RULES = [
  // ---- Korean ----
  { id: 'quick-meta', lang: 'ko', scope: 'meta', re: /초간단|초간편|초스피드|초스피디|자취생|자취요리|자취방|자취\s*(?:레시피|음식|밥상)|혼밥\s*(?:요리|레시피)|뚝딱\s*(?:요리|레시피)|원팬|원팟/, why: '時短・手抜き・自炊向け (초간단/자취생/뚝딱 요리)' },
  { id: 'quick-title', lang: 'ko', scope: 'title', re: /간단|간편|손쉬운|쉬운|쉽게|자취|즉석|뚝딱|속성|빠르게/, why: 'タイトルの簡単・簡便・自炊 (간단/간편/쉬운/자취)。導入文・工程中の「간단히」は対象外' },
  { id: 'quick-minutes', lang: 'ko', scope: 'title', re: /\d{1,2}\s*분\s*(?:완성|요리|컷|만에|레시피)/, why: '数分系の時短 (10분 완성)' },
  { id: 'appliance', lang: 'ko', scope: 'steps', re: /전자\s*레인지|전자\s*렌지|렌지에|레인지에\s*(?:돌|넣|데우)|에어\s*프라이어|에어\s*프라이|인스턴트\s*팟|멀티\s*쿠커/, why: '家電調理 (전자레인지/에어프라이어)' },
  { id: 'diet', lang: 'ko', scope: 'steps', re: /다이어트|저칼로리|로우\s*칼로리|칼로리\s*(?:걱정|낮추|줄이)|키토|저탄수|제로\s*(?:칼로리|슈거)/, why: 'ダイエット・低カロリー版' },
  { id: 'retort', lang: 'ko', scope: 'meta', re: /밀\s*키트|즉석\s*(?:식품|요리|조리)|시판\s*(?:양념|소스|육수|제품)[을를]?\s*(?:활용|이용|사용)/, why: 'ミールキット・即席・市販品利用' },
  { id: 'substitute-title', lang: 'ko', scope: 'title', re: /대체(?!로)|대용|대안|(?:^|\s)대신(?=\s|$|[으로])|[가-힣]\s*대신\s*[가-힣]/, why: '代用品アレンジ (대체/대용/〜 대신 〜)。導入文・工程中の「대신」「대체로」は対象外' },
  { id: 'substitute-meta', lang: 'ko', scope: 'meta', re: /대체\s*(?:재료|식품|버전|레시피|요리)|대용\s*(?:품|식|버전|레시피)|대신\s*(?:[가-힣]+\s*){0,2}[으]?로\s*(?:만든|만드는|끓인|끓이는)/, why: '代用版 (대체 버전/대용식/〜 대신 〜로 만든)' },
  { id: 'variant-title', lang: 'ko', scope: 'title', re: /응용|변형|퓨전|비건|리메이크|색다른/, why: 'アレンジ・フュージョンのタイトル (응용/퓨전/변형/비건)' },
  { id: 'variant-meta', lang: 'ko', scope: 'meta', re: /퓨전|응용\s*(?:요리|레시피|버전|편)|응용한|변형\s*(?:요리|레시피|버전)|색다른\s*(?:맛|버전|방법)|새로운\s*(?:스타일|버전)|백종원|백선생|백주부|리메이크|업그레이드|채식\s*버전/, why: 'アレンジ・再解釈 (퓨전/응용 요리/백종원식)' },
  { id: 'cheap-title', lang: 'ko', scope: 'title', re: /가성비|저렴이|저가형|짝퉁|흉내|대충/, why: '廉価・手抜き版 (가성비/짝퉁/대충)' },
  // ---- Japanese ----
  { id: 'ja-shortcut', lang: 'ja', scope: 'steps', re: /時短|レンチン|電子レンジ|レンジで|レンジ調理|アレンジ|ヘルシー|低カロリー|ダイエット|ずぼら|ズボラ|エアフライヤー|ノンフライヤー|インスタント|ワンパン|お手軽|ミールキット/, why: '日本語の時短・アレンジ表現' },
  { id: 'ja-weak', lang: 'ja', scope: 'title', re: /簡単|かんたん|簡易|簡便|ライト|代用|代替|冷凍|レンジ|フュージョン|創作|手抜き/, why: '日本語タイトルの簡単・ライト・代用' },
];

// fold() turns hiragana into katakana, so Japanese patterns containing hiragana must be compared in katakana too.
const toKata = (src) => src.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
for (const r of EXCLUDE_RULES) if (r.lang === 'ja') r.re = new RegExp(toKata(r.re.source), r.re.flags);

const FIELD_SCOPES = {
  title_ja: ['ja', ['title', 'meta', 'steps']], title_ko: ['ko', ['title', 'meta', 'steps']],
  text_ja: ['ja', ['meta', 'steps']], text_ko: ['ko', ['meta', 'steps']],
  'steps.ja': ['ja', ['steps']], 'steps.ko': ['ko', ['steps']],
};

/** Returns { excluded, hits:[{rule,why,term,field}] }. */
export function checkAuthenticity(record) {
  const hits = [];
  const values = {
    title_ja: record.title_ja, title_ko: record.title_ko, text_ja: record.text_ja, text_ko: record.text_ko,
    'steps.ja': (record.steps ?? []).map((x) => x.ja ?? '').join(' '),
    'steps.ko': (record.steps ?? []).map((x) => x.ko ?? '').join(' '),
  };
  for (const [field, [lang, scopes]] of Object.entries(FIELD_SCOPES)) {
    const raw = values[field] ?? '';
    if (!raw) continue;
    const text = lang === 'ja' ? fold(raw) : nfkc(raw);
    for (const r of EXCLUDE_RULES) {
      if (r.lang !== lang || !scopes.includes(r.scope)) continue;
      const m = text.match(r.re);
      if (m) hits.push({ rule: r.id, why: r.why, term: m[0].trim(), field });
    }
  }
  return { excluded: hits.length > 0, hits };
}

/**
 * Authenticity score heuristic (documented in README):
 *   base 1
 *   +1  a concrete region is assigned (a province, or 北部由来); 'national' gives 0 — the origin is not established
 *   +1  source tier is 'reference' (public body / encyclopedia / heritage register)
 *   +1  tradition markers in the intro or source name (전통/향토음식/궁중/반가/고조리서/조선시대/무형문화재/유래 …)
 *   +1  ≤ 10 required ingredients (classic dishes are compact)
 *   -1  variant markers that survive the exclusion filter (현대식/요즘/입맛에 맞게/変わり種 …)
 *   +1  codified: reference tier and score ≥ 4 and (무형문화재|지리적 표시|국가무형|유네스코)
 * Clamped to 1..5. A curator may set `authenticity_score` explicitly; then that integer is used verbatim (validated 1..5)
 * and the heuristic result is kept alongside in raw_sources.
 */
export function computeAuthenticityScore(record, region) {
  let score = 1;
  const parts = [];
  if (region && region !== 'national') { score += 1; parts.push('+1 region'); } else parts.push('+0 region-not-established');
  const tier = record.source_tier ?? 'blog';
  if (tier === 'reference') { score += 1; parts.push('+1 reference-source'); } else parts.push(`+0 ${tier}-source`);
  const hay = nfkc([record.title_ko, record.text_ko, record.text_ja, record.source_name].join(' '));
  if (/전통|향토\s*음식|궁중|반가|정통|고조리서|조선\s*시대|무형\s*문화|전승|옛날|원형|유래|토속|음식디미방|규합총서|시의전서|임원경제지|伝統|郷土料理|宮廷|古来|無形文化|由来/.test(hay)) { score += 1; parts.push('+1 tradition-markers'); }
  const required = (record.ingredients ?? []).filter((i) => i.required !== false).length;
  if (required > 0 && required <= 10) { score += 1; parts.push('+1 compact-ingredient-list'); }
  const penalty = /현대식|요즘|입맛에\s*맞게|현대적|現代風|変わり種/.exec(hay);
  if (penalty) { score -= 1; parts.push(`-1 variant-marker(${penalty[0]})`); }
  if (tier === 'reference' && score >= 4 && /무형\s*문화|지리적\s*표시|국가\s*무형|유네스코|無形文化|ユネスコ/.test(hay)) { score += 1; parts.push('+1 codified'); }
  score = Math.max(1, Math.min(5, score));
  return { score, parts };
}

export function finalScore(record, region) {
  const h = computeAuthenticityScore(record, region);
  if (record.authenticity_score !== undefined && record.authenticity_score !== null) {
    return { score: record.authenticity_score, computed: h.score, parts: h.parts, override: true };
  }
  return { score: h.score, computed: h.score, parts: h.parts, override: false };
}
