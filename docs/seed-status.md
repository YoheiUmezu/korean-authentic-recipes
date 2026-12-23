# 収集シードの確認結果（collector/seeds.txt）

確認日: 2026-12-23。方法は **WebSearch で URL を見つける → `curl -s -o /dev/null -w '%{http_code}'`（ステータスのみ）→ `robots.txt` の確認** まで。ページ本文は保存していない（材料と工程の有無は検索結果の抜粋での判定）。URL は検索結果に出たものだけで、推測で組み立てていない。確認時の出口は日本（韓国外）。収集時は KR 出口に限る。

集計は `node scripts/check-seeds.mjs`（`seeds.txt` の `# region=… dish=…` 注記から数える）。テスト（`tests/ops.test.mjs`）がこの表の数字と照合する。

## 地域別件数（valid = 有効 / blocked = ブロック / held = 保留）

| region | 地域 | valid（有効） | blocked（ブロック） | held（保留・コメントアウト） |
| --- | --- | ---: | ---: | ---: |
| seoul-gyeonggi | ソウル・京畿 | 6 | 0 | 3 |
| gangwon | 江原 | 11 | 0 | 1 |
| chungcheong | 忠清 | 6 | 0 | 2 |
| jeolla | 全羅 | 9 | 0 | 1 |
| gyeongsang | 慶尚 | 13 | 0 | 4 |
| jeju | 済州 | 7 | 0 | 2 |
| national | 全国・由来不特定 | 6 | 0 | 1 |
| north-origin | 北部由来（開城） | 2 | 0 | 2 |
| **合計** | | **60**（47 皿） | **0** | 16 |

- 有効 60 件の内訳（ドメイン別）: `www.10000recipe.com` 49 ／ `encykorea.aks.ac.kr` 7 ／ `koreanfood.rda.go.kr` 4。
- **blocked は 0 件**: 確認できた範囲で robots 禁止・HTTP 403/429・ログイン壁・キャプチャはなかった（`curl` が 200 を返した URL は 56 件、残り 4 件は下記の TLS エラー）。実際の収集では収集器が毎回 robots.txt とステータスを判定し、ブロックされた URL は回避せず `raw/skip-log.jsonl` に理由を残してスキップする。
- held は「ブロック」ではなく、**材料の分量が確認できない／伝統的な手順か要確認／地域の根拠が弱い** ため seeds でコメントアウトしたもの（`seeds.txt` 末尾に理由付き）。KR 出口で本文を確認してから戻すか判断する。
- 公的・伝統系（`tier=reference`）は 11 件（encykorea 7・農村振興庁 4）。残りは 만개의레시피の一般投稿。農村振興庁・自治体・韓食振興院・韓国観光公社のレシピページは、検索エンジン経由では実在を確認できたものが農村振興庁の 4 件のみだった（`hansik.or.kr` は検索に出たが対象料理のレシピページがなく不採用、`visitkorea.or.kr` は観光記事のみで材料・工程がなく不採用）。

## robots.txt（確認時点）

| ホスト | 禁止パス（User-agent: *） | 判定 |
| --- | --- | --- |
| www.10000recipe.com | `/admin/` `/app/` `/static/`（`dotbot` は全面禁止だが対象外） | シード URL（`/recipe/<番号>`）は許可 |
| encykorea.aks.ac.kr | 検索系パスのみ | シード URL（`/Article/…` `/Contents/Item/…`）は許可 |
| koreanfood.rda.go.kr | 韓国外から取得できず（http で 302 のみ） | **不明 → KR 出口で再確認**。収集器は取得できなければ「許可」ではなく制限なし扱い（空の robots）になるため、実行前に手動確認すること |

## KR 出口で再確認する URL

`koreanfood.rda.go.kr`（農村振興庁・農食品올바로）の 4 件は、韓国外からは **TLS 証明書の検証エラー（curl exit 60）** でステータスを取得できなかった（`-k` で検証を無効にする回避はしていない）。検索結果上は実在（향토음식の詳細ページ・김치ページ）。本文に材料と工程があることも検索抜粋で確認済み。

| 地域 | 料理 | URL |
| --- | --- | --- |
| chungcheong | 어죽 | `https://koreanfood.rda.go.kr/kfi/tfSrch08/view?menuId=PS03520&tfcode=89701` |
| jeolla | 순두부찌개(전북) | `https://koreanfood.rda.go.kr/kfi/tfSrch08/view?menuId=PS03520&tfcode=91881` |
| gyeongsang | 갱죽 | `https://koreanfood.rda.go.kr/kfi/tfSrch08/view?menuId=PS03520&tfcode=90969` |
| national | 배추김치 | `https://koreanfood.rda.go.kr/kfi/kimchi/kimchi_01` |

## 保留（held）の一覧と理由

| 地域 | 料理 | URL | 理由 |
| --- | --- | --- | --- |
| seoul-gyeonggi | 신선로 | 10000recipe/112794 | タイトルしか確認できず、材料・工程の有無が不明 |
| seoul-gyeonggi | 탕평채 | encykorea/E0058859 | 百科事典の解説中心で分量がない |
| seoul-gyeonggi | 궁중떡볶이（予備） | 10000recipe/6942636 | 簡略アレンジでないか要確認（採用側は 6885696） |
| gangwon | 오징어순대 | encykorea/E0038558 | 解説中心で分量がない（10000recipe/6847963 を採用） |
| chungcheong | 다슬기수제비 | 10000recipe/6986488 | 地域の根拠が弱い（경기・충청・경상で作られる） |
| chungcheong | 호박범벅 | encykorea/E0022570 | 分量なし・地域の根拠が弱い |
| jeolla | 전주콩나물국밥 | encykorea/E0080033 | 解説中心で分量がない（10000recipe/6945482 を採用） |
| gyeongsang | 따로국밥 | encykorea/E0017168 | 解説中心で分量がない |
| gyeongsang | 헛제삿밥 | encykorea/E0076622 | 膳の紹介が中心でレシピ本文がない |
| gyeongsang | 진주비빔밥 | encykorea/E0054898 | 分量なし |
| gyeongsang | 부산 어묵탕 | 10000recipe/6849278 | 伝統的な手順か要確認 |
| jeju | 고기국수 | encykorea/E0080060 | 内容未確認（10000recipe/6935355 を採用） |
| jeju | 제주 해물뚝배기 | 10000recipe/6968125 | 伝統的な手順か要確認 |
| national | 김치 담그기 | encykorea/E0076960 | 分量なし |
| north-origin | 보쌈김치・조랭이떡국（開城）の百科事典版 | encykorea/E0023454, E0051699 | 分量なし（10000recipe 版を採用） |

（上表の held 16 は地域別の列と対応。`seeds.txt` には同じ料理の「予備 URL」も別にコメントアウトしてあり、主 URL が取れなかったときの差し替え用）

## 見つからなかった料理

구절판、개성 편수、홍어삼합そのもの、따로국밥のレシピ本文、포항 물회、갈치조림、안동 헛제삿밥のレシピ本文は、材料と工程の両方があるページを実在確認できなかったため、水増しせず空けてある。

## 地域の割り当てに関する注記

- 開城由来の 보쌈김치・조랭이떡국は、`north-origin`（北部由来）として採録する（README「地域区分」）。シード調査時に京畿へ入れられていたものを修正した。
- 全国共通の定番（불고기・된장찌개・배추김치・갈비찜・미역국・도토리묵）は、由来地域を特定できる出典がないため `national`。
- 地域は **採録時に出典が地域名物・향토음식として扱っていること** を根拠に確定する（`region_basis` に記録）。このシード表の region は目安。
