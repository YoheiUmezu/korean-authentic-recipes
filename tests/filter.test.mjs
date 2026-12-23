// Authenticity filter: excludes shortcut/substitute/arrangement dishes, never mis-excludes traditional ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAuthenticity, finalScore } from '../pipeline/lib/authenticity.mjs';

const rec = (o = {}) => ({ title_ja: 'テスト', title_ko: '테스트', text_ja: '', text_ko: '', steps: [], notes_alt: [], ...o });
const ex = (o) => checkAuthenticity(rec(o)).excluded;

test('excludes Korean shortcut / appliance / diet / fusion / meal-kit titles', () => {
  for (const t of ['초간단 김치찌개', '간편 비빔밥', '자취생 계란찜', '전자레인지 계란찜', '에어프라이어 닭강정', '다이어트 비빔밥', '저칼로리 잡채', '퓨전 떡볶이', '응용 파전', '밀키트 부대찌개', '백종원식 제육볶음']) {
    assert.equal(ex({ title_ko: t }), true, t);
  }
});
test('excludes substitute titles (대체 / 대신)', () => {
  assert.equal(ex({ title_ko: '두부 대신 고기 불고기' }), true);
  assert.equal(ex({ title_ko: '대체 육수 미역국' }), true);
});
test('excludes Japanese shortcut terms', () => {
  for (const t of ['時短キムチチゲ', '簡単ビビンバ', 'レンジでチヂミ', 'エアフライヤーで韓国チキン', 'ダイエットビビンバ', '代用プルコギ', 'アレンジキンパ']) assert.equal(ex({ title_ja: t }), true, t);
});
test('does NOT mis-exclude partial matches: 대추 / 대구 / 대게 / 간장', () => {
  for (const t of ['대추차', '대추죽', '대구탕', '대구매운탕', '대게찜', '간장게장', '간장불고기']) assert.equal(ex({ title_ko: t }), false, t);
  assert.equal(ex({ text_ko: '대추와 대구, 대게를 넣고 간장으로 간한다.' }), false);
});
test('does NOT mis-exclude incidental 간단/대신 in intro or steps, or "대신 국물"', () => {
  assert.equal(ex({ text_ko: '간단히 설명하면 오래 끓이는 국이다. 대신 국물이 깊다.' }), false);
  assert.equal(ex({ steps: [{ ja: '手早く洗う。', ko: '간단히 씻어 물기를 뺀다.' }, { ja: '汁を足す。', ko: '대신 국물을 더 붓는다.' }] }), false);
  assert.equal(ex({ text_ko: '대체로 맑게 끓인다.' }), false);
});
test('notes_alt is never scanned', () => {
  assert.equal(ex({ notes_alt: ['電子レンジで簡単に代用できる。전자레인지 대신 사용 가능', '時短アレンジ'] }), false);
});
test('hits explain themselves', () => {
  const r = checkAuthenticity(rec({ title_ko: '초간단 김치찌개' }));
  assert.ok(r.hits.length && r.hits[0].rule && r.hits[0].term && r.hits[0].field);
});
test('score is clamped 1–5', () => {
  const hi = finalScore({ source_tier: 'reference', text_ko: '전통 궁중 향토음식 국가무형문화재', ingredients: [{ required: true }], title_ko: '김치' }, 'jeolla');
  assert.ok(hi.score >= 1 && hi.score <= 5 && hi.score >= 4);
  const lo = finalScore({ source_tier: 'blog', text_ko: '현대식 요즘', ingredients: Array.from({ length: 14 }, () => ({ required: true })), title_ko: '김치' }, 'national');
  assert.equal(lo.score, 1);
  assert.equal(finalScore({ authenticity_score: 2, source_tier: 'reference' }, 'jeju').score, 2); // explicit score overrides
});
