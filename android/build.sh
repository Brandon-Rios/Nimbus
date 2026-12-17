#!/usr/bin/env bash
# Builds the signed Nimbus Android app and publishes it at /nimbus.apk on the Nimbus server.
#   android/build.sh            (version code = number of commits touching android/)
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$HOME/opt/jdk17" ANDROID_HOME="$HOME/opt/android-sdk"
export NIMBUS_APP_VERSION_CODE=$(( 100 + $(git rev-list --count HEAD -- . 2>/dev/null || echo 0) ))
export NIMBUS_APP_VERSION_NAME="3.$((NIMBUS_APP_VERSION_CODE - 100))"
echo "sdk.dir=$ANDROID_HOME" > local.properties
"$HOME/opt/gradle/bin/gradle" --quiet assembleRelease
DEST="${NIMBUS_OUTPUT_DIR:-../public}"
mkdir -p "$DEST"
cp app/build/outputs/apk/release/app-release.apk "$DEST"/nimbus.apk.tmp
SHA=$(sha256sum "$DEST"/nimbus.apk.tmp | cut -d' ' -f1)
mv "$DEST"/nimbus.apk.tmp "$DEST"/nimbus.apk
# What the app checks for updates; written after the APK is in place, so it never announces one that isn't there yet.
printf '{"versionCode":%s,"versionName":"%s","sha256":"%s"}\n' "$NIMBUS_APP_VERSION_CODE" "$NIMBUS_APP_VERSION_NAME" "$SHA" > "$DEST"/nimbus-apk.json
echo "Built Nimbus $NIMBUS_APP_VERSION_NAME -> public/nimbus.apk"
