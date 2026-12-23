#!/usr/bin/env bash
# normalize → SQLite upsert & integrity check → JSON export → WebP placeholders → tests → web build
# (+ screenshots with --screenshots). Local only: no VPN, no scraping, no R2 upload, no docker.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
SHOTS=0; [[ "${1:-}" == "--screenshots" ]] && SHOTS=1
step() { printf '\n\033[1m== %s ==\033[0m\n' "$1"; }
# Source selection: data/collected (curated, gitignored) wins whenever it holds *.json; otherwise the committed sample data/source.
# The pipeline itself refuses to export the sample over web/public/data while data/collected exists.
if compgen -G "data/collected/*.json" > /dev/null; then SRC=data/collected; else SRC=data/source; fi
echo "source: $SRC"
step "1-3/6 normalize → SQLite + integrity check → JSON export"
node pipeline/cli.mjs all --source "$SRC"
step "4/6 WebP generation (sample placeholders under korean/)"
node media/generate.mjs
step "5/6 tests"
npm test --silent
step "6/6 web production build"
npx vite build web
test -s web/dist/data/recipes.json && test -s web/dist/data/ingredients.json && test -f web/dist/media/korean/fallbacks/recipe.webp
echo "dist contains data/*.json and media/korean/**: OK"
if (( SHOTS )); then step "screenshots"; node scripts/screenshots.mjs; fi
echo; echo "✔ all steps passed"
