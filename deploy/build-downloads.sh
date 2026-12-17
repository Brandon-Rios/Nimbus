#!/usr/bin/env bash
# Publish an atomic set of native installers for explicitly approved Nimbus addresses.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD/app-downloads"
mkdir -p "$root"
stage=$(mktemp -d "$root/release.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
node --input-type=module - "$stage" "$@" <<'JS'
import fs from 'node:fs';
const [stage, ...args] = process.argv.slice(2);
const urls = args.length ? args : JSON.parse(fs.readFileSync('app-downloads/current/origins.json'));
if (!urls.length) throw Error('Provide at least one server origin');
const approved = new Set();
for (const value of urls) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.href !== url.origin + '/' || !/^[a-z0-9.:[\]-]+$/i.test(url.host))
    throw Error('Use an HTTP(S) origin without login, path, query or fragment');
  approved.add(url.origin);
}
fs.writeFileSync(stage + '/origins.json', JSON.stringify([...approved]));
fs.writeFileSync(stage + '/list', [...approved].join('\n') + '\n');
JS
build() {
  export NIMBUS_DOWNLOAD_ORIGIN="$1" NIMBUS_OUTPUT_DIR="$stage/$2"
  bash android/build.sh
  bash desktop/build.sh
}
build "" generic
i=0
while IFS= read -r origin; do
  build "$origin" "$i"
  i=$((i+1))
done < "$stage/list"
rm "$stage/list"
trap - EXIT
ln -s "$(basename "$stage")" "$stage.link"
mv -Tf "$stage.link" "$root/current"
echo "Published $stage"
