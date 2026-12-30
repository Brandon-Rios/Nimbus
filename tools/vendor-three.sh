#!/usr/bin/env bash
# Copies the parts of three.js the 3D viewer uses into public/vendor/three (MIT license).
# Usage: tools/vendor-three.sh <unpacked three package folder>. Bare 'three' imports become relative ones,
# because the app's script rules (CSP) don't allow an inline import map.
set -euo pipefail
src="$1"; out="$(cd "$(dirname "$0")/.." && pwd)/public/vendor/three"
rm -rf "$out"; mkdir -p "$out"/{draco,basis}
cp "$src"/build/three.module.js "$src"/build/three.core.js "$src"/LICENSE "$out"/
j="$src/examples/jsm"
files=(controls/OrbitControls loaders/GLTFLoader loaders/OBJLoader loaders/MTLLoader loaders/STLLoader loaders/PLYLoader loaders/FBXLoader loaders/DRACOLoader loaders/KTX2Loader
  utils/BufferGeometryUtils utils/SkeletonUtils utils/WorkerPool curves/NURBSCurve curves/NURBSUtils libs/fflate.module libs/ktx-parse.module libs/zstddec.module
  libs/meshopt_decoder.module math/ColorSpaces environments/RoomEnvironment)
for f in "${files[@]}"; do
  mkdir -p "$out/$(dirname "$f")"
  sed -E "s#from 'three'#from '../three.module.js'#" "$j/$f.js" > "$out/$f.js"
done
cp "$j"/libs/draco/gltf/{draco_wasm_wrapper.js,draco_decoder.wasm} "$out/draco/"
cp "$j"/libs/basis/{basis_transcoder.js,basis_transcoder.wasm} "$out/basis/"
# The texture decoder needs eval, which the app's rules forbid. Written as a file of its own, it gets its own rules from
# the server (WORKER_CSP in server.ts): eval allowed, but no network at all.
sed -i "s#new Worker( this.workerSourceURL )#new Worker( this.transcoderPath + 'ktx2-worker.js' )#" "$out/loaders/KTX2Loader.js"
grep -q "transcoderPath + 'ktx2-worker.js'" "$out/loaders/KTX2Loader.js"
node --input-type=module -e '
import fs from "node:fs"; import { pathToFileURL } from "node:url"; const out = process.argv[1], { KTX2Loader: K } = await import(pathToFileURL(out + "/loaders/KTX2Loader.js").href), fn = K.BasisWorker.toString();
const consts = ["EngineFormat", "EngineType", "TranscoderFormat", "BasisFormat"].map((k) => `let _${k} = ${JSON.stringify(K[k])}`);
fs.writeFileSync(out + "/basis/ktx2-worker.js", [...consts, fs.readFileSync(out + "/basis/basis_transcoder.js", "utf8"), fn.slice(fn.indexOf("{") + 1, fn.lastIndexOf("}"))].join("\n"));
' "$out"
node -p "require('$src/package.json').version" > "$out/VERSION"
