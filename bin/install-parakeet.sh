#!/usr/bin/env bash
# Optional: adds the Parakeet speech engine for dictation (Parakeet Ultra: faster and more accurate than Whisper small).
# Downloads a 669 MB model and builds a small helper into ~/opt/parakeet. Run it as the user Nimbus runs as, then choose
# Parakeet in Settings → Dictation. Whisper stays as it is, as the backup. Undo: choose Whisper, delete ~/opt/parakeet.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="${NIMBUS_PARAKEET_DIR:-$HOME/opt/parakeet}"
WC="${NIMBUS_WHISPER_SRC:-$HOME/opt/whisper.cpp}"
# Moondream's Parakeet Ultra (CC BY 4.0), converted for whisper.cpp. Its weights were compared with the original release.
MODEL="$DIR/ggml-parakeet-ultra-q8_0.bin"
SHA=fa28ec8c6afd9893da9829ec9f2fa908a60bc0fbebd37fd60bbd2f0953076fb2
CMAKE="$(command -v cmake || ls "$HOME"/opt/cmake*/bin/cmake 2>/dev/null | head -1 || true)"
[ -n "$CMAKE" ] || { echo "cmake is needed to build the helper"; exit 1; }
command -v g++ >/dev/null || { echo "g++ is needed to build the helper"; exit 1; }
mkdir -p "$DIR"

if [ ! -f "$WC/include/parakeet.h" ]; then # Whisper's copy is older or missing: use a separate one, so Whisper isn't touched
  WC="$DIR/src"
  [ -d "$WC" ] || git clone -q --depth 1 https://github.com/ggml-org/whisper.cpp "$WC"
fi
echo "Building the helper (a few minutes)…"
"$CMAKE" -S "$WC" -B "$DIR/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=OFF -DWHISPER_BUILD_SERVER=OFF >/dev/null 2>&1
nice "$CMAKE" --build "$DIR/build" -j"$(( ($(nproc) + 1) / 2 ))" --target parakeet >/dev/null
mapfile -t LIBS < <(find "$DIR/build" -name 'lib*.a')
g++ -O2 -std=c++17 -I"$WC/include" -I"$WC/ggml/include" "$HERE/parakeet-worker.cpp" -Wl,--start-group "${LIBS[@]}" -Wl,--end-group -fopenmp -lpthread -ldl -o "$DIR/parakeet-worker.new"
mv "$DIR/parakeet-worker.new" "$DIR/parakeet-worker"

good() { [ -f "$1" ] && echo "$SHA  $1" | sha256sum -c --status; }
if ! good "$MODEL"; then
  echo "Downloading the speech model (669 MB)…"
  curl -fsSL -o "$MODEL.part" https://huggingface.co/Koptev/parakeet-ultra-ggml/resolve/2d1259722b0a0ee0d525aaaadcd648de58641dc0/ggml-parakeet-ultra-q8_0.bin
  good "$MODEL.part" || { rm -f "$MODEL.part"; echo "The download is damaged or has changed. Nothing was installed."; exit 1; }
  mv "$MODEL.part" "$MODEL"
fi
echo "Parakeet is ready. Choose it in Nimbus under Settings → Dictation. If it was already chosen, restart Nimbus."
