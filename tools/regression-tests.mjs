/**
 * Regression suite — written FIRST (Superpowers TDD: watch it fail, then fix).
 * Each test encodes a bug found in the re-review (Superpowers systematic
 * debugging, autoresearch experiment log, CAI security audit).
 *
 * Run: node tools/regression-tests.mjs
 */

import assert from 'node:assert/strict';

// browser-global shims for app modules
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {} };
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.window = { addEventListener: () => {} };

let passed = 0; let failed = 0;
const failures = [];
function test(name, fn) {
  return fn().then(() => { passed++; console.log('  ✓', name); })
    .catch((err) => { failed++; failures.push([name, err]); console.log('  ✗', name, '—', err.message); });
}

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

/* ---------------- security module (CAI) ---------------- */

T('safeJoin: blocks sibling-prefix escape (/app vs /app-secret)', async () => {
  const { safeJoin } = await import('../shared/security.mjs');
  assert.equal(safeJoin('/base/app', '../app-secret/x'), null);
  assert.equal(safeJoin('/base/app', 'foo/../../../etc/passwd'), null);
  assert.equal(safeJoin('/base/app', 'sub/file.png'), '/base/app/sub/file.png');
  assert.equal(safeJoin('/base/app', '/sub/file.png'), '/base/app/sub/file.png');
});

T('sanitizeJson: strips __proto__/constructor/prototype keys', async () => {
  const { sanitizeJson } = await import('../shared/security.mjs');
  const evil = JSON.parse('{"a":1,"__proto__":{"polluted":true},"nested":{"constructor":{"x":1},"ok":2}}');
  const clean = sanitizeJson(evil);
  assert.equal(clean.a, 1);
  assert.equal(clean.nested.ok, 2);
  assert.equal(Object.keys(clean).includes('__proto__'), false);
  assert.equal(Object.keys(clean.nested).includes('constructor'), false);
  assert.equal('polluted' in clean, false);
});

T('isValidSkinSize: accepts 32/64/128 square + 64x32, rejects junk', async () => {
  const { isValidSkinSize } = await import('../shared/security.mjs');
  assert.equal(isValidSkinSize(64, 64), true);
  assert.equal(isValidSkinSize(64, 32), true);
  assert.equal(isValidSkinSize(32, 32), true);
  assert.equal(isValidSkinSize(128, 128), true);
  assert.equal(isValidSkinSize(33, 33), false);
  assert.equal(isValidSkinSize(1000, 1000), false);
  assert.equal(isValidSkinSize(0, 64), false);
  assert.equal(isValidSkinSize(64, 64.5), false);
});

T('validateTextureBuffer: bounds dims and buffer length', async () => {
  const { validateTextureBuffer } = await import('../shared/security.mjs');
  const ok = new Uint8ClampedArray(4 * 4 * 4);
  assert.equal(validateTextureBuffer(ok, 4, 4), true);
  assert.throws(() => validateTextureBuffer(ok, 5, 4));          // length mismatch
  assert.throws(() => validateTextureBuffer(ok, 99999, 99999));  // oversized dims
  assert.throws(() => validateTextureBuffer(ok, -1, 4));         // negative
});

/* ---------------- shared/tools arg guards ---------------- */

T('texture tools: reject oversized dims and bad buffers (DoS guard)', async () => {
  const { TOOLS } = await import('../shared/tools.mjs');
  const tool = TOOLS.get('skin_preset_generate');
  await assert.rejects(() => tool.run({ preset: 'steve', seed: 1, width: 99999, height: 99999 }), /size|too large|invalid/i);
  const fill = TOOLS.get('texture_flood_fill');
  await assert.rejects(() => fill.run({ width: 8, height: 8, x: 0, y: 0, color: '#fff', data: 'AAAA' }), /buffer|length/i);
});

/* ---------------- planner (Superpowers bug B1) ---------------- */

T('planner: "fix symmetry" maps to skin_symmetry_fix, not mirror', async () => {
  const { Agent } = await import('../app/js/ai.js');
  const { EventBus } = await import('../app/js/cdi.js');
  const { State } = await import('../app/js/state.js');
  const state = new State(new EventBus());
  state.newProject('minecraft_skin');
  const agent = new Agent(state, new EventBus(), { renderPalette() {} }, { screenshot: () => 'x' });
  const plan = agent.planTask('fix symmetry');
  assert.equal(plan.steps[0].tool, 'skin_symmetry_fix');
  const mirrorPlan = agent.planTask('mirror texture');
  assert.equal(mirrorPlan.steps[0].tool, 'texture_mirror_apply');
});

