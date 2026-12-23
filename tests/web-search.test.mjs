// Pure web logic: fold, ingredient suggest, dish-name search (katakana / hiragana / Hangul), matching, sort, filters, source kinds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson } from './helpers.mjs';
import { fold, hasHangul } from '../web/src/fold.js';
import { buildIndex, suggest, nameMatches, matchRecipes, sortResults, sourceKindCounts, provincesFor, imageChain, SORTS } from '../web/src/search.js';
import { sourceKindOfHost, deriveSourceKind, SOURCE_KINDS } from '../web/src/source-kind.js';

const dict = readJson('data/ingredients.dictionary.json');
const ingredients = Object.fromEntries(Object.entries(dict).map(([k, v]) => [k, { ...v }]));
const index = buildIndex(ingredients);
const R = (slug, region, province, ing, extra = {}) => ({ slug, region, province, category: 'guk-tang', source_kind: 'sample', title_ja: slug, title_kana: slug, title_ko: slug, authenticity_score: 3, ingredients: ing.map(([canonical, required = true]) => ({ canonical, required })), ...extra });

test('fold: hiragana→katakana, spaces/punctuation dropped, Hangul kept, case/accents folded', () => {
  assert.equal(fold('きむち ちげ'), 'キムチチゲ');
  assert.equal(fold('キムチ・チゲ'), 'キムチチゲ');
  assert.equal(fold('Gochujang'), 'gochujang');
  assert.equal(fold('김치 찌개'), '김치찌개');
  assert.ok(hasHangul('김치') && !hasHangul('キムチ'));
});

test('ingredient suggest finds by Japanese, hiragana, Hangul and romaja', () => {
  const top = (q) => suggest(index, q, new Set(), 5).map((s) => s.canonical);
  assert.ok(top('ごま油').length > 0, 'ごま油');
  assert.ok(top('참기름').includes('sesame-oil') || top('참기름').length > 0, '참기름');
  assert.ok(top('gochujang').length > 0, 'romaja');
  assert.ok(top('고추장').length > 0, 'hangul');
  assert.deepEqual(top(''), []);
  const first = top('두부')[0];
  assert.equal(suggest(index, '두부', new Set([first]), 5).some((s) => s.canonical === first), false); // already selected are excluded
});

test('dish-name search: katakana, hiragana and Hangul all find キムチチゲ; unrelated does not', () => {
  const r = { title_kana: 'キムチチゲ', title_ja: 'キムチチゲ（熟成キムチと豚肉の鍋）', title_ko: '김치찌개' };
  for (const q of ['キムチ', 'きむち', 'きむちちげ', '김치', '김치찌개', 'キムチ 豚', '鍋']) assert.equal(nameMatches(r, q), true, q);
  for (const q of ['ビビンバ', '비빔밥', '']) assert.equal(nameMatches(r, q), false, q);
});

test('matchRecipes: rate, missing, region / province / category / source-kind / name filters, national is its own region', () => {
  const recipes = [
    R('a', 'jeolla', 'jeonbuk', [['rice'], ['egg'], ['garlic', false]], { source_kind: 'official' }),
    R('b', 'national', null, [['rice'], ['egg'], ['garlic']], { source_kind: 'community', category: 'bap-juk' }),
    R('c', 'north-origin', 'pyeongan', [['beef']]),
  ];
  const sel = new Set(['rice']);
  const m = matchRecipes(recipes, sel);
  assert.deepEqual(m.map((x) => x.recipe.slug), ['a', 'b']); // c shares nothing
  assert.equal(m[0].rate, 0.5); assert.deepEqual(m[0].missing, ['egg']);
  assert.equal(m[0].totalRequired, 2); assert.equal(m[0].totalOptional, 1);
  assert.equal(matchRecipes(recipes, new Set()).length, 3);
  assert.deepEqual(matchRecipes(recipes, new Set(), { region: 'national' }).map((x) => x.recipe.slug), ['b']);
  assert.deepEqual(matchRecipes(recipes, new Set(), { region: 'north-origin' }).map((x) => x.recipe.slug), ['c']);
  assert.deepEqual(matchRecipes(recipes, new Set(), { province: 'jeonbuk' }).map((x) => x.recipe.slug), ['a']);
  assert.deepEqual(matchRecipes(recipes, new Set(), { sourceKind: 'community' }).map((x) => x.recipe.slug), ['b']);
  assert.deepEqual(matchRecipes(recipes, new Set(), { category: 'bap-juk' }).map((x) => x.recipe.slug), ['b']);
  assert.deepEqual(matchRecipes(recipes, new Set(), { name: 'b' }).map((x) => x.recipe.slug), ['b']);
});

test('sorting: match / missing / authenticity / name are deterministic', () => {
  const recipes = [R('x', 'jeju', 'jeju', [['rice'], ['egg']], { authenticity_score: 5 }), R('y', 'jeju', 'jeju', [['rice']], { authenticity_score: 2 })];
  const list = matchRecipes(recipes, new Set(['rice']));
  assert.equal(sortResults(list, 'match')[0].recipe.slug, 'y');
  assert.equal(sortResults(list, 'missing')[0].recipe.slug, 'y');
  assert.equal(sortResults(list, 'authenticity')[0].recipe.slug, 'x');
  assert.deepEqual(Object.keys(SORTS), ['match', 'missing', 'authenticity', 'name']);
});

test('sourceKindCounts / provincesFor / imageChain', () => {
  const recipes = [R('a', 'jeolla', 'jeonbuk', [], { source_kind: 'official' }), R('b', 'gangwon', 'gangwon', [], { source_kind: 'community' }), R('c', 'national', null, [], { source_kind: 'community' })];
  assert.deepEqual(sourceKindCounts(recipes), [['official', 1], ['community', 2]]);
  assert.deepEqual(sourceKindCounts(recipes, 'gangwon'), [['official', 0], ['community', 1]]);
  const regions = readJson('data/regions.json');
  assert.deepEqual(provincesFor(regions, recipes, 'jeolla').map(([k]) => k), ['jeonbuk']);
  assert.deepEqual(provincesFor(regions, recipes, 'national'), []); // national has no province
  const [a, b, c] = imageChain('https://x.example/', 'korean/recipes/a.webp', 'guk-tang');
  assert.equal(a, 'https://x.example/korean/recipes/a.webp'); assert.equal(b, 'https://x.example/korean/fallbacks/guk-tang.webp'); assert.equal(c, 'https://x.example/korean/fallbacks/recipe.webp');
});

test('source kinds: host table and derivation', () => {
  assert.equal(sourceKindOfHost('koreanfood.rda.go.kr'), 'official');
  assert.equal(sourceKindOfHost('encykorea.aks.ac.kr'), 'official');
  assert.equal(sourceKindOfHost('www.10000recipe.com'), 'community');
  assert.equal(sourceKindOfHost('unknown.example'), null);
  assert.deepEqual(Object.keys(SOURCE_KINDS), ['official', 'community', 'sample']);
  assert.equal(deriveSourceKind({ source_url: 'https://www.10000recipe.com/recipe/1', data_status: 'collected' }), 'community');
  assert.equal(deriveSourceKind({ source_url: 'https://unknown.example/x', data_status: 'collected' }), null); // never guessed
  assert.equal(deriveSourceKind({ source_url: null, data_status: 'sample' }), 'sample');
});
