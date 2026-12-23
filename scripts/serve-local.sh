#!/usr/bin/env bash
# Build (optional) and serve web/dist on 127.0.0.1 ONLY — never 0.0.0.0. Default port 8092.
# Publishing to the tailnet is the operator's own step (this script never calls `tailscale`):
#   tailscale serve --bg --https=<port> http://127.0.0.1:8092     # see docs/pre-live-checklist.md
#
#   scripts/serve-local.sh [--port 8092] [--no-build] [--dry-run]
#   PORT=9000 scripts/serve-local.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST="127.0.0.1"
PORT="${PORT:-8092}"
BUILD=1
DRY=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) PORT="${2:?--port needs a value}"; shift 2 ;;
    --no-build) BUILD=0; shift ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

[[ "$PORT" =~ ^[0-9]+$ ]] && (( PORT >= 1 && PORT <= 65535 )) || { echo "error: invalid port '$PORT'" >&2; exit 2; }

if (( BUILD )); then
  echo "→ building web/dist (vite)"
  (cd "$ROOT" && npx vite build web)
fi
[[ -f "$ROOT/web/dist/index.html" ]] || { echo "error: web/dist/index.html missing; run without --no-build" >&2; exit 1; }

echo "→ serving web/dist on http://${HOST}:${PORT}/  (loopback only)"
if (( DRY )); then echo "(dry-run: not starting the server)"; exit 0; fi
exec node "$ROOT/scripts/serve-static.mjs" "$ROOT/web/dist" "$HOST" "$PORT"
