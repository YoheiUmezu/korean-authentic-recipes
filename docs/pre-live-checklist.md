# 実収集の前に（pre-live checklist）

stage 1 では **何も実行していません**（Docker ビルド/実行、VPN 接続、R2 アップロード、`tailscale serve` の変更、実収集）。次段階の手順と確認事項:

## 1. 事前確認
- [ ] `bash scripts/run-all.sh` が通る（検証エラー 0・JSON 冪等）。
- [ ] `docs/seed-status.md` の **KR 出口で再確認**: `koreanfood.rda.go.kr` の 4 URL（国外から TLS 検証エラー）と、その `robots.txt`（未確認）。
- [ ] 保留（held）URL を KR 出口で本文確認し、戻すか判断する。
- [ ] サイト別セレクタ（`pipeline/lib/extract-sites.mjs`）は未検証。初回収集の HTML で確認し、必要なら修正してテストを更新。

## 2. VPN（韓国）
1. NordVPN の WireGuard（NordLynx）秘密鍵を **シェル環境**に設定（`collector/.env` を使う場合も gitignore 済み。リポジトリは鍵を読まず・表示しない）。
2. 生きている KR ピアを取得: `eval "$(node collector/fetch-nord-kr-peer.mjs --export)"`（公開情報のみ）。
3. ホスト NordVPN 方式（a）か gluetun 方式（b）かを選ぶ。Tailscale に影響しないこと（b 推奨）を確認。

## 3. 少数での試走
```bash
COLLECT_LIMIT=3 docker compose -f collector/docker-compose.yml --profile gluetun up --abort-on-container-exit collector-gluetun
docker compose -f collector/docker-compose.yml --profile gluetun down
```
- 出口国が KR でなければ収集器は 1 リクエストもせず中止する（`collector/src/vpn-check.mjs`）。
- `raw/skip-log.jsonl` を確認（robots 禁止・403/429・キャプチャ・ログイン壁は回避せずスキップされ、理由が残る）。403/429/キャプチャが出たホストはその回の残りを止める。
- 問題なければ `COLLECT_LIMIT` を外して全件。収集後は VPN コンテナを止め、`node collector/src/post-collect.mjs`。

## 4. データ化
`raw/` → 人手で `data/collected/*.json`（日本語訳・`province`・`region_basis`・`source_kind` を埋める。由来が確かでない料理は `national`）→ `bash scripts/run-all.sh`。フィルタが除外した料理は `build/excluded-report.md` で確認。

## 5. 画像（R2）
- 元画像は `media/originals/` に退避（gitignore）。
- **まず dry-run**: `node media/upload-r2.mjs --dry-run`（既定。ネットワークなし）。キーがすべて `korean/` であることを確認。
- 実行: `R2_*` を環境に設定して `node media/upload-r2.mjs --live`、または `--wrangler --bucket italian-recipe`。バケットはイタリア・中華と共有。**削除操作はない**。

## 6. 配信
`bash scripts/serve-local.sh` が `127.0.0.1:8092` で配信。tailnet 公開は利用者が行う: `tailscale serve --bg --https=<port> http://127.0.0.1:8092`（既存の serve 設定との衝突を確認してから）。

## 7. 後始末
`bash scripts/cleanup-docker.sh`（dry-run）→ `--apply`。`qmcgaw/gluetun` は消えない。
