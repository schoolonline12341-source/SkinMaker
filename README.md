# SkinMaker 🧊🎨

**A working, clean-room recreation of the Blockbench skin — a 3D Minecraft
skin studio that a sandboxed AI can drive on its own.**

Serves on **`127.0.0.1:8000`** · Rust core + JS parity engine · CDI plugin
system · agent toolbox · fully customizable (themes, keymaps, plugins, layout).

Built following the workflow of **[REA — Reverse Engineer Anything](https://github.com/morluto/rea)**
and **[Craft Anything](https://github.com/storytold/craft-anything)**: study
the target as evidence, then craft your own clean-room version with real tools
(see [docs/CLEANROOM.md](docs/CLEANROOM.md)). No Blockbench source code was
copied; this project is not affiliated with Blockbench or Mojang.

---

## ▶ Run it

```bash
npm start            # → http://127.0.0.1:8000/
```

Zero server dependencies (pure Node ≥ 18). `three.js` is vendored.
The Rust engine activates automatically when built:

```bash
npm run rust         # cargo test + release build (needs rustup, no crates.io)
```

| | |
|---|---|
| **UI** | Blockbench-style start screen (Quick Setup: keymap / language / theme), editor with menu bar, tool rail, outliner, 3D viewport, tabbed right panel, status bar |
| **Modeling** | standard Minecraft rig (head/hat/body/arms/legs), **wide (Steve) *and* slim (Alex) arms** with live conversion, **double-layer shells (hat/jacket/sleeves/pants)** for 3D-look overlays, add / duplicate / delete / rename cubes, per-element position · size · rotation, visibility, fake-AO shading |
| **Resolutions** | **32×32 · 64×64 · 128×128 (Bedrock-HD)** · 64×32 legacy import — resize rescales artwork + UVs, presets generate natively at 128 with the ×2 layout |
| **Texturing** | pixel paint (pencil, eraser, flood fill, eyedropper), brush size, mirror-X painting, palette auto-extract, quantize, PNG import/export |
| **3D paint** | paint directly on the model — raycast → UV → pixel, looking through empty overlay layers to the surface beneath |
| **UV** | Minecraft-cross unwrap per cuboid, per-face UV fields, auto-UV shelf packing around the standard layout |
| **AI toolbox** | deterministic autopilot ("generate knight skin", "fix symmetry", "lint skin"), evidence journal, pluggable LLM planner, `SkinMaker.exec()` console API |
| **Agent API** | every capability exposed as `POST /api/tools/:id` (`area_object_action` ids) — [docs/AGENT_TOOLS.md](docs/AGENT_TOOLS.md) |
| **Rust core** | `rust/skincore` (std-only crate + CLI) with byte-identical data layout; `tools/parity-check.mjs` verifies 23 paired algorithms |
| **CDI** | contexts & dependency injection container for services + plugins ([docs/PLUGIN_API.md](docs/PLUGIN_API.md)) |
| **Customizable** | themes (Dark / Light / Contrast + live token editor, `.sktheme` export), accent & viewport colors, keymap presets + rebinding, i18n (en/it + overrides), plugin toggles |
| **Extras** | pose mode (idle animation), viewport screenshots, undo/redo, server project library, self-introspection endpoint (`/api/inspect/self`) |

## 🕹 Quick tour

1. Pick a **theme** and **keymap** on the start screen → click **Minecraft Skin**.
2. **Edit** mode: orbit with LMB, zoom with wheel, pan with RMB. Click a cube
   to select; edit its bounds in **Properties**.
3. **Paint** mode (or tool 🖌): drag on the model — the texture updates live in
   the **Texture** tab. Enable **Mirror X** for symmetric skins.
4. **AI** tab → try `generate knight skin` and watch the journal record every
   tool call as evidence. Quick-craft chips do the same in one click.
5. `File → Export Skin PNG` for a game-ready 64×64 skin.

## 🤖 Drive it from an agent

```bash
curl -s -X POST http://127.0.0.1:8000/api/tools/skin_preset_generate \
     -H 'content-type: application/json' \
     -d '{"args":{"preset":"robot","seed":42}}'
curl -s http://127.0.0.1:8000/api/inspect/self      # what this app can do
```

```js
// in the browser console:
await SkinMaker.task('generate ninja skin');
SkinMaker.setPlanner(async (task, tools) => [/* your LLM's plan */]);
```

## 🦀 Rust engine

`rust/skincore` is a **std-only** crate (compiles offline, no crates.io):
algorithms + a CLI the server shells out to (`server/rust-bridge.mjs`).
The JS engine in `shared/core.mjs` is the always-available parity fallback —
same buffers, same results, status bar shows which engine is live.

```bash
npm run parity     # 23 paired algorithms, symbol-surface check
npm test           # parity + core + regression + security battery (60 checks)
```

## 🧪 Re-review (Superpowers · autoresearch · CAI)

The whole codebase was re-seen under three toolkits and every defect fixed
test-first: **Superpowers** (red-green TDD, systematic debugging),
**autoresearch** (experiment loop with a keep/discard log), and **CAI**
(recon → exploit → patch security battery against our own server —
traversal, prototype pollution, DoS, CORS, header posture). The server is
hardened (32 MB body cap, sanitized project store, nosniff/referrer headers,
bounded tool args). Findings, evidence and fixes: [docs/REVIEW.md](docs/REVIEW.md) ·
experiment log: [docs/experiments.tsv](docs/experiments.tsv).

## 🗂 Layout

```
app/            editor (HTML/CSS/JS, vendored three.js)
shared/         core.mjs (algorithms) · tools.mjs (agent registry)
server/         zero-dep HTTP server + rust bridge
rust/skincore/  Rust engine (lib + CLI + tests)
data/projects/  server project store
docs/           ARCHITECTURE · PLUGIN_API · AGENT_TOOLS · CLEANROOM
tools/          parity-check.mjs · core-tests.mjs
```

## ⚖ License & credits

MIT (see [LICENSE](LICENSE)). Workflow and tool-id conventions inspired by
[morluto/rea](https://github.com/morluto/rea) and
[storytold/craft-anything](https://github.com/storytold/craft-anything)
(thanks to their authors for publishing their methods). Blockbench is
GPL-3.0 © JannisX11 — this is an independent clean-room recreation of its
*skin* for educational purposes. Minecraft is a trademark of Mojang Studios.
