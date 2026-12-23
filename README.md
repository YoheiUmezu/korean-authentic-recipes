# 韓国料理辞典 — 本場の韓国伝統レシピ＆食材逆引き（PWA）

手持ちの食材から、伝統的な韓国料理を逆引きできる個人用の辞典。ハングルの原文を日本語訳と並べて表示します。
中華版（`chinese-authentic-recipes`）と同じ構成（Docker + Playwright の一回限りの収集器 → 正規化・真正性フィルタ → SQLite 検証 → 冪等な JSON 出力 → WebP → R2 → 静的 UI / PWA）で作った韓国版です。

> **現在の段階（stage 2）**: 収集済みの韓国語レシピを精査・採録し、料理写真を付けた本番データ（`data/collected/`、git 管理外）。**R2 への実アップロードは未実施**（`npm run media:upload:dry` で確認のうえ手動で実行）。
> `data/source/` の自作サンプル（15 皿）はテスト用フィクスチャで、本番データ・画面には含まれません。

### 収録状況（本番データ）

| 項目 | 件数 |
| --- | ---: |
| 料理 | 35 |
| 食材辞書 | 160（うちレシピで使用 118） |
| 写真あり / 区分フォールバック | 29 / 6 |
| 定着名 / 発音表記（料理名） | 8 / 27 |

| 地域 | 料理 |
| --- | ---: |
| ソウル・京畿 | 2 |
| 江原 | 5 |
| 忠清 | 2 |
| 全羅 | 5 |
| 慶尚 | 6 |
| 済州 | 3 |
| 全国・由来不特定 | 10 |
| 北部由来 | 2 |

| 出典 | 料理 |
| --- | ---: |
| 公的・伝統系（韓国民族文化大百科） | 5 |
| 一般投稿（만개의레시피） | 30 |

採録・不採録の理由と写真の判断は `docs/curation-report.md`、料理名の読みの根拠は `docs/titles.md`。

## すぐ試す

```bash
npm install
bash scripts/run-all.sh          # 正規化 → SQLite 検証 → JSON → WebP → テスト → ビルド
bash scripts/serve-local.sh      # http://127.0.0.1:8092/ （ループバックのみ）
npm run pwa:check                # PWA（SW・オフライン・画像表示）を Playwright で検証（要 build）
npm run screenshots              # 375 / 390 / 1280px の画面確認（横スクロール・タップ領域・地域フィルタ）
```

## ディレクトリ

| パス | 内容 |
| --- | --- |
| `data/regions.json` | **道・市 → 地域の対応表（唯一の定義）** |
| `data/categories.json` | 食材 13 分類・料理 9 区分 |
| `data/ingredients.dictionary.json` | 食材辞書 160 件（canonical・日本語/韓国語/ローマ字・別名） |
| `data/title-readings.json` | 料理名のカタカナ読みの唯一の表（根拠つき）→ `docs/titles.md` を自動生成 |
| `data/source/` | **サンプルデータ**（`10-sample.json`）と、フィルタ検証用の除外サンプル（`99-excluded-samples.json`） |
| `data/collected/` | 収集・精査後の本番データ置き場（gitignore。あればサンプルより優先） |
| `pipeline/` | 正規化・真正性フィルタ・検証・SQLite・JSON 出力・サイト別抽出器 |
| `collector/` | Docker + Playwright の一回限りの収集器（KR 出口ゲート付き）・`seeds.txt`・フィクスチャ |
| `media/` | WebP 生成（サンプルはパッチワーク調プレースホルダ）・R2 アップローダ |
| `web/` | 静的 UI（Vite）・PWA（manifest / SW / アイコン） |
| `scripts/` | run-all・serve-local・cleanup-docker・pwa-check・screenshots ほか |
| `docs/` | `seed-status.md`・`titles.md`・`pre-live-checklist.md`・`requirements.md` |

## 地域区分（`data/regions.json`）

地域は **6 つの地理区分 + 2 つの特別区分** の 8 つです。道・市から地域を決める対応表は `data/regions.json` の `provinces` **一か所だけ**にあり、パイプライン・検証・UI・テストはすべてこれを参照します。レシピは **道・市（`province`）を持ち、地域はそこから導かれます**（`region` を直接書いても、表と食い違えば検証エラー）。すべてのレシピに根拠 `region_basis` が必須です。

