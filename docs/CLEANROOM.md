# Clean-room notes — how Blockbench was studied (evidence log)

This project is a **clean-room recreation** of the Blockbench *skin* (the UI
look & feel of [web.blockbench.net](https://web.blockbench.net/)) combined with
a Minecraft skin-editing feature set. It is **not affiliated with or endorsed
by Blockbench or Mojang**, and **no Blockbench source code was copied**.

## Methodology

The rebuild followed the evidence-first workflow of the two toolkits named in
the task:

1. **REA (morluto/rea)** — *Reverse Engineer Anything*.
   Its `reverse-engineer-anything` skill prescribes: route the target first,
   **treat target content as evidence**, record findings with source locations,
   and rebuild a version for your own project. Applied here:
   - target routed: *browser app* → live instance + open-source tree;
   - evidence below is recorded with its source (live page / repo file);
   - this document is the equivalent of REA's evidence + findings export.

2. **Craft Anything (storytold/craft-anything)** — pure-Rust clean-room craft
   engine. Its conventions were adopted directly:
   - tool ids follow its `<area>_<object>_<action>` scheme
     (`docs/tool-ids.md`) — see `shared/tools.mjs`;
   - every capability is an MCP-style tool an agent can call
     (`docs/tools.md`) — see `GET /api/tools`, `POST /api/tools/:id`;
   - an evidence **journal** accompanies agent work (finding → action → result);
   - a **pure-Rust core** with a thin JS/TS client — see `rust/skincore`
     (std-only) and its JS parity engine `shared/core.mjs`.

## Evidence gathered (factual observations only)

### E1 — live start screen (web.blockbench.net, fetched 2026-12-17)
- "Quick Setup" block: Keymap select (Default Trackpad/Mouse), Language select,
  Theme swatches (Dark / Light / Contrast + "More…").
- "New" block grouped by format: General (Generic Model, Image), Minecraft
  (Java Block/Item, Bedrock Entity, Bedrock Block, Modded Entity, OptiFine
  Entity, Minecraft Skin), Info links.
- Bottom: timeline / animation controller strip and an FPS meter ("55 FPS").
- Splash art with credits.

→ recreated in `app/index.html#start-screen` (Quick Setup + New grid + splash).

### E2 — dark theme tokens (themes/dark.bbtheme in the open-source tree)
CSS custom properties (factual color values): `--color-ui #1e2127`,
`--color-back #181b1f`, `--color-dark #101316`, `--color-border #101316`,
`--color-selected #3b3e49`, `--color-elevated #272a31`, `--color-button #33383f`,
`--color-bright_ui #f4f3ff`, `--color-accent #3e90ff`, `--color-frame #0f1012`,
`--color-text #cacad4`, `--color-accent_text #000006`, `--color-subtle_text #848891`,
`--color-grid #30333d`, `--color-wireframe #576f82`, `--color-checkerboard #14171b`.

→ token *names* and default values adopted in `app/css/tokens.css` (a theme is
an interface contract; values are facts). All CSS/JS implementing them is
original code. `.bbtheme` files are plain CSS with a comment header — the
import/export format in SkinMaker (`.sktheme`) is our own JSON.

### E3 — Minecraft skin format (public format specification)
Standard 64×64 layout: cuboid unwrap cross (`unwrapBox`), rig parts at their
conventional texture origins (`MC_SKIN_LAYOUT` in `shared/core.mjs`).
These coordinates are the published Minecraft skin format, not Blockbench IP.

### E4 — slim (Alex) arm variant (from the open-source tree's skin templates)
`js/formats/minecraft/skin.ts` "Player - Slim" template shows factual
parameters: arm cube size **[3, 12, 4]** (vs wide **[4, 12, 4]**), same UV
origins (right `[40,16]`, left `[32,48]`, layers `[40,32]`/`[48,48]`),
inner face flush with the body, outer face pulled in 1 unit, pivots at ±5
unchanged, legs unchanged. Implemented in `mcFaceRects(part, scale, arms)` /
`defaultRig(scale, arms)` / `applyArmVariant` — facts only, original code.

## What was deliberately NOT copied
- No JavaScript/TypeScript source from the Blockbench tree (GPL-3.0) is present
  in this repository — algorithms are independently implemented and tested
  (`tools/core-tests.mjs`, `rust/skincore/src/lib.rs` tests).
- Icon fonts, artwork, splash art: none taken; the splash image is generated.
- UI layout is functionally similar (that is the point of a "skin" rebuild) but
  every element is original markup/CSS.

## Legal
Blockbench is licensed GPL-3.0 by JannisX11. Minecraft is a trademark of
Mojang Studios. This project is MIT-licensed and intended for learning and
sandbox experimentation.
