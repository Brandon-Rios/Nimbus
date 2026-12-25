#!/usr/bin/env bash
# Build the Linux packages: packaging/linux/build.sh <version> [output folder]
# Makes .deb and .rpm for x86_64 and arm64, and an Arch package for x86_64. Needs git, curl, tar, xz and nfpm.
# File names carry no version, so links to the latest release keep working; the package itself has it.
# Node is bundled because most distributions ship one older than the 22.13 Nimbus needs.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PKG_VERSION=${1:?usage: build.sh <version> [output folder]}; PKG_VERSION=${PKG_VERSION#v}
out=${2:-dist}; mkdir -p "$out"; out=$(cd "$out" && pwd)
NFPM=${NFPM:-nfpm}
NODE_VER=22.24.0
declare -A NODE_SHA=(
  [x64]=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2
  [arm64]=2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152
)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
build() {
  local arch=$1 node_arch=x64 rpm_arch=x86_64 tarball
  if [ "$arch" = arm64 ]; then node_arch=arm64 rpm_arch=aarch64; fi
  export PKG_ARCH=$arch STAGE=$work/$arch
  mkdir -p "$STAGE/app" "$STAGE/node"
  # Only committed files, so nothing private in the folder (.env, data/) can end up in a package.
  git archive HEAD | tar x -C "$STAGE/app"
  (cd "$STAGE/app" && rm -rf android benchmarks desktop packaging src test tools types .github .gitattributes .gitignore install.sh tsconfig*.json)
  echo "{\"version\":\"$PKG_VERSION\"}" > "$STAGE/app/release.json"
  packaging/fetch-android.sh "$STAGE/app/public"
  tarball=node-v$NODE_VER-linux-$node_arch.tar.xz
  curl -fsSL -o "$work/$tarball" "https://nodejs.org/dist/v$NODE_VER/$tarball"
  echo "${NODE_SHA[$node_arch]}  $work/$tarball" | sha256sum -c --quiet
  tar xJf "$work/$tarball" -C "$STAGE/node" --strip-components=1
  rm -rf "$STAGE/node"/{include,share,CHANGELOG.md,README.md}
  chmod -R u=rwX,go=rX "$STAGE"
  "$NFPM" package -f packaging/linux/nfpm.yaml -p deb -t "$out/nimbus_$arch.deb"
  "$NFPM" package -f packaging/linux/nfpm.yaml -p rpm -t "$out/nimbus.$rpm_arch.rpm"
  if [ "$arch" = amd64 ]; then "$NFPM" package -f packaging/linux/nfpm.yaml -p archlinux -t "$out/nimbus.x86_64.pkg.tar.zst"; fi
}
build amd64 & a=$!
build arm64 & b=$!
wait $a; wait $b
ls -l "$out"
