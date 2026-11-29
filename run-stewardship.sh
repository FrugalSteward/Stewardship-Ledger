#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

# Ensure Homebrew paths are available when launched from macOS Finder / .app bundle
if [ "$(uname -s)" = "Darwin" ]; then
  export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"
fi

PORT="${STEWARDSHIP_PORT:-3411}"
port_in_use() {
  local p="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -i ":${p}" >/dev/null 2>&1 && return 0
  elif command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | grep -q ":${p} " && return 0
  fi
  return 1
}

while port_in_use "$PORT"; do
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

PROFILE_DIR="${HOME}/.config/stewardship-ledger/browser-profile"
mkdir -p "$PROFILE_DIR"

if [ "$(uname -s)" = "Darwin" ]; then
  # macOS: open in dedicated Chromium app window with isolated profile so closing releases DB lock
  MAC_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  MAC_BRAVE="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
  MAC_EDGE="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
  MAC_CHROMIUM="/Applications/Chromium.app/Contents/MacOS/Chromium"

  if [ -x "$MAC_CHROME" ]; then
    "$MAC_CHROME" --app="$URL" --user-data-dir="$PROFILE_DIR" --new-window >/dev/null 2>&1
  elif [ -x "$MAC_BRAVE" ]; then
    "$MAC_BRAVE" --app="$URL" --user-data-dir="$PROFILE_DIR" --new-window >/dev/null 2>&1
  elif [ -x "$MAC_EDGE" ]; then
    "$MAC_EDGE" --app="$URL" --user-data-dir="$PROFILE_DIR" --new-window >/dev/null 2>&1
  elif [ -x "$MAC_CHROMIUM" ]; then
    "$MAC_CHROMIUM" --app="$URL" --user-data-dir="$PROFILE_DIR" --new-window >/dev/null 2>&1
  else
    # Safari fallback: open in Safari and keep a clean macOS prompt to stop & release DB lock when finished
    open -a Safari "$URL"
    if command -v osascript >/dev/null 2>&1; then
      osascript -e 'display dialog "Stewardship Ledger is running in Safari.\n\nKeep this dialog open while counting. Click Quit Stewardship Ledger when you are done to close the app and release your database lock for MEGA sync." buttons {"Quit Stewardship Ledger"} default button "Quit Stewardship Ledger" with title "Stewardship Ledger"' >/dev/null 2>&1 || true
    else
      wait "$SERVER_PID"
    fi
  fi
else
  # Linux Mint / Ubuntu
  if command -v google-chrome >/dev/null 2>&1; then
    google-chrome --app="$URL" --user-data-dir="$PROFILE_DIR" --class="StewardshipLedger" --new-window >/dev/null 2>&1
  elif command -v chromium >/dev/null 2>&1; then
    chromium --app="$URL" --user-data-dir="$PROFILE_DIR" --class="StewardshipLedger" --new-window >/dev/null 2>&1
  elif command -v chromium-browser >/dev/null 2>&1; then
    chromium-browser --app="$URL" --user-data-dir="$PROFILE_DIR" --class="StewardshipLedger" --new-window >/dev/null 2>&1
  elif command -v brave-browser >/dev/null 2>&1; then
    brave-browser --app="$URL" --user-data-dir="$PROFILE_DIR" --class="StewardshipLedger" --new-window >/dev/null 2>&1
  elif command -v microsoft-edge >/dev/null 2>&1; then
    microsoft-edge --app="$URL" --user-data-dir="$PROFILE_DIR" --class="StewardshipLedger" --new-window >/dev/null 2>&1
  else
    xdg-open "$URL"
    echo "Stewardship Ledger is running at $URL (press Ctrl+C to close and release database lock)."
    wait "$SERVER_PID"
  fi
fi
