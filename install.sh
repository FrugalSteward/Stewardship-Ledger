#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

if [ "$(uname -s)" = "Darwin" ]; then
  chmod +x "$APP_DIR/install-mac.sh"
  exec "$APP_DIR/install-mac.sh"
fi

echo "=== Installing Stewardship Ledger for Linux Mint / Ubuntu ==="

# 1. Ensure Node.js 20+ and build tools are available
install_node() {
  echo "Installing Node.js 20 LTS and build dependencies via apt..."
  sudo apt-get update
  sudo apt-get install -y curl ca-certificates gnupg build-essential python3
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
}

if ! command -v node >/dev/null 2>&1; then
  install_node
else
  NODE_MAJOR="$(node -v | sed 's/v//' | cut -d. -f1)"
  if [ "$NODE_MAJOR" -lt 18 ]; then
    echo "Detected Node.js $(node -v). Upgrading to Node.js 20 LTS..."
    install_node
  fi
fi

if ! command -v make >/dev/null 2>&1 || ! command -v g++ >/dev/null 2>&1; then
  echo "Installing C++ build tools needed for SQLite..."
  sudo apt-get update
  sudo apt-get install -y build-essential python3
fi

# 2. Install packages and compile frontend assets
echo "Installing application packages..."
npm install

echo "Building application..."
npm run build

# 3. Create local data directory and set script permissions
mkdir -p "$APP_DIR/data"
chmod +x "$APP_DIR/run-stewardship.sh"

# 4. Install Desktop & Applications Menu Entry
APPLICATIONS_DIR="${HOME}/.local/share/applications"
mkdir -p "$APPLICATIONS_DIR"

DESKTOP_FILE="${APPLICATIONS_DIR}/stewardship-ledger.desktop"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Stewardship Ledger
Comment=Church Offering Counting, Donors, and IRS Year-End Statements
Exec=${APP_DIR}/run-stewardship.sh
Icon=${APP_DIR}/assets/stewardship-ledger.svg
Terminal=false
Categories=Office;Finance;
StartupWMClass=StewardshipLedger
EOF

chmod +x "$DESKTOP_FILE"

if [ -d "${HOME}/Desktop" ]; then
  cp "$DESKTOP_FILE" "${HOME}/Desktop/stewardship-ledger.desktop"
  chmod +x "${HOME}/Desktop/stewardship-ledger.desktop"
  if command -v gio >/dev/null 2>&1; then
    gio set "${HOME}/Desktop/stewardship-ledger.desktop" metadata::trusted true 2>/dev/null || true
  fi
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPLICATIONS_DIR" 2>/dev/null || true
fi

echo ""
echo "Installation complete!"
echo "You can now launch 'Stewardship Ledger' from your Office menu, your Desktop shortcut, or by running:"
echo "  ./run-stewardship.sh"
