#!/usr/bin/env bash
# Build the SkinMaker Rust engine (native + optional WASM).
# Requires a stock Rust toolchain (https://rustup.rs). No crates.io needed —
# skincore is std-only, so `cargo build` works offline.
set -euo pipefail
cd "$(dirname "$0")/skincore"

echo "==> cargo test"
cargo test

echo "==> cargo build --release"
cargo build --release

BIN="$(pwd)/target/release/skincore"
echo "==> built: $BIN"
"$BIN" version

if command -v wasm-pack >/dev/null 2>&1; then
  echo "==> wasm-pack build (browser engine upgrade)"
  wasm-pack build --target web --release || echo "wasm build skipped"
else
  echo "==> wasm-pack not installed; browser keeps using the JS parity engine"
fi

echo "==> done. The server auto-detects the binary at rust/skincore/target/release/skincore"
