#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

# Ensure Homebrew / Node paths are available when launched from macOS Finder / .app bundle
if [ "$(uname -s)" = "Darwin" ]; then
  export PATH="/opt/homebrew/bin:/opt/homebrew/opt/node@20/bin:/usr/local/bin:/usr/local/opt/node@20/bin:${HOME}/.volta/bin:${PATH}"
  if [ -d "${HOME}/.nvm/versions/node" ]; then
    LATEST_NVM_BIN="$(ls -d "${HOME}/.nvm/versions/node"/*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$LATEST_NVM_BIN" ]; then
      export PATH="${LATEST_NVM_BIN}:${PATH}"
    fi
  fi
  if [ -d "${HOME}/Library/Application Support/fnm/node-versions" ]; then
    LATEST_FNM_BIN="$(ls -d "${HOME}/Library/Application Support/fnm/node-versions"/*/installation/bin 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$LATEST_FNM_BIN" ]; then
      export PATH="${LATEST_FNM_BIN}:${PATH}"
    fi
  fi
fi

RUNTIME_DIR="${HOME}/.config/stewardship-ledger"
PROFILE_DIR="${RUNTIME_DIR}/browser-profile"
PID_FILE="${RUNTIME_DIR}/server.pid"
PORT_FILE="${RUNTIME_DIR}/server.port"
LOG_FILE="${RUNTIME_DIR}/server.log"
mkdir -p "$RUNTIME_DIR" "$PROFILE_DIR"

port_in_use() {
  local p="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"${p}" -sTCP:LISTEN >/dev/null 2>&1 && return 0
  elif command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | grep -q ":${p} " && return 0
  fi
  return 1
}

find_mac_chromium() {
  local candidates=(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
    "${HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "${HOME}/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
    "${HOME}/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    "${HOME}/Applications/Chromium.app/Contents/MacOS/Chromium"
  )
  for c in "${candidates[@]}"; do
    if [ -x "$c" ]; then
      printf '%s\n' "$c"
      return 0
    fi
  done
  return 1
}

run_tsx_server() {
  local local_tsx="${APP_DIR}/node_modules/.bin/tsx"
  if [ -x "$local_tsx" ]; then
    "$local_tsx" server.ts </dev/null >"$LOG_FILE" 2>&1 &
  else
    npx tsx server.ts </dev/null >"$LOG_FILE" 2>&1 &
  fi
  SERVER_PID=$!
}

