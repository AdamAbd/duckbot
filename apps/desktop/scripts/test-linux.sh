#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

echo "==> 1/6: vp check apps/desktop"
vp check apps/desktop

echo "==> 2/6: vp test run apps/desktop"
vp test run apps/desktop

echo "==> 3/6: cargo test (apps/desktop/src-tauri)"
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml

echo "==> 4/6: vp run desktop#build"
vp run desktop#build

echo "==> 5/6: cargo build (apps/desktop/src-tauri)"
cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml

echo "==> 6/6: vp run desktop#e2e:linux"
vp run desktop#e2e:linux
