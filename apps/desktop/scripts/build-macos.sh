#!/bin/sh
set -eu

# CI and other Macs keep the signing settings from Tauri.
if [ -n "${CI:-}" ] || [ -n "${APPLE_SIGNING_IDENTITY:-}" ] || [ ! -f signing-identity.local ]; then
  exec tauri build --bundles app "$@"
fi

identity=$(cat signing-identity.local)
if ! printf '%s\n' "$identity" | grep -Eq '^[0-9A-Fa-f]{40}$' || [ "${#identity}" -ne 40 ]; then
  echo "Invalid certificate fingerprint in signing-identity.local" >&2
  exit 1
fi

exec tauri build --bundles app --config "{\"bundle\":{\"macOS\":{\"signingIdentity\":\"$identity\"}}}" "$@"