if [ "$(uname -s)" = "Darwin" ]; then
  MAC_BROWSER="$(find_mac_chromium || true)"

  # 1. If Stewardship Ledger is already running and healthy, open/focus a window immediately and exit
  if [ -f "$PID_FILE" ] && [ -f "$PORT_FILE" ]; then
    EXISTING_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
    EXISTING_PORT="$(cat "$PORT_FILE" 2>/dev/null || true)"
    if [ -n "$EXISTING_PID" ] && [ -n "$EXISTING_PORT" ] && kill -0 "$EXISTING_PID" 2>/dev/null; then
      if curl -fsS "http://127.0.0.1:${EXISTING_PORT}/api/health" >/dev/null 2>&1; then
        EXISTING_URL="http://127.0.0.1:${EXISTING_PORT}"
        if [ -n "$MAC_BROWSER" ]; then
          "$MAC_BROWSER" --app="$EXISTING_URL" --user-data-dir="$PROFILE_DIR" --new-window </dev/null >/dev/null 2>&1 &
        else
          open -a Safari "$EXISTING_URL" </dev/null >/dev/null 2>&1 &
        fi
        exit 0
      fi
    fi
    rm -f "$PID_FILE" "$PORT_FILE"
  fi

  # 2. Clean up any windowless isolated browser leftover from a previous session
  if pgrep -f "user-data-dir=${PROFILE_DIR}" >/dev/null 2>&1; then
    pkill -TERM -f "user-data-dir=${PROFILE_DIR}" >/dev/null 2>&1 || true
    for _ in $(seq 1 20); do
      pgrep -f "user-data-dir=${PROFILE_DIR}" >/dev/null 2>&1 || break
      sleep 0.1
    done
  fi
  rm -f "${PROFILE_DIR}/SingletonLock" "${PROFILE_DIR}/SingletonCookie" "${PROFILE_DIR}/SingletonSocket"

  # 3. Pick a free local port and start the server with automatic window-close shutdown
  PORT="${STEWARDSHIP_PORT:-3411}"
  while port_in_use "$PORT"; do
    PORT=$((PORT + 1))
  done

  export NODE_ENV=production
  export PORT="$PORT"
  export HOST="127.0.0.1"
  export STEWARDSHIP_AUTO_EXIT=1

  run_tsx_server
  echo "$SERVER_PID" > "$PID_FILE"
  echo "$PORT" > "$PORT_FILE"

  URL="http://127.0.0.1:${PORT}"

  READY=0
  for _ in $(seq 1 60); do
    if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
      READY=1
      break
    fi
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      break
    fi
    sleep 0.25
  done

  if [ "$READY" -ne 1 ]; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    rm -f "$PID_FILE" "$PORT_FILE"
    if command -v osascript >/dev/null 2>&1; then
      osascript -e "display alert \"Stewardship Ledger failed to start\" message \"Please check ${LOG_FILE} for details.\" as critical" >/dev/null 2>&1 || true
    fi
    exit 1
  fi

  # 4. Launch dedicated app window and detach a lightweight lifecycle supervisor so .app exits immediately
  if [ -n "$MAC_BROWSER" ]; then
    "$MAC_BROWSER" --app="$URL" --user-data-dir="$PROFILE_DIR" --new-window </dev/null >/dev/null 2>&1 &
    BROWSER_PID=$!

    (
      while kill -0 "$SERVER_PID" 2>/dev/null; do
        sleep 0.5
      done
      if kill -0 "$BROWSER_PID" 2>/dev/null; then
        kill -TERM "$BROWSER_PID" 2>/dev/null || true
        for _ in $(seq 1 20); do
          kill -0 "$BROWSER_PID" 2>/dev/null || break
          sleep 0.1
        done
      fi
      if pgrep -f "user-data-dir=${PROFILE_DIR}" >/dev/null 2>&1; then
        pkill -TERM -f "user-data-dir=${PROFILE_DIR}" >/dev/null 2>&1 || true
      fi
      rm -f "$PID_FILE" "$PORT_FILE"
    ) </dev/null >/dev/null 2>&1 &
  else
    open -a Safari "$URL" </dev/null >/dev/null 2>&1 &

    (
      DIALOG_PID=""
      if command -v osascript >/dev/null 2>&1; then
        osascript -e 'display dialog "Stewardship Ledger is running in Safari.\n\nKeep this dialog open while counting. Click Quit Stewardship Ledger when you are done to close the app and release your database lock for MEGA sync." buttons {"Quit Stewardship Ledger"} default button "Quit Stewardship Ledger" with title "Stewardship Ledger"' </dev/null >/dev/null 2>&1 &
        DIALOG_PID=$!
      fi

      while kill -0 "$SERVER_PID" 2>/dev/null; do
        if [ -n "$DIALOG_PID" ] && ! kill -0 "$DIALOG_PID" 2>/dev/null; then
          kill -TERM "$SERVER_PID" 2>/dev/null || true
          break
        fi
        sleep 0.5
      done

      if [ -n "$DIALOG_PID" ] && kill -0 "$DIALOG_PID" 2>/dev/null; then
        kill -TERM "$DIALOG_PID" 2>/dev/null || true
      fi
      rm -f "$PID_FILE" "$PORT_FILE"
    ) </dev/null >/dev/null 2>&1 &
  fi

  # Brief pause so the app window starts appearing before the bundle wrapper returns
  sleep 0.4
  exit 0
fi

# Linux Mint / Ubuntu
PORT="${STEWARDSHIP_PORT:-3411}"
while port_in_use "$PORT"; do
  PORT=$((PORT + 1))
done

export NODE_ENV=production
export PORT="$PORT"
export HOST="127.0.0.1"

run_tsx_server
echo "$SERVER_PID" > "$PID_FILE"
echo "$PORT" > "$PORT_FILE"

cleanup() {
  if kill -0 "$SERVER_PID" 2>/dev/null; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -f "$PID_FILE" "$PORT_FILE"
}
trap cleanup EXIT INT TERM

URL="http://127.0.0.1:${PORT}"

for _ in $(seq 1 60); do
  if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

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
