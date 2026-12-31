#!/bin/bash
#
# Builds the wasm modules into dist/. Needs Emscripten, CMake and wasm-pack.
# The arguments go to CMake. LANGUAGE_SERVER_DIR names a checkout of
# language-server-ctrmml to use instead of the tag in package.json.
set -euo pipefail

cd "$(dirname "$0")/.."
DIST="$PWD/dist"
rm -rf dist
mkdir -p build dist

language_server="${LANGUAGE_SERVER_DIR:-}"
if [[ -z "$language_server" ]]; then
  tag="$(node -p 'require("./package.json").config.languageServer')"
  language_server="$PWD/build/language-server-ctrmml-$tag"
  if [[ ! -d "$language_server" ]]; then
    git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$tag" \
      https://github.com/ulalume/language-server-ctrmml.git "$language_server"
  fi
fi
wasm-pack build "$language_server/crates/ctrmml-lang-wasm" \
  --target web --release --no-pack --out-dir "$PWD/build/lang-core"
cp build/lang-core/ctrmml_lang_wasm.{js,d.ts} build/lang-core/ctrmml_lang_wasm_bg.wasm dist/

emcmake cmake -S wasm -B build/wasm -DCMAKE_BUILD_TYPE=Release -DARTIFACT_DIR="$DIST" -Wno-dev "$@"
cmake --build build/wasm --target artifacts --parallel 4

ls -l dist
