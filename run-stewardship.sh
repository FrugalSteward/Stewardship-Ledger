#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

PORT="${STEWARDSHIP_PORT:-3411}"
while ss -ltn 2>/dev/null | grep -q ":${PORT} " || lsof -i ":${PORT}" >/dev/null 2>&1; do
  PORT=$((PORT + 1))
done

export NODE_ENV=production
export PORT="$PORT"
export HOST="127.0.0.1"

npx tsx server.ts >/tmp/stewardship-ledger.log 2>&1 &
SERVER_PID=$!

cleanup() {
  if kill -0 "$SERVER_PID" 2>/dev/null; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

URL="http://127.0.0.1:${PORT}"

# Wait up to 15 seconds for server readiness
for _ in $(seq 1 60); do
  if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

# Open in a dedicated desktop app window when a Chromium-based browser is installed
if command -v google-chrome >/dev/null 2>&1; then
  google-chrome --app="$URL" --class="StewardshipLedger" --new-window
elif command -v chromium >/dev/null 2>&1; then
  chromium --app="$URL" --class="StewardshipLedger" --new-window
elif command -v chromium-browser >/dev/null 2>&1; then
  chromium-browser --app="$URL" --class="StewardshipLedger" --new-window
elif command -v brave-browser >/dev/null 2>&1; then
  brave-browser --app="$URL" --class="StewardshipLedger" --new-window
elif command -v microsoft-edge >/dev/null 2>&1; then
  microsoft-edge --app="$URL" --class="StewardshipLedger" --new-window
else
  xdg-open "$URL"
  echo "Stewardship Ledger is running at $URL (press Ctrl+C to close and release database lock)."
  wait "$SERVER_PID"
fi
