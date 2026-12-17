# Architecture

```
┌────────────────────────────── browser ──────────────────────────────┐
│  index.html  (start screen + editor shell, Blockbench skin)         │
│  js/main.js  → builds the CDI container                             │
│     ├── services (injected): bus, state, theme, keymap, i18n,       │
│     │       viewport, textureEditor, agent, plugins                 │
│     ├── viewport.js   Three.js scene · custom orbit · 3D paint      │
│     ├── texture-editor.js  pixel paint (shared 2D/3D pipeline)      │
│     ├── ai.js         planner + journal + tool executor             │
│     ├── plugins.js    CDI plugin registry + built-ins               │
│     └── ui.js         menus, outliner, properties, dialogs          │
│                │                         │                          │
│  shared/core.mjs (JS parity engine)   shared/tools.mjs (registry)   │
└────────────────────────┬────────────────────────────────────────────┘
                         │ fetch /api/*
┌────────────────────────┴──────────── server ────────────────────────┐
│  server/server.mjs     zero-dep Node HTTP · 0.0.0.0:8000            │
│    ├── static: app/ + shared/                                       │
│    ├── /api/tools/:id  → tool executor (craft-anything id scheme)   │
│    ├── /api/projects   → JSON project store (data/projects/)        │
│    ├── /api/core/png   → PNG encoder (zlib)                         │
│    └── /api/inspect/self → introspection (evidence-style)           │
│  server/rust-bridge.mjs                                             │
│    └── prefers rust/skincore CLI · falls back to shared/core.mjs    │
└────────────────────────┬────────────────────────────────────────────┘
                         │ spawn (optional)
┌────────────────────────┴──────────────── rust ──────────────────────┐
│  rust/skincore  (std-only crate: lib.rs algorithms + main.rs CLI)   │
│  cargo test ⇄ tools/core-tests.mjs   ·  tools/parity-check.mjs      │
└─────────────────────────────────────────────────────────────────────┘
```

## Design decisions

**Dual engine, one API.** The algorithms live in `shared/core.mjs` (runs
everywhere) and in `rust/skincore` (compiled when a toolchain exists). The
server probes for the binary on boot and reports `engine: "rust" | "js"`; the
status bar shows which engine is live. `tools/parity-check.mjs` keeps the two
symbol surfaces in lock-step (23 paired algorithms).

**CDI container** (`app/js/cdi.js`). Services register with a scope
(application / session / view / transient), resolve by name, receive lifecycle
callbacks (`onCreate`/`onDestroy`) and expose a shared event bus. Plugins get a
child (view-scope) container — that is what makes the app customizable without
touching core code.

**Everything is a tool.** Editor capabilities are registered in
`shared/tools.mjs` with ids following craft-anything's
`<area>_<object>_<action>` scheme. The same tool id runs:
1. in-app (`agent.call('texture_mirror_apply', …)` or the AI panel),
2. in the browser console (`SkinMaker.exec(...)`),
3. over HTTP (`POST /api/tools/:id`) — for any external agent.

**Undo = snapshots.** 64×64 RGBA is 16 KB; snapshotting texture + elements per
operation gives exact, simple undo/redo with labels.

**State is a store, UI is a subscriber.** `State` emits `texture:changed`,
`elements:changed`, `selection:changed`, … The viewport rebuilds meshes, the
texture canvas repaints, the outliner re-renders — no cross-talk.
