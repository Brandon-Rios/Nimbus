#!/usr/bin/env bash
# Put the signed Android app where a Nimbus server offers it: packaging/fetch-android.sh <public folder>
# Phones download it from there and check there for updates. An app you built and signed yourself is left alone.
set -euo pipefail
dest=${1:?usage: fetch-android.sh <public folder>}
. "$(dirname "$0")/android.env"
info=$dest/nimbus-apk.json
if [ -f "$info" ] && ! grep -q '"source":"release"' "$info"; then echo "Keeping your own Android app"; exit 0; fi
if [ -f "$info" ] && grep -q "$APK_SHA256" "$info" && [ -f "$dest/nimbus.apk" ]; then exit 0; fi
tmp=$(mktemp "$dest/.nimbus-apk.XXXXXX"); trap 'rm -f "$tmp"' EXIT
curl -fsSL -o "$tmp" "$APK_URL"
echo "$APK_SHA256  $tmp" | sha256sum -c --quiet
chmod 644 "$tmp"; mv -f "$tmp" "$dest/nimbus.apk"
printf '{"versionCode":%s,"versionName":"%s","sha256":"%s","source":"release"}\n' "$APK_VERSION_CODE" "$APK_VERSION_NAME" "$APK_SHA256" > "$info"
