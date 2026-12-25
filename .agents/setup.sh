#!/usr/bin/env bash
set -euo pipefail

# Strip non-interactive early-return guard from ~/.bashrc so non-interactive shells load PATH exports.
sed -i '/case \$- in/,/esac/d' "$HOME/.bashrc" 2>/dev/null || true

# 1. Install Bun 1.5.0 into $HOME/.bun
export BUN_INSTALL="$HOME/.bun"
if [ ! -x "$BUN_INSTALL/bin/bun" ] || [ "$("$BUN_INSTALL/bin/bun" --version 2>/dev/null || true)" != "1.5.0" ]; then
  curl -fsSL https://bun.sh/install | BUN_INSTALL="$BUN_INSTALL" bash -s "bun-v1.5.0"
fi
export PATH="$BUN_INSTALL/bin:$PATH"

# 2. Install and activate Node 26 via nvm when available
export NVM_DIR="${NVM_DIR:-/opt/nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh"
  nvm ls 26 >/dev/null 2>&1 || nvm install 26
  nvm alias default 26 >/dev/null
  nvm use 26 >/dev/null
fi

# 3. Install Vite+ (vp) CLI
if [ ! -x "$HOME/.local/share/vite-plus/bin/vp" ]; then
  curl -fsSL https://vite.plus | bash
fi
if [ -s "$HOME/.config/vite-plus/env" ]; then
  # shellcheck source=/dev/null
  . "$HOME/.config/vite-plus/env"
fi

# 4. Persist toolchain exports idempotently in ~/.bashrc
append_if_missing() {
  local line="$1"
  grep -qxF "$line" "$HOME/.bashrc" 2>/dev/null || echo "$line" >> "$HOME/.bashrc"
}

append_if_missing 'export BUN_INSTALL="$HOME/.bun"'
append_if_missing 'export PATH="$HOME/.bun/bin:$PATH"'
append_if_missing 'export NVM_DIR="/opt/nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null'
append_if_missing 'nvm use default >/dev/null 2>&1 || true'
append_if_missing '[ -s "$HOME/.config/vite-plus/env" ] && . "$HOME/.config/vite-plus/env"'

# 5. Install monorepo dependencies and apply local D1 migrations
vp install
vp run web#db:migrate
