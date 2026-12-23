// Bilingual step handling: every step is a { ja, ko } pair — Japanese translation + the ORIGINAL Korean line.
// Notes/alternatives live ONLY in notes_alt (never in the steps).

// Japanese: substitution / arrangement commentary. Korean: 대체·대용 and "…해도 좋다" style permissions.
// NOT matched: a bare 대신 (e.g. "대신 국물이 진하다" is ordinary Korean for "instead / on the other hand").
const NOTE_LEAK_JA = /代用|代替|アレンジ|※|お好みで.*(?:代わり|置き換え)|でも可|でもよい|でも良い/;
const NOTE_LEAK_KO = /대체(?!로)|대용|대신\s*(?:[가-힣]+\s*){0,3}(?:넣어도|써도|사용해도|해도\s*(?:좋|된|돼|무방))|(?:넣어도|써도|사용해도|해도)\s*(?:좋|됩니다|돼요|된다|무방)|※/;

/** Normalize one step pair: NFC + trim. Idempotent. */
export function formatSteps(steps) {
  return (steps ?? []).map((s) => ({
    ja: String(s?.ja ?? '').normalize('NFC').trim(),
    ko: String(s?.ko ?? '').normalize('NFC').trim(),
  }));
}

/** True when a step pair looks like it carries substitution/alternative commentary. */
export function leaksAlternative(step) {
  return NOTE_LEAK_JA.test(step.ja ?? '') || NOTE_LEAK_KO.test(String(step.ko ?? '').normalize('NFKC'));
}
