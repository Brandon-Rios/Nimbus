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
STAGE=$(mktemp -d)
mkdir -p "$STAGE/node" "$STAGE/server"
unzip -q -j "$NODE_ZIP" "node-v$NODE_VER-win-x64/node.exe" -d "$STAGE/node"
(cd .. && git ls-files -z -- '*.js' '*.mjs' '*.py' '*.json' public bin ':!desktop' ':!test' ':!deploy' ':!android' ':!public/NimbusSetup*' ':!public/nimbus.apk' ':!public/nimbus-apk.json') \
  | (cd .. && xargs -0 -I{} cp --parents {} "$STAGE/server/")
rm -f solo.zip && (cd "$STAGE" && zip -q -r "$OLDPWD/solo.zip" node server)
rm -rf "$STAGE"
"$DOTNET_ROOT/dotnet" publish -c Release -o out -nowarn:MSB3277 -p:Version="$VER"
cp out/Nimbus.exe ../public/NimbusSetup.exe.tmp
mv ../public/NimbusSetup.exe.tmp ../public/NimbusSetup.exe
SHA=$(sha256sum ../public/NimbusSetup.exe | cut -d' ' -f1)
SIZE=$(stat -c %s ../public/NimbusSetup.exe)
printf '{"version":"%s","sha256":"%s","size":%s}\n' "$VER" "$SHA" "$SIZE" > ../public/NimbusSetup.json
echo "Built public/NimbusSetup.exe $VER"
