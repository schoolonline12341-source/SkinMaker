/**
 * Core algorithm tests for shared/core.mjs (JS reference engine).
 * Mirrors the #[cfg(test)] suite in rust/skincore/src/lib.rs.
 */
import assert from 'node:assert/strict';
import * as core from '../shared/core.mjs';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  ✓', name);
}

console.log('skincore JS tests');
test('hex roundtrip', () => {
  assert.deepEqual(core.hexToRgb('#3e90ff'), [0x3e, 0x90, 0xff, 255]);
  assert.equal(core.rgbToHex(62, 144, 255), '#3e90ff');
});
test('hsv roundtrip', () => {
  const [r, g, b] = core.hsvToRgb(...core.rgbToHsv(200, 100, 50));
  assert.ok(Math.abs(r - 200) < 1 && Math.abs(g - 100) < 1 && Math.abs(b - 50) < 1);
});
test('unwrap matches minecraft head', () => {
  const b = core.unwrapBox(0, 0, 8, 8, 8);
  assert.deepEqual(b.up, { x: 8, y: 0, w: 8, h: 8 });
  assert.deepEqual(b.front, { x: 8, y: 8, w: 8, h: 8 });
  assert.deepEqual(b.back, { x: 24, y: 8, w: 8, h: 8 });
});
test('mc layout body matches spec', () => {
  const b = core.mcFaceRects('body');
  assert.deepEqual(b.front, { x: 20, y: 20, w: 8, h: 12 });
  assert.deepEqual(b.up, { x: 20, y: 16, w: 8, h: 4 });
});
test('flood fill fills region', () => {
  const buf = core.createTexture(4, 4, [0, 0, 0, 255]);
  core.setPixel(buf, 4, 2, 2, [255, 0, 0, 255]);
  const n = core.floodFill(buf, 4, 4, 0, 0, [0, 255, 0, 255], 0);
  assert.equal(n, 15);
  assert.deepEqual(core.getPixel(buf, 4, 2, 2), [255, 0, 0, 255]);
});
test('mirror x symmetry', () => {
  const buf = core.createTexture(4, 1, [0, 0, 0, 255]);
  core.setPixel(buf, 4, 0, 0, [9, 9, 9, 255]);
  core.mirrorX(buf, 4, 1);
  assert.deepEqual(core.getPixel(buf, 4, 3, 0), [9, 9, 9, 255]);
});
test('noise deterministic', () => {
  assert.equal(core.noise2d(1, 2, 3), core.noise2d(1, 2, 3));
});
test('presets generate', () => {
  for (const preset of core.PRESETS) {
    const buf = core.generatePresetTexture(preset, 1, 64, 64);
    assert.equal(buf.length, 64 * 64 * 4);
    assert.ok(buf.some((v, i) => i % 4 === 3 && v > 0), preset + ' has opaque pixels');
  }
});
test('auto palette + quantize', () => {
  const buf = core.createTexture(2, 1, [10, 20, 30, 255]);
  core.setPixel(buf, 2, 1, 0, [200, 10, 10, 255]);
  const pal = core.autoPalette(buf, 5);
  assert.equal(pal.length, 2);
  core.quantize(buf, [[11, 21, 31, 255], [201, 11, 11, 255]]);
  assert.deepEqual(core.getPixel(buf, 2, 0, 0), [11, 21, 31, 255]);
});
test('validate catches bad projects', () => {
  const good = core.makeProject();
  good.texture = { width: 64, height: 64, data: null };
  assert.equal(core.validateProject(good).ok, true);
  const bad = core.makeProject();
  bad.elements = [{ id: 'x', from: [5, 0, 0], to: [1, 1, 1] }];
  bad.texture = null;
  const v = core.validateProject(bad);
  assert.equal(v.ok, false);
  assert.ok(v.errors.length >= 2);
});
test('auto place uv', () => {
  const r = core.autoPlaceUV([{ id: 'a', size: [2, 2, 2] }, { id: 'b', size: [2, 2, 2] }], 64, 64);
  assert.equal(r.full, false);
  assert.deepEqual(r.placed.a.origin, [0, 0]);
  assert.ok(r.placed.b.origin[0] > 0 || r.placed.b.origin[1] > 0);
});

console.log(`\n${passed} tests passed`);
