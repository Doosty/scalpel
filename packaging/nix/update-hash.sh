#!/usr/bin/env bash
# Regenerate npmDepsHash in package.nix from the current package-lock.json.
# Usage: ./packaging/nix/update-hash.sh   (run from repo root or this dir)
set -euo pipefail

cd "$(dirname "$0")"
PKG=package.nix
BACKUP=$(mktemp)
trap 'cp "$BACKUP" "$PKG"; rm -f "$BACKUP"' EXIT

cp "$PKG" "$BACKUP"

# 1. Force a hash mismatch so Nix tells us the correct hash.
sed -i 's/npmDepsHash = "sha256-[^"]*"/npmDepsHash = lib.fakeHash/' "$PKG"

echo "Building to discover the correct npmDepsHash..."
set +e
output=$(nix-build . 2>&1)
status=$?
set -e
if [ "$status" -eq 0 ]; then
  echo "Build unexpectedly succeeded; no new hash to read." >&2
  exit 1
fi

got=$(printf '%s\n' "$output" | grep -oE 'got:[[:space:]]*sha256-[A-Za-z0-9+/=]+' | head -1 | sed -E 's/got:[[:space:]]*//')
if [ -z "$got" ]; then
  echo "Could not extract 'got: sha256-...' from the build output." >&2
  echo "$output" | tail -20 >&2
  exit 1
fi

# 2. Write the discovered hash back. Base64 hashes contain `/`, so use `|` as
# the sed delimiter instead of the default `/`.
sed -i "s|npmDepsHash = lib.fakeHash|npmDepsHash = \"$got\"|" "$PKG"
trap - EXIT
rm -f "$BACKUP"

echo "Updated npmDepsHash -> $got"