#!/usr/bin/env bash
set -euo pipefail

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This script is for macOS. On Linux Mint or Ubuntu, run ./install.sh instead."
  exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"

echo "=== Installing Stewardship Ledger for macOS ==="

# 1. Check Xcode Command Line Tools (needed if native SQLite bindings compile)
if ! xcode-select -p >/dev/null 2>&1; then
  echo "Xcode Command Line Tools are recommended for native packages."
  echo "If installation prompts for developer tools, please allow it, or run: xcode-select --install"
fi

# 2. Ensure Node.js 18+ is installed
ensure_node() {
  if command -v brew >/dev/null 2>&1; then
    echo "Installing Node.js LTS via Homebrew..."
    brew install node@20 || brew install node
    export PATH="/opt/homebrew/opt/node@20/bin:/usr/local/opt/node@20/bin:${PATH}"
  else
    echo "Node.js 18+ is required, and Homebrew was not found."
    echo "Install Homebrew from https://brew.sh or download Node.js LTS from https://nodejs.org, then re-run ./install-mac.sh."
    exit 1
  fi
}

if ! command -v node >/dev/null 2>&1; then
  ensure_node
else
  NODE_MAJOR="$(node -v | sed 's/v//' | cut -d. -f1)"
  if [ "$NODE_MAJOR" -lt 18 ]; then
    echo "Detected Node.js $(node -v). Installing Node.js 20 LTS..."
    ensure_node
  fi
fi

# 3. Install packages and build frontend
echo "Installing application packages..."
npm install

echo "Building application..."
npm run build

mkdir -p "$APP_DIR/data"
chmod +x "$APP_DIR/run-stewardship.sh"

# 4. Build macOS .app bundle in Applications
if [ -w "/Applications" ]; then
  TARGET_APPLICATIONS="/Applications"
else
  TARGET_APPLICATIONS="${HOME}/Applications"
fi
mkdir -p "$TARGET_APPLICATIONS"

APP_BUNDLE="${TARGET_APPLICATIONS}/Stewardship Ledger.app"
rm -rf "$APP_BUNDLE"
mkdir -p "${APP_BUNDLE}/Contents/MacOS" "${APP_BUNDLE}/Contents/Resources"

cat > "${APP_BUNDLE}/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Stewardship Ledger</string>
  <key>CFBundleExecutable</key>
  <string>StewardshipLedger</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>org.stewardshipledger.app</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Stewardship Ledger</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

cat > "${APP_BUNDLE}/Contents/MacOS/StewardshipLedger" <<EOF
#!/usr/bin/env bash
exec "${APP_DIR}/run-stewardship.sh"
EOF
chmod +x "${APP_BUNDLE}/Contents/MacOS/StewardshipLedger"

# 5. Convert PNG icon into native macOS AppIcon.icns using built-in sips & iconutil
PNG_SOURCE="${APP_DIR}/assets/stewardship-ledger.png"
if [ -f "$PNG_SOURCE" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET_DIR="$(mktemp -d)/AppIcon.iconset"
  mkdir -p "$ICONSET_DIR"
  sips -z 16 16     "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_16x16.png"      >/dev/null
  sips -z 32 32     "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_16x16@2x.png"   >/dev/null
  sips -z 32 32     "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_32x32.png"      >/dev/null
  sips -z 64 64     "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_32x32@2x.png"   >/dev/null
  sips -z 128 128   "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_128x128.png"    >/dev/null
  sips -z 256 256   "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_128x128@2x.png" >/dev/null
  sips -z 256 256   "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_256x256.png"    >/dev/null
  sips -z 512 512   "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_256x256@2x.png" >/dev/null
  sips -z 512 512   "$PNG_SOURCE" --out "${ICONSET_DIR}/icon_512x512.png"    >/dev/null
  cp "$PNG_SOURCE" "${ICONSET_DIR}/icon_512x512@2x.png"
  iconutil -c icns "$ICONSET_DIR" -o "${APP_BUNDLE}/Contents/Resources/AppIcon.icns" 2>/dev/null || true
  rm -rf "$(dirname "$ICONSET_DIR")"
fi

# Stop any stuck session from an earlier install and refresh LaunchServices cache
pkill -TERM -f "${APP_DIR}/run-stewardship.sh" 2>/dev/null || true
pkill -TERM -f "user-data-dir=${HOME}/.config/stewardship-ledger/browser-profile" 2>/dev/null || true
if [ -f "${HOME}/.config/stewardship-ledger/server.pid" ]; then
  OLD_PID="$(cat "${HOME}/.config/stewardship-ledger/server.pid" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ]; then
    kill -TERM "$OLD_PID" 2>/dev/null || true
  fi
  rm -f "${HOME}/.config/stewardship-ledger/server.pid" "${HOME}/.config/stewardship-ledger/server.port"
fi

if command -v xattr >/dev/null 2>&1; then
  xattr -dr com.apple.quarantine "$APP_BUNDLE" 2>/dev/null || true
fi
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
if [ -x "$LSREGISTER" ]; then
  "$LSREGISTER" -f "$APP_BUNDLE" >/dev/null 2>&1 || true
fi

echo ""
echo "Installation complete!"
echo "Created: ${APP_BUNDLE}"
echo "You can now open 'Stewardship Ledger' from Applications or Spotlight (Cmd+Space)."
