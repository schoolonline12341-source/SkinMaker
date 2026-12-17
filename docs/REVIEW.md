# Re-review — SkinMaker under three toolkits

The delivered work was re-seen (reviewed from scratch) using three toolkits
named by the user, and **every defect found was fixed with a failing test
first**. Experiment log: [`experiments.tsv`](experiments.tsv).

## 1. Superpowers (github.com/obra/superpowers) — dev discipline

Skills applied: `systematic-debugging` (root cause before fixes),
`test-driven-development` (watch it fail first), `verification-before-completion`
(fresh evidence for every claim).

### Findings & fixes (all captured in `tools/regression-tests.mjs`)

| # | Defect | Root cause | Fix |
|---|---|---|---|
| B1 | `fix symmetry` task ran mirror, not `skin_symmetry_fix` | planner regex `/(mirror\|symmetr)/` matched before the specific branch | specific branch first; test asserts mapping |
| B2 | Properties listeners multiplied per selection change | listeners rebound on every `bindProperties()` per element id | listeners bound **once**, value sync split out (`syncProperties`) |
| B3 | Undo restored *post*-change state after drag-move | `snapshot()` called at drag end (after mutation) | `State.capture()` / `commitCapture()` — pre-state captured at pointerdown |
| B3b | Same ordering bug in properties/UV commit | `snapshot()` after `Object.assign` | snapshot before mutation |
| B4 | **3D textures rendered upside-down** | uv assigned `vTop` to visual-bottom vertices — WebGL `v=0` is the texture *bottom* (three.js `CanvasTexture` is flip-Y) | extracted `app/js/box-geometry.js`, bottom vertices get `vBot`; regression asserts `v0.uv.y < v3.uv.y` |
| B5 | Pose-mode limbs swung around world origin | geometry built in absolute coords; `mesh.rotation` rotates about origin | pivot-relative geometry (`el.origin` joint); test asserts joint pivot |
| B6 | AI quick-craft chips did nothing | `#ai-chips` clicks never bound | `bindAI()` binds chips + Enter key |
| B7 | Plugins panel was empty | `#plugin-list` never rendered | `renderPlugins()` with live enable/disable toggles |
| B8 | Eyedropper clicks polluted undo stack | snapshot unconditional | pickers skip snapshots (2D + 3D) |
| B9 | Rebuild leaked GPU materials | no `material.dispose()` | dispose meshes/edges/materials on rebuild |
| B10 | Blender keymap `Numpad.` never fired | `e.key` is `NumpadDecimal` | normalization in `combo()`; test covers it |
| B11 | Bad PNG import sizes silently corrupted state | no validation | `isValidSkinSize` whitelist (32/64/128², 64×32) with clear error |
| B12 | CSS token typo (`--color-subtle-text`) | duplicate declaration | removed |

## 2. autoresearch (github.com/karpathy/autoresearch) — improve the output

Its loop: *modify → run a fixed evaluation → keep or discard → log the
experiment*. Transferred to this project:

- **Metric**: `npm test` = parity (23 pairs) + core (11) + regression (10) +
  http battery (16) — plus the simplicity criterion (a change that adds
  complexity must buy real correctness).
- **Baseline first**: pre-review state logged (parity ✓ core ✓; regression
  suite didn't exist — 10 latent defects).
- **Keep/discard per experiment**: see `docs/experiments.tsv`.
- **A genuine research question** was checked against ground truth rather
  than memory: the UV orientation bug was confirmed from the vendored
  three.js semantics (`CanvasTexture` + WebGL `v=0` at bottom) and encoded as
  a permanent regression test instead of a one-off inspection.

## 3. CAI (github.com/aliasrobotics/cai) — cybersecurity AI

Methodology applied (its recon → discovery → exploitation → verification
workflow and guardrail categories), executed against our own server as the
target in `tools/http-tests.mjs`:

| Phase | Attack tested | Result |
|---|---|---|
| recon | header posture (nosniff, referrer, permissions) | ✓ enforced |
| recon | wildcard CORS response to hostile `Origin` | ✓ removed (opt-in `CORS_ORIGIN` env) |
| discovery | unknown tool / missing project info leaks | ✓ 404 JSON, no stack traces |
| exploit | path traversal (`../`, `..%2f`, sibling-prefix `/app` vs `/app-secret`) | ✓ blocked (safeJoin with `path.relative` semantics) |
| exploit | prototype pollution via project JSON (`__proto__`, `constructor`) | ✓ stripped on save/load |
| exploit | JSON bombs / malformed bodies | ✓ 400 |
| exploit | memory DoS (33 MB body, `99999×99999` textures, buffer/dims mismatch) | ✓ 413 / 400 |
| verify | legit tools + project round-trip still work | ✓ |

**Honest note on the CAI runtime:** `cai-framework` was installed into a venv
as a genuine attempt to run its CLI against the app; the published wheel
currently crashes at import (`ImportError: cannot import name 'MCPServer'
from 'cai.sdk.agents.mcp'` — upstream packaging bug, and its agent loop needs
LLM API keys not present in this sandbox). The audit therefore applies CAI's
documented methodology and phase structure; the battery is real, runnable
(`node tools/http-tests.mjs`) and enforced in `npm test`.

## Verification (fresh evidence, per verification-before-completion)

Run `npm test` — chains parity → core → regression → http battery. Additional
checks in CI-less form: DOM id cross-check, logic smoke, live server probes.
Every "fixed" row above maps to at least one test that failed before the fix
and passes after (red-green recorded in `experiments.tsv`).
