// Pipeline: region table, normalization, validation, SQLite integrity, idempotent export, site extractors, title rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmpDir, rm, readJson, read } from './helpers.mjs';
import { validateRegions, validateRecipes, REGION_KEYS, KANA_RE } from '../pipeline/lib/validate.mjs';
import { extractPage, draftFromPage } from '../pipeline/lib/extract-sites.mjs';
import { leaksAlternative } from '../pipeline/lib/steps.mjs';

const regions = readJson('data/regions.json');

test('regions.json: 6 regions + national + north-origin; every province maps to a known region; boundary cases flagged', () => {
  assert.deepEqual(validateRegions(regions), []);
  assert.deepEqual(Object.keys(regions.regions).sort(), [...REGION_KEYS].sort());
  for (const [k, p] of Object.entries(regions.provinces)) assert.ok(regions.regions[p.region], k);
  assert.ok(!Object.values(regions.provinces).some((p) => p.region === 'national')); // national never has a province
  assert.equal(regions.provinces.incheon.region, 'seoul-gyeonggi'); assert.equal(regions.provinces.incheon.boundary, true);
  assert.equal(regions.provinces.sejong.region, 'chungcheong'); assert.equal(regions.provinces.sejong.boundary, true);
  assert.equal(regions.provinces.kaesong.region, 'north-origin'); assert.equal(regions.provinces.kaesong.boundary, true);
  const geo = Object.entries(regions.regions).filter(([, r]) => r.kind === 'region').map(([k]) => k);
  assert.equal(geo.length, 6);
  for (const k of geo) assert.ok(Object.values(regions.provinces).some((p) => p.region === k), `${k} has provinces`);
});

test('README documents the region boundary decisions', () => {
  const md = read('README.md');
  for (const w of ['仁川', '世宗', '開城', '平壌冷麺', '全国', 'region_basis', 'data/regions.json']) assert.ok(md.includes(w), w);
});

function runCli(args) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'pipeline/cli.mjs'), ...args], { encoding: 'utf8', cwd: ROOT });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('sample pipeline: 0 errors, integrity OK, JSON export is idempotent, excluded samples never reach the app', () => {
  const d = tmpDir();
  try {
    const args = ['all', '--source', 'data/source', '--out', path.join(d, 'out'), '--db', path.join(d, 'k.sqlite'), '--build', path.join(d, 'build')];
    const a = runCli(args);
    assert.equal(a.code, 0, a.out);
    assert.match(a.out, /integrity check: OK/);
    assert.match(a.out, /duplicate slugs=0 missing required fields=0 unregistered canonicals=0/);
    const first = ['recipes.json', 'ingredients.json', 'categories.json', 'regions.json'].map((f) => fs.readFileSync(path.join(d, 'out', f), 'utf8'));
    const b = runCli(args);
    assert.equal(b.code, 0, b.out);
    assert.match(b.out, /recipes\.json \(unchanged\)/);
    const second = ['recipes.json', 'ingredients.json', 'categories.json', 'regions.json'].map((f) => fs.readFileSync(path.join(d, 'out', f), 'utf8'));
    assert.deepEqual(second, first);
    const recipes = JSON.parse(first[0]);
    assert.equal(recipes.length, 15);
    assert.ok(!recipes.some((r) => r.slug.startsWith('excluded-')));
    for (const k of REGION_KEYS) assert.ok(recipes.some((r) => r.region === k), `sample covers ${k}`);
    for (const r of recipes) {
      assert.ok(r.image_key.startsWith('korean/'));
      assert.ok(r.region_basis.length > 5);
      assert.ok(r.region === 'national' ? r.province == null : regions.provinces[r.province]?.region === r.region, `${r.slug}: province decides region`);
      assert.ok(r.steps.every((s) => s.ja && s.ko));
    }
  } finally { rm(d); }
});

test('validation catches broken records', () => {
  const dict = readJson('data/ingredients.dictionary.json');
  const cats = readJson('data/categories.json');
  const base = JSON.parse(JSON.stringify(readJson('web/public/data/recipes.json')[0]));
  base.image_key = `korean/recipes/${base.slug}.webp`; // exported records carry the category fallback until a photo exists
  const codes = (mut) => validateRecipes([mut(JSON.parse(JSON.stringify(base)))], dict, cats, regions, {}).map((e) => e.code ?? e.rule ?? String(e));
  assert.deepEqual(codes((r) => r), []);
  assert.ok(codes((r) => { r.ingredients[0].canonical = 'no-such-ingredient'; return r; }).join().includes('UNREGISTERED_CANONICAL'));
  assert.ok(codes((r) => { r.region = 'atlantis'; return r; }).join().includes('BAD_REGION'));
  assert.ok(codes((r) => { r.region_basis = ''; return r; }).join().includes('MISSING_REGION_BASIS'));
  assert.ok(codes((r) => { r.image_key = 'chinese/recipes/x.webp'; return r; }).join().includes('BAD_IMAGE_KEY'));
  assert.ok(codes((r) => { r.title_kana = 'kimchi'; return r; }).join().includes('KANA'));
  assert.ok(codes((r) => { r.title_ko = 'kimchi'; return r; }).join().includes('TITLE_KO'));
  assert.ok(codes((r) => { r.steps = [{ ja: 'x' }]; return r; }).join().includes('STEP'));
});

