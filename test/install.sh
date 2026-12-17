#!/usr/bin/env bash
# Exercise the installer without touching the host package manager or services.
set -euo pipefail
script="$(cd "$(dirname "$0")/.." && pwd)/install.sh"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
for manager in apt-get dnf pacman; do (
  export HOME="$temp/$manager" NIMBUS_SERVICE=no NIMBUS_OFFICE=no NIMBUS_DICTATION=no NIMBUS_EMAILS=test@example.org
  mkdir -p "$HOME/bin"
  cd "$HOME"
  touch server.js runner.js
  for tool in bash id uname git openssl head awk grep mkdir; do ln -s "$(command -v "$tool")" "bin/$tool"; done
  for tool in claude npm curl sudo "$manager" node; do
    cat > "bin/$tool" <<'MOCK'
#!/bin/bash
case "${0##*/}" in
  sudo) exec "$@" ;;
  node) [[ -f installed ]] ;;
  apt-get|dnf|pacman) echo "$@" >> packages; : > installed ;;
  *) exit 0 ;;
esac
MOCK
    chmod +x "bin/$tool"
  done
  PATH="$HOME/bin" bash "$script" --yes --solo >solo.log
  grep -q nodejs packages
  grep -q NIMBUS_HOST=127.0.0.1 solo.log
  grep -q 'NIMBUS_ALLOWED_EMAILS=test@example.org' .env
  PATH="$HOME/bin" bash "$script" --yes --server >server.log
  grep -q 8443 server.log
  NIMBUS_URL=https://example.org:8443 XDG_DATA_HOME="$HOME" bash "$script" --yes --client >/dev/null
  grep -q 'Exec=xdg-open https://example.org:8443' applications/nimbus-client.desktop
  echo "$manager mode checks passed"
); done
