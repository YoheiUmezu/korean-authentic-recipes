// Shared text folding (used by the pipeline resolver AND the browser search — one definition).
// NFKC → lowercase → strip accents → hiragana→katakana → drop spaces / dots / middle dots.
// Hangul is kept as written (NFKC composes it); spelling variants of Korean names are covered by dictionary aliases, not by guessing.

export const HANGUL_RE = /[가-힣]/;
export const hasHangul = (s) => HANGUL_RE.test(String(s ?? ''));

/** Fold for matching (ingredient names, dish names, search input). */
export function fold(input) {
  let s = String(input ?? '').normalize('NFKC').toLowerCase();
  s = s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC'); // strip Latin accents (NFD splits Hangul too; NFC recomposes it)
  s = s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)); // hiragana → katakana
  s = s.replace(/[’'`´\-_・･·ᆞ.、,/]/g, '').replace(/[\s　]+/g, '');
  return s;
}

const UNITS = 'g|kg|ml|l|cc|개|컵|큰술|작은술|숟가락|스푼|T|t|근|모|쪽|줌|마리|장|대|뿌리|포기|단|봉지|꼬집|토막|조각|알|병|통|캔|인분|個|本|枚|片|かけ|束|適量|大さじ|小さじ|カップ|丁|尾|匹|玉';
/** Remove parentheticals / quantity noise: "소고기(양지) 300g" → "소고기". */
export function stripNoise(raw) {
  let s = String(raw ?? '').normalize('NFKC');
  s = s.replace(/[（(][^）)]*[）)]/g, ' ');
  s = s.replace(new RegExp(`[\\d.,/]+\\s?(${UNITS})`, 'gi'), ' ');
  s = s.replace(/약간|적당량|적당히|조금|적량/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}
