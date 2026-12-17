# SkinMaker Rust engine (`skincore`)

A **std-only** Rust crate implementing the SkinMaker core algorithms with
**1:1 API parity** with [`shared/core.mjs`](../shared/core.mjs) (the JS
reference implementation used by the browser and the server fallback).

This mirrors the architecture of [storytold/craft-anything](https://github.com/storytold/craft-anything)
(a pure-Rust craft engine): a core engine with per-tool entry points that an
agent can call (`<area>_<object>_<action>` ids), and a JS layer that is a
thin client over the same tool surface.

## Build

```bash
./build.sh          # cargo test + cargo build --release (+ wasm if wasm-pack exists)
```

Needs only a stock Rust toolchain — **no network, no crates.io**.

## CLI protocol (used by `server/rust-bridge.mjs`)

| command | stdin | stdout | notes |
|---|---|---|---|
| `skincore engine` | – | `{"engine":"rust","api":1}` | liveness probe |
| `skincore flood-fill --w --h --x --y --color '#rrggbb' [--tolerance N]` | raw RGBA | raw RGBA | stderr: `{"painted":N}` |
| `skincore mirror-x --w --h` | raw RGBA | raw RGBA | |
| `skincore mirror-y --w --h` | raw RGBA | raw RGBA | |
| `skincore auto-palette --w --h [--max N]` | raw RGBA | `{"palette":[[r,g,b,a],…]}` | |
| `skincore unwrap-box --u --v --w --h --d` | – | `{"up":{…},…}` | |
| `skincore version` | – | `skincore 0.1.0` | |

Raw textures are **RGBA bytes, row-major** — exactly the in-memory layout of
the browser's `Uint8ClampedArray` textures, so bytes flow untouched between
the JS and Rust engines.

## Parity check

```bash
node tools/parity-check.mjs
```

compares the exported symbol lists of both engines and reports drift.

## Why the app still runs without Rust

Sandbox environments (like this one) may not ship `rustc`. The server probes
for the binary on every boot:

* **found** → `engine: "rust"` and every `/api/core/*` call runs through the CLI,
* **missing** → `engine: "js"` and the same tools run in `shared/core.mjs`.

The API surface and results are identical either way; the status bar in the
app shows which engine is live.
