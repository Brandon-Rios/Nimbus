#!/bin/sh
# Builds Nimbus for Windows (desktop/out/Nimbus.exe, one self-contained file) and puts it at public/NimbusSetup.exe,
# with public/NimbusSetup.json (version + sha256) that installed apps check to update themselves.
# Version = 1.0.<commit count>, so every committed change gets a newer number. Needs the .NET 10 SDK (~/opt/dotnet).
set -e
cd "$(dirname "$0")"
export DOTNET_ROOT="${DOTNET_ROOT:-$HOME/opt/dotnet}" DOTNET_CLI_TELEMETRY_OPTOUT=1
VER="1.0.$(git rev-list --count HEAD)"
# solo.zip: the Node runtime (Windows x64) and the Nimbus server files, embedded in the app so a solo PC needs no server.
NODE_VER="${NODE_VER:-22.23.5}"
NODE_ZIP="$HOME/opt/node-win/node-v$NODE_VER-win-x64.zip"
mkdir -p "$(dirname "$NODE_ZIP")"
[ -f "$NODE_ZIP" ] || curl -fsSL -o "$NODE_ZIP" "https://nodejs.org/dist/v$NODE_VER/node-v$NODE_VER-win-x64.zip"
if [ "$NODE_VER" = 22.23.5 ]; then echo "4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3  $NODE_ZIP" | sha256sum -c --quiet; fi
STAGE=$(mktemp -d)
mkdir -p "$STAGE/node" "$STAGE/server"
unzip -q -j "$NODE_ZIP" "node-v$NODE_VER-win-x64/node.exe" -d "$STAGE/node"
(cd .. && git ls-files -z -- '*.js' '*.mjs' '*.py' '*.json' public bin docs/guide deploy/pc deploy/computer hooks ':!desktop' ':!test' ':!android' ':!public/NimbusSetup*' ':!public/nimbus.apk' ':!public/nimbus-apk.json') \
  | (cd .. && xargs -0 -I{} cp --parents {} "$STAGE/server/")
# Release builds know their version and bring the signed Android app, for phones that connect to this PC in Server mode.
if [ -n "${NIMBUS_RELEASE:-}" ]; then
  printf '{"version":"%s"}\n' "${NIMBUS_RELEASE#v}" > "$STAGE/server/release.json"
  bash ../packaging/fetch-android.sh "$STAGE/server/public"
fi
rm -f solo.zip && (cd "$STAGE" && zip -q -r "$OLDPWD/solo.zip" node server)
rm -rf "$STAGE"
"$DOTNET_ROOT/dotnet" publish -c Release -o out -nowarn:MSB3277 -p:Version="$VER"
DEST="${NIMBUS_OUTPUT_DIR:-../public}"
mkdir -p "$DEST"
cp out/Nimbus.exe "$DEST"/NimbusSetup.exe.tmp
mv "$DEST"/NimbusSetup.exe.tmp "$DEST"/NimbusSetup.exe
SHA=$(sha256sum "$DEST"/NimbusSetup.exe | cut -d' ' -f1)
SIZE=$(stat -c %s "$DEST"/NimbusSetup.exe)
printf '{"version":"%s","sha256":"%s","size":%s}\n' "$VER" "$SHA" "$SIZE" > "$DEST"/NimbusSetup.json
echo "Built public/NimbusSetup.exe $VER"
