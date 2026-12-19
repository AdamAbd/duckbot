#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
APK_PATH="${WASMDROID_APK_PATH:-$ROOT_DIR/apps/mobile/android/app/build/outputs/apk/release/app-release.apk}"
FORCE_BUILD=0

for arg in "$@"; do
  case "$arg" in
    --build)
      FORCE_BUILD=1
      ;;
  esac
done

cd "$ROOT_DIR"

echo "==> 1/5 Lint & format check (apps/mobile)"
vp check apps/mobile

echo "==> 2/5 Typecheck (apps/mobile + *.native.tsx)"
vp run mobile#typecheck

echo "==> 3/5 Native & mobile unit tests"
vp test run packages/ui/src/components/composer/composer.native.test.tsx apps/mobile/src/platform/config.test.ts apps/mobile/src/platform/mobile-platform.test.ts

if [[ "$FORCE_BUILD" -eq 1 || ! -f "$APK_PATH" ]]; then
  echo "==> 4/5 Build standalone arm64 APK"
  vp run mobile#apk:standalone
else
  echo "==> 4/5 Reusing existing standalone APK at $APK_PATH (pass --build to rebuild)"
fi

echo "==> 5/5 Run WasmDroid E2E verification"
WASMDROID_APK_PATH="$APK_PATH" bun apps/mobile/e2e/wasmdroid.e2e.mjs
