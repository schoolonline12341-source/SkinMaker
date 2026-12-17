# Agent tools

Every capability of SkinMaker is a named tool with the id scheme
`<area>_<object>_<action>` — the same convention as
[craft-anything](https://github.com/storytold/craft-anything)'s registry.
Three call surfaces, one contract:

```bash
# 1. HTTP (any external agent / script)
curl -X POST http://127.0.0.1:8000/api/tools/skin_preset_generate \
     -H 'content-type: application/json' \
     -d '{"args": {"preset": "knight", "seed": 7}}'
```

```js
// 2. Browser console / console-driven agents
await SkinMaker.exec('texture_mirror_apply', { axis: 'x', width: 64, height: 64, data: b64 });
await SkinMaker.task('generate ninja skin');     // natural-language via the planner

// 3. Custom LLM planner (the "AI that works on its own" hook)
SkinMaker.setPlanner(async (task, tools) => [
  { tool: 'texture_generate', args: { preset: 'robot', seed: 42 } },
  { tool: 'skin_lint', args: {} },
]);
```

## Registry (server-side: `GET /api/tools`)

| id | scope | description |
|---|---|---|
| `core_engine_show` | core | engine status (rust/js) + API version |
| `texture_flood_fill` | core | flood fill on a raw RGBA texture |
| `texture_mirror_apply` | core | mirror X or Y |
| `texture_palette_auto` | core | extract dominant colors |
| `texture_replace_apply` | core | color replacement |
| `uv_box_unwrap` | core | Minecraft-cross UV rects for a cuboid |
| `uv_autoplace_run` | core | shelf-pack UV footprints |
| `skin_preset_generate` | core | procedural character skin (10 presets, seeded) |
| `skin_validate` | core | structural project validation |
| `project_save` / `project_load` / `project_list` / `project_delete` | server | project store |
| `project_export_png` | server | headless RGBA → PNG |

Client-only tools (registered live by the app and its plugins):

`viewport_capture`, `theme_set`, `selection_set`, `element_add`,
`element_update`, `texture_paint_pixel`, `texture_generate`,
`texture_mirror_apply`, `texture_palette_auto`, `skin_symmetry_fix`,
`skin_lint`, `ai_task_run`, plus plugin tools (`geometry_tidy_run`,
`texture_hue_shift_run`, …).

## Data conventions

- **Textures** are raw RGBA byte buffers (`w × h × 4`, row-major), base64
  encoded on the wire. This is the identical in-memory layout in the browser
  (`Uint8ClampedArray`), in Node and in the Rust CLI — bytes flow untouched.
- **UV rects** are `{x, y, w, h}` in pixels, top-left origin.
- **Cuboid unwrap** is the Minecraft cross layout (`uv_box_unwrap`).

## Autopilot

`POST` a task string to the AI panel (or `SkinMaker.task(...)`) and the planner
decomposes it into tool calls; every step is journaled with timestamps and
durations (evidence style: intent → tool call → result). The default planner is
deterministic (offline, no API keys). Plug an LLM in via `setPlanner` to make
it fully generative — the tool surface stays the same.