/* ---------------- box geometry (rendering bug B4) ---------------- */

T('boxGeometry: texture not vertically flipped (bottom vertex gets vBot)', async () => {
  const { buildBoxGeometry } = await import('../app/js/box-geometry.js');
  const el = {
    id: 't', from: [0, 0, 0], to: [4, 4, 4], uv: {
      up: { x: 8, y: 0, w: 4, h: 4 }, down: { x: 12, y: 0, w: 4, h: 4 },
      right: { x: 0, y: 4, w: 4, h: 4 }, front: { x: 4, y: 4, w: 4, h: 4 },
      left: { x: 8, y: 4, w: 4, h: 4 }, back: { x: 12, y: 4, w: 4, h: 4 },
    },
    overlay: false,
  };
  const { geometry, pivot } = buildBoxGeometry(el, 16, 16);
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  // front face = vertices 8..11 (pz is third in FACE_ORDER: px,nx,py,ny,pz,nz)
  // v0 = bottom-left, v3 = top-left. Bottom vertex must sample the LOWER
  // texture row (smaller v), top vertex the upper row (larger v).
  const base = 4 * 4; // pz face vertex offset
  const v0v = uv.getY(base + 0);
  const v3v = uv.getY(base + 3);
  assert.ok(v0v < v3v, `expected bottom v < top v, got v0=${v0v} v3=${v3v} (texture is flipped)`);
  // horizontal: left vertex smaller u than right vertex
  assert.ok(uv.getX(base + 0) < uv.getX(base + 1), 'left vertex must have smaller u');
  // pivot-relative positions + pivot
  assert.deepEqual(pivot, el.from ? [2, 2, 2] : pivot); // default pivot = center
  const worldX0 = pos.getX(0) + pivot[0];
  assert.ok([0, 4].includes(worldX0), 'positions must be pivot-relative');
});

T('boxGeometry: pivot option rotates around joint, not world origin', async () => {
  const { buildBoxGeometry } = await import('../app/js/box-geometry.js');
  const el = {
    id: 'arm', from: [4, 12, -2], to: [8, 24, 2], origin: [5, 22, 0],
    uv: { up: { x: 0, y: 0, w: 4, h: 4 }, down: { x: 4, y: 0, w: 4, h: 4 }, right: { x: 0, y: 4, w: 4, h: 4 }, front: { x: 4, y: 4, w: 4, h: 4 }, left: { x: 8, y: 4, w: 4, h: 4 }, back: { x: 12, y: 4, w: 4, h: 4 } },
    overlay: false,
  };
  const { geometry, pivot } = buildBoxGeometry(el, 16, 16);
  assert.deepEqual(pivot, [5, 22, 0]);
  const pos = geometry.getAttribute('position');
  // vertex at world (4,12,-2) must sit at (-1,-10,-2) relative to pivot
  let found = false;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i) + 1) < 1e-9 && Math.abs(pos.getY(i) + 10) < 1e-9 && Math.abs(pos.getZ(i) + 2) < 1e-9) found = true;
  }
  assert.ok(found, 'geometry must be pivot-relative so mesh.rotation pivots at the joint');
});

/* ---------------- undo capture (bug B3) ---------------- */

T('undo: capture/commitCapture preserves pre-drag state', async () => {
  const { State } = await import('../app/js/state.js');
  const { EventBus } = await import('../app/js/cdi.js');
  const s = new State(new EventBus());
  s.newProject('generic_model');
  const el = s.project.elements[0];
  const pre = [...el.from];
  const cap = s.capture();
  el.from = el.from.map((v) => v + 5);       // simulate drag mutation
  el.to = el.to.map((v) => v + 5);
  s.commitCapture(cap, 'move cube');
  assert.notDeepEqual(s.project.elements[0].from, pre);
  s.undo();
  assert.deepEqual(s.project.elements[0].from, pre, 'undo must restore the pre-drag position');
});

/* ---------------- keymap normalization (bug B10) ---------------- */

T('keymap: NumpadDecimal event resolves the blender Numpad. binding', async () => {
  const km = await import('../app/js/keymap.js');
  const combo = km.combo({ key: 'NumpadDecimal', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false });
  assert.equal(combo, 'Numpad.');
  assert.equal(km.KEYMAPS.blender['focus-selected'], 'Numpad.');
});

for (const [name, fn] of tests) await test(name, fn);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.log('\nFAILURES (expected during RED phase):');
  for (const [name, err] of failures) console.log('-', name, '→', err.message.split('\n')[0]);
  process.exit(1);
}