| 区分 | 含む道・市 |
| --- | --- |
| ソウル・京畿 | ソウル特別市・**仁川広域市**・京畿道 |
| 江原 | 江原特別自治道 |
| 忠清 | 大田広域市・**世宗特別自治市**・忠清北道・忠清南道 |
| 全羅 | 光州広域市・全北特別自治道・全羅南道 |
| 慶尚 | 釜山・大邱・蔚山の各広域市・慶尚北道・慶尚南道 |
| 済州 | 済州特別自治道 |
| **全国・由来不特定**（`national`） | 道・市を持たない（`province: null`） |
| **北部由来**（`north-origin`） | 平安道（平壌を含む）・黄海道・**開城**・咸鏡道 |

### 境界の判断（根拠の弱い割り当てはしない）

- **仁川 → ソウル・京畿**: 仁川は 1981 年に京畿道から広域市として分離したが、首都圏として生活圏・食文化とも京畿と一体で、「京畿道の沿岸」だった歴史が長い。西海岸の海産物・開港地由来の料理（ジャジャン麺など）も京畿の延長として扱う。※ `boundary: true` で境界事例として印を付けている。
- **世宗 → 忠清**: 世宗は 2012 年に忠清南道の燕岐郡などを母体に新設された特別自治市で、地理・歴史的に忠清圏。※ `boundary: true`。
- **開城 → 北部由来**: 開城（ケソン）料理は、現在の韓国の料理書・外食でも「開城式」と明示される独立した系統（ポッサムキムチ、チョレンイ（조랭이）トックなど）。ソウル・京畿の宮廷・両班料理と混ぜず、北部由来に置く。※ `boundary: true`。
- **平壌冷麺などの北部料理 → 北部由来**: 平壌冷麺・咸興冷麺・黄海道の料理は、由来が北部であることが確かなので「北部由来」とする。**韓国各地で食べられている現在の分布ではなく、由来で分類**する。推測で南部の地域に入れない。
- **江原**: 江原道は嶺西（山）と嶺東（海）で食文化が分かれるが、道としては 1 地域にまとめ、料理ごとの根拠（例: 막국수＝春川、초당순두부＝江陵）は `region_basis` に書く。
- **全国（由来不特定）の決め方**: キムチチゲ・プルコギ・ワカメスープのように、**特定の地域に由来を絞れる根拠が出典にない料理**は、地域を推測せず `national` にする。`national` は別カテゴリとして UI の地域タブにもあり、絞り込める。「全羅名物とされる」程度の弱い根拠で地域を付けない。
- **料理名に地名がある場合**（例: 전주비빔밥・동래파전・안동찜닭）は、地名が示す道・市を `province` にし、根拠にその旨を書く。ただし「地名が付いた全国料理」（例: 平壌風でない一般的な○○式）は national。
- **「発祥地」と「名物の地」が違う場合**は、出典が由来を述べているものだけを地域にし、述べていなければ `national`。

## 出典の種別（中華版の「版」の代わり）

| 種別 | 表示 | 基準 |
| --- | --- | --- |
| `official` | 公的・伝統系 | 農村振興庁・韓国民族文化大百科・自治体・韓国観光公社・韓食振興院など |
| `community` | 一般投稿 | 万개의레시피など利用者投稿（公的な裏付けなし） |
| `sample` | サンプル | 自作の見本（収集した出典ではない） |

種別はドメイン表（`web/src/source-kind.js`）から決まります。表にないドメインは **推測せず**、明示の `source_kind` が必要です（なければ `SOURCE_KIND_MISSING`）。表と矛盾する指定には `source_kind_override_reason` が要ります。

## 料理名

`title_ja` = **「カタカナ読み（日本語の説明）」**、`title_ko` は直下に `lang="ko"` で表示（ルビなし）。日本語で定着した名称（キムチチゲ・ビビンバ・プルコギ・チヂミ…）があればそれを使い、なければカタカナ発音。**定着名か発音かの根拠は `data/title-readings.json` と `docs/titles.md`**（`npm run titles` で再生成）。料理名検索は **カタカナ・ひらがな・ハングル** のどれでも当たります（`web/src/fold.js`）。

## 真正性フィルタと伝統度

次を含む料理は除外します（`pipeline/lib/authenticity.mjs`、理由は `build/excluded-report.md`）: 초간단・간단・간편・자취・전자레인지・에어프라이어・다이어트・저칼로리・대체・대신・퓨전・응용・백종원식・밀키트、日本語の時短・簡単・レンジ・エアフライヤー・ダイエット・代用・アレンジ。

