// 出典種別 (source kind): is the recipe from a public / traditional-reference body or a general user post?
// Shared by the pipeline (derivation + validation) and the web UI. (The Chinese edition split by "edition" is not needed here:
// every source is Korean-language; what matters to the reader is how authoritative the source is.)
// Rules, in order of authority:
//   1. an explicit `source_kind` on the source record (needed for hosts not in the table; checked against the table when it knows the host);
//   2. collected data: the host table below;
//   3. sample data (hand-written, not collected): 'sample'.
// A collected record whose kind cannot be decided is NOT guessed: validation reports SOURCE_KIND_MISSING.

export const SOURCE_KINDS = {
  official: { label_ja: '公的・伝統系', label_ko: '공공·전통', note_ja: '農村振興庁・韓国民族文化大百科・自治体・韓国観光公社・韓食振興院など、公的機関や伝統料理の資料に基づく出典' },
  community: { label_ja: '一般投稿', label_ko: '일반 게시', note_ja: '万개의레시피など、一般の利用者が投稿したレシピ（公的な裏付けはない）' },
  sample: { label_ja: 'サンプル', label_ko: '샘플', note_ja: '自作の見本（収集した出典ではない・未検証）' },
};
export const SOURCE_KIND_ORDER = ['official', 'community', 'sample'];

// Host table. Keep in sync with collector/seeds.txt (every seeded host must be decidable).
const HOST_RULES = [
  ['official', /(^|\.)go\.kr$/],                                // 농촌진흥청(rda.go.kr) 농사로(nongsaro) 地方自治体 …
  ['official', /(^|\.)aks\.ac\.kr$/],                           // 한국학중앙연구원 (韓国民族文化大百科 encykorea)
  ['official', /(^|\.)(hansik|visitkorea|knto|heritage|ich)\.(or|go)\.kr$/], // 한식진흥원 / 한국관광공사 / 문화유산 …
  ['official', /(^|\.)(hansik\.or\.kr|koreanfood\.or\.kr|hansikfoundation\.or\.kr|visitkorea\.or\.kr|english\.visitkorea\.or\.kr|korean\.visitkorea\.or\.kr)$/],
  ['community', /(^|\.)10000recipe\.com$/],
  ['community', /(^|\.)(blog\.naver\.com|m\.blog\.naver\.com|tistory\.com|brunch\.co\.kr|haemukja\.com|wtable\.co\.kr)$/],
];

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

/** Kind implied by the source host, or null when the host is not in the table. */
export function sourceKindOfHost(host) {
  const h = String(host ?? '').toLowerCase();
  for (const [kind, re] of HOST_RULES) if (re.test(h)) return kind;
  return null;
}

/** Kind for a source record (see header). Returns null when undecidable. */
export function deriveSourceKind(rec) {
  if (rec.source_kind != null) return rec.source_kind;
  if (rec.data_status === 'sample') return 'sample';
  return sourceKindOfHost(hostOf(rec.source_url));
}
