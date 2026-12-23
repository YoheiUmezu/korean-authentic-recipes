#!/usr/bin/env node
// docs/titles.md ← data/title-readings.json (+ each record's title_ko / region). Run after editing the table: node scripts/build-titles-doc.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../pipeline/lib/paths.mjs';

const table = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'title-readings.json'), 'utf8'));
const where = new Map();
for (const dir of ['collected']) {
  const d = path.join(ROOT, 'data', dir);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.json') && !x.startsWith('99-'))) {
    for (const r of JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))) where.set(r.slug, dir === 'source' ? 'サンプル' : '収集');
  }
}
const esc = (s) => String(s).replace(/\|/g, '\\|');
const E = table.filter((g) => g.basis === 'established');
const P = table.filter((g) => g.basis === 'phonetic');
const nSlugs = table.reduce((a, g) => a + g.slugs.length, 0);
const L = [
  '# 料理名の読み（title_kana）一覧',
  '',
  `全 ${nSlugs} 皿（${table.length} 料理）。このファイルは \`node scripts/build-titles-doc.mjs\` で \`data/title-readings.json\` から生成します（読みの変更は表を直し、\`node scripts/apply-titles.mjs\` でレコードへ反映）。`,
  '',
  '## 方針',
  '',
  '- 表示名 `title_ja` は **「カタカナ読み（日本語の説明）」**（イタリア版・中華版と同じ形）。読みだけを `title_kana` に持ち、その下に韓国語の原題 `title_ko` を `lang="ko"` 付きで表示します。ルビ・ローマ字は画面に出しません。',
  '- 読みは、日本で定着した呼び名があればそれ（キムチチゲ・プルコギ・ビビンバ・ソルロンタン・ピョンヤンネンミョン・チヂミ 等）。無ければ**韓国語の発音**（パッチムの連音・鼻音化など実際の発音）をカタカナにした「発音表記」。',
  '- 説明は韓国語名の繰り返しではなく、料理の中身（食材・調理法・土地）が分かる短い日本語。',
  '- 検証（`validate`）: `title_kana` の欠損、カタカナ以外（長音「ー」・中黒「・」は可）、`title_ja` が `title_kana（…）` でないものはエラー。',
  '- 取りこぼし防止: 未記入の `extract` 下書きは `title_kana: ""` を持つため、そのまま `data/collected` に入れても validate が止める。',
  '- `data/source/99-excluded-samples.json`（正統派フィルタの検査用。アプリに載らない）は対象外。',
  '- 新しい皿を採録するときは、この表に `slugs`・`ko`・`kana`・`basis`・`note`・`desc` を足してから `node scripts/apply-titles.mjs`。',
  '',
  '## 根拠の区分',
  '',
  `- **定着**（${E.length} 料理）: 日本語の記事・料理書・辞書で同じカタカナ表記が一般に使われているもの。根拠欄に内容を記載。`,
  `- **発音**（${P.length} 料理）: 日本語での定着表記を確認できなかったため、韓国語の発音をカタカナにしたもの。**定着名ではなく発音表記**。`,
  '- 定着の判断は、日本語のレシピ・旅行サイトで同じ表記が使われているかを WebSearch で確認した結果（根拠欄に URL）。確認できないものは発音表記にしています。',
  '- 開発用サンプル（`data/source`、テスト専用）の読みは本番データに含めず、この表にも載せません。',
  '',
  '## 全皿一覧',
  '',
  '| slug | title_kana | title_ko | 区分 | 読みの根拠 |',
  '| --- | --- | --- | --- | --- |',
];
const rows = [];
for (const g of table) {
  const basis = g.basis === 'established' ? `定着: ${g.note}` : `発音（韓国語）: ${g.romaja}。${g.note}`;
  for (const s of g.slugs) rows.push({ k: g.kana, s, line: `| \`${s}\` | ${g.kana} | ${esc(g.ko)} | ${where.get(s) ?? '—'} | ${esc(basis)} |` });
}
rows.sort((a, b) => a.k.localeCompare(b.k, 'ja') || (a.s < b.s ? -1 : 1));
L.push(...rows.map((r) => r.line), '');
L.push('## 説明文（title_ja）', '', '| title_kana | 説明 |', '| --- | --- |', ...[...table].sort((a, b) => a.kana.localeCompare(b.kana, 'ja')).map((g) => `| ${g.kana} | ${esc(g.desc)} |`), '');
L.push('## 発音表記の料理（定着名を確認できなかったもの）', '', P.map((g) => `${g.kana}（${g.romaja}）`).join('、'), '');
fs.writeFileSync(path.join(ROOT, 'docs', 'titles.md'), L.join('\n'));
console.log(`docs/titles.md: ${rows.length} slugs, ${table.length} dishes`);