test('titles: title_ja = カタカナ読み（説明）, title_ko is Hangul, readings table covers every sample dish with a rationale', () => {
  const recipes = readJson('web/public/data/recipes.json');
  const table = readJson('data/title-readings.json');
  const groups = table.groups ?? table;
  const covered = new Set(groups.flatMap((g) => g.slugs));
  for (const r of recipes) {
    assert.match(r.title_kana, KANA_RE, r.slug);
    assert.ok(r.title_ja.startsWith(r.title_kana), r.slug);
    assert.match(r.title_ja, /（.+）$/, r.slug);
    assert.match(r.title_ko, /[가-힣]/, r.slug);
    assert.ok(covered.has(r.slug), `${r.slug} in title-readings`);
  }
  for (const g of groups) assert.ok(['established', 'phonetic'].includes(g.basis), g.id);
  const doc = read('docs/titles.md');
  for (const r of recipes) assert.ok(doc.includes(r.slug), `docs/titles.md lists ${r.slug}`);
  assert.ok(!/<ruby/i.test(read('web/src/main.js')));
});

test('steps keep alternatives out of the body', () => {
  assert.equal(leaksAlternative({ ja: '電子レンジで代用してもよい。', ko: '전자레인지로 대신해도 된다.' }), true);
  assert.equal(leaksAlternative({ ja: '牛肉を炒める。', ko: '소고기를 볶는다.' }), false);
});

test('site extractors (synthetic fixtures; selectors are NOT verified against live pages)', () => {
  const tenK = `<html><body><div class="view2_summary"><h3>전주비빔밥</h3><div class="view2_summary_in">전주의 대표 음식</div></div>
    <div id="divConfirmedMaterialArea"><ul><li><a>쌀밥</a><span class="ingre_unit">2공기</span></li><li><a>콩나물</a><span class="ingre_unit">100g</span></li></ul></div>
    <div class="view_step_cont">나물을 무친다.</div><div class="view_step_cont">밥 위에 올린다.</div></body></html>`;
  const a = extractPage(tenK, { url: 'https://www.10000recipe.com/recipe/1' });
  assert.equal(a.title, '전주비빔밥'); assert.deepEqual(a.ingredients, ['쌀밥 2공기', '콩나물 100g']); assert.equal(a.steps.length, 2);
  assert.equal(a.source_kind, 'community');

  const ld = `<html><head><script type="application/ld+json">{"@type":"Recipe","name":"미역국","recipeIngredient":["미역 20g","소고기 100g"],"recipeInstructions":[{"@type":"HowToStep","text":"불린다."},{"@type":"HowToStep","text":"끓인다."}]}</script></head><body></body></html>`;
  const b = extractPage(ld, { url: 'https://unknown.example/x' });
  assert.equal(b.method, 'jsonld'); assert.equal(b.ingredients.length, 2); assert.equal(b.source_kind, null);

  const prose = `<html><body><article class="article-body"><h1>나주곰탕</h1><p>나주의 향토 음식.</p><h2>재료</h2><ul><li>소 사골 1kg</li><li>양지 300g</li></ul><h2>만드는 법</h2><ol><li>사골을 우린다.</li><li>양지를 삶아 썬다.</li></ol></article></body></html>`;
  const c = extractPage(prose, { url: 'https://encykorea.aks.ac.kr/Article/E0000001' });
  assert.equal(c.ingredients.length, 2); assert.equal(c.steps.length, 2); assert.equal(c.source_kind, 'official');

  const rda = `<html><body><div id="contents"><h1>김치</h1><h3>재료</h3><table><tr><td>배추</td><td>1포기</td></tr><tr><td>소금</td><td>1컵</td></tr></table><h3>만드는 법</h3><ol><li>배추를 절인다.</li></ol></div></body></html>`;
  const d = extractPage(rda, { url: 'https://koreanfood.rda.go.kr/kfi/kimchi/kimchi_01' });
  assert.equal(d.ingredients.length, 2); assert.equal(d.steps.length, 1);

  const draft = draftFromPage(a, { url: 'https://www.10000recipe.com/recipe/1' });
  assert.equal(draft.needs_review, true); assert.equal(draft.title_ja, ''); assert.equal(draft.region, ''); // curator must fill in; validation stops an unreviewed draft
});
