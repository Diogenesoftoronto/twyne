#!/bin/bash
# Builds what the app loads, and holds the two versions of the engine together.
#
#   ./build.sh pack      data/ and fitted/ into dist/english.pack         needs cargo
#   ./build.sh rust      the Rust version into .cache/corrector.rust.wasm  needs cargo
#   ./build.sh blood     the Blood version into .cache/corrector.blood.wasm needs blood
#   ./build.sh compare   both versions over every case, byte for byte     needs bun
#   ./build.sh ship      the Blood version into dist/, once they agree    needs bun
#
# Several steps may be named at once; without any it does all five.
set -euo pipefail
cd "$(dirname "$0")"
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$PWD/.cache/target}
mkdir -p .cache dist

[ $# -gt 0 ] || set -- pack rust blood compare ship
for step in "$@"; do
  case $step in
    pack)
      cargo run --release --manifest-path tools/Cargo.toml -- build
      ;;
    rust)
      cargo build --release --manifest-path rust/Cargo.toml --target wasm32-unknown-unknown
      cp "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/corrector.wasm" .cache/corrector.rust.wasm
      ;;
    blood)
      (cd blood && blood build . --target wasm32-unknown-unknown --emit cdylib --opt 3 -o ../.cache/corrector.blood.wasm)
      ;;
    compare)
      bun conformance/compare.ts --rust=.cache/corrector.rust.wasm --blood=.cache/corrector.blood.wasm
      ;;
    ship)
      bun conformance/compare.ts --rust=.cache/corrector.rust.wasm --blood=.cache/corrector.blood.wasm
      cp .cache/corrector.blood.wasm dist/corrector.wasm
      ;;
    *)
      sed -n '2,10p' "$0"
      exit 2
      ;;
  esac
done