- **誤除外の防止**: 「간단」「대신」「쉬운」は **タイトルだけ**に適用。導入文・工程の「간단히」や「대신 국물」は対象外。`대체(?!로)` で「대체로」を除き、**대추・대구・대게・간장** は部分一致で除外されない。`notes_alt`（代替メモ）は走査しない。テスト（`tests/filter.test.mjs`）が保証。
- **伝統度 1〜5**: 基点 1 + 具体的な地域（`national` は 0）+ 公的・資料系出典 + 伝統の指標語 + 必須食材 10 以内 − 変形の指標語 + 無形文化財などの法的位置づけ。明示の `authenticity_score` があればそれを優先（ヒューリスティック値も記録）。

## 画像

- R2 バケット `italian-recipe`（イタリア・中華と**共有**）、公開 URL `https://pub-620dfbea37484e3db86c6b716f7f07d8.r2.dev`。**キーはすべて `korean/` で始める**（`korean/recipes/`・`korean/ingredients/`・`korean/fallbacks/`）。
- アップローダ（`media/upload-r2.mjs`）は `korean/` 以外のキーを **拒否（終了コード 3）**、**削除操作を持たず**、**既定は dry-run**（`--live` で初めて実アップロード。`--wrangler --bucket italian-recipe` も可）。
- 料理 720×540、食材 192×192、区分別フォールバック。画像がなければ `korean/fallbacks/<区分>.webp` → `korean/fallbacks/recipe.webp` の順に表示。サンプルのプレースホルダは 조각보 調の自作 SVG から生成。

## 収集手順（実施は次段階。`docs/pre-live-checklist.md`）

1. `collector/seeds.txt`: 実在確認済みの韓国語レシピ URL（有効 60 件・47 皿）。確認結果と保留理由は `docs/seed-status.md`。
2. NordVPN（NordLynx）の **韓国** サーバで Docker 内 gluetun を使う。`eval "$(node collector/fetch-nord-kr-peer.mjs --export)"` で公開 API から**実行時に**生きている KR ピアを取得（鍵は含まない）。
3. 収集器は **出口国が KR でなければ 1 リクエストもせず中止**。robots.txt を尊重し、**robots 禁止・403・429・ログイン壁・キャプチャは回避せず**スキップして `raw/skip-log.jsonl` に理由を記録（キャプチャは解かない）。取得済み URL は再取得しない。
4. `raw/`（HTML・テキスト・メタ・元画像）→ 人手で `data/collected/` に精査済みレコード（日本語訳・地域・根拠つき）を作る → `bash scripts/run-all.sh`。

> **注意**: `pipeline/lib/extract-sites.mjs` のサイト別セレクタ（10000recipe / encykorea / rda）は**実ページで未検証**です（合成フィクスチャでのみテスト）。KR 出口での初回収集後に必ず確認してください。

## 配信と PWA

- `scripts/serve-local.sh` は **127.0.0.1:8092 にのみ** バインドします（0.0.0.0 は拒否）。tailnet への公開は利用者側で `tailscale serve --bg --https=<port> http://127.0.0.1:8092`。このリポジトリは `tailscale` を呼びません。
- PWA: 名前「韓国料理辞典」、`lang: ja`、`start_url`/`scope` は `/`、standalone。アイコンは 조각보 の自作（192/512 any + maskable、apple-touch 180、favicon。`npm run pwa:icons` で再生成）。
- Service Worker はビルドごとにバージョン付けし旧キャッシュを削除。アプリ殻とデータはオフライン可。R2 画像は実行時に cache-first（上限 400）。中華版で起きた画像破損への対策（opaque 応答を許容・put/trim の失敗を無視・削除の直列化・上限 > 一覧の画像数・`mode:'cors'` を使わない）を踏襲し、`tests/pwa.test.mjs` と `npm run pwa:check`（別オリジンの画像を SW 有効のまま表示）で検証。

## Docker の後始末

`bash scripts/cleanup-docker.sh`（既定は dry-run、`--apply` で実行）は **このプロジェクト（`korean-recipes`）のコンテナ・ネットワーク・ボリューム・イメージだけ**を名前とラベルで指定して削除します。`prune` は使わず、`qmcgaw/gluetun` や他プロジェクトには触れません。

## テスト

`npm test`（`tests/*.test.mjs`）: フィルタ（誤除外ガード含む）・パイプライン（冪等 JSON・地域表・検証）・収集器（dry-run・冪等・403/429・robots・キャプチャ・KR 判定・ピア選択）・サイト抽出器・料理名検索・Web 検索ロジック・メディアとアップローダの安全性・PWA（manifest・SW の画像挙動・配信ヘッダ）・運用（cleanup の範囲・ループバック配信・シード集計）。

## デザイン

`DESIGN.md`（조각보 ＝ 韓国の端切れ布の風呂敷という世界観、配色表、品質基準）、`PRODUCT.md`（目的と利用者）。
