#!/usr/bin/env bash
# Optional: live words for dictation in English. A streaming model shows your words while you talk, sooner and for
# less work than guessing the sentence again and again. The engine you chose still writes the final text.
# Downloads a 729 MB model and a 70 MB engine into ~/opt/live-words. Run it as the user Nimbus runs as, then restart Nimbus.
# Undo: delete ~/opt/live-words.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="${NIMBUS_LIVE_DIR:-$HOME/opt/live-words}"
# NVIDIA's Nemotron Speech Streaming (NVIDIA Open Model License), converted for transcribe.cpp (MIT).
MODEL="$DIR/nemotron-speech-streaming-en-0.6b-Q8_0.gguf"
SHA=90d8c89714cd31efc88be62a40c6b2bea57e0cc2063af1ffe2c28f1a228ca110
command -v npm >/dev/null || { echo "npm is needed to install the engine"; exit 1; }
mkdir -p "$DIR"
cp "$HERE/live-words/package.json" "$HERE/live-words/package-lock.json" "$DIR/"
echo "Installing the engine…"
(cd "$DIR" && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error) # the lock file pins every version and its checksum

good() { [ -f "$1" ] && echo "$SHA  $1" | sha256sum -c --status; }
if ! good "$MODEL"; then
  echo "Downloading the speech model (729 MB)…"
  curl -fsSL -o "$MODEL.part" https://huggingface.co/handy-computer/nemotron-speech-streaming-en-0.6b-gguf/resolve/7d9b719206789e4068d87c6398262ab4dfd4e45d/nemotron-speech-streaming-en-0.6b-Q8_0.gguf
  good "$MODEL.part" || { rm -f "$MODEL.part"; echo "The download is damaged or has changed. The model was not installed."; exit 1; }
  mv "$MODEL.part" "$MODEL"
fi
echo "Live words are ready. Restart Nimbus, then see Settings → Dictation."
