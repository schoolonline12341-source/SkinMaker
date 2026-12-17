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

test('scaleTexture: nearest-neighbor rescale', () => {
  const src = core.createTexture(2, 2, [1, 2, 3, 255]);
  core.setPixel(src, 2, 1, 0, [9, 9, 9, 255]);
  const big = core.scaleTexture(src, 2, 2, 4, 4);
  assert.equal(big.length, 4 * 4 * 4);
  assert.deepEqual(core.getPixel(big, 4, 0, 0), [1, 2, 3, 255]);
  assert.deepEqual(core.getPixel(big, 4, 1, 1), [1, 2, 3, 255]); // blocky upscale
  assert.deepEqual(core.getPixel(big, 4, 3, 0), [9, 9, 9, 255]); // src(1,0) block
  assert.deepEqual(core.getPixel(big, 4, 3, 1), [9, 9, 9, 255]); // same block, row below
  assert.deepEqual(core.getPixel(big, 4, 2, 3), [1, 2, 3, 255]); // src(1,1) is base color
  const small = core.scaleTexture(big, 4, 4, 2, 2);
  assert.deepEqual(core.getPixel(small, 2, 1, 0), [9, 9, 9, 255]);
});

test('scaleUVRects: scales every face rect', () => {
  const uv = core.mcFaceRects('head');
  const s2 = core.scaleUVRects(uv, 2);
  assert.deepEqual(s2.front, { x: 16, y: 16, w: 16, h: 16 });
  assert.deepEqual(s2.up, { x: 16, y: 0, w: 16, h: 16 });
});

test('defaultRig(2): 128x128 Bedrock-HD layout', () => {
  const rig = core.defaultRig(2);
  const head = rig.find((e) => e.id === 'head');
  assert.deepEqual(head.uv.front, { x: 16, y: 16, w: 16, h: 16 });
  const body = rig.find((e) => e.id === 'body');
  assert.deepEqual(body.uv.front, { x: 40, y: 40, w: 16, h: 24 });
});

test('generatePresetTexture at 128x128 fills the HD layout', () => {
  const buf = core.generatePresetTexture('steve', 1, 128, 128);
  assert.equal(buf.length, 128 * 128 * 4);
  const px = core.getPixel(buf, 128, 16, 16); // scaled head-front origin
  assert.equal(px[3], 255, 'head front must be painted at the scaled layout position');
  const same = core.generatePresetTexture('steve', 1, 128, 128);
  assert.deepEqual([...buf], [...same], 'deterministic per seed');
});

test('makeProject(128): square texture + scaled rig + valid project', () => {
  const p = core.makeProject({ width: 128 });
  assert.equal(p.texture.width, 128);
  assert.equal(p.texture.height, 128);
  const head = p.elements.find((e) => e.id === 'head');
  assert.equal(head.uv.front.w, 16);
  assert.equal(core.validateProject({ ...p, texture: { width: 128, height: 128, data: null } }).ok, true);
});

test('mcFaceRects slim (Alex) arms match the format spec', () => {
  const r = core.mcFaceRects('rightArm', 1, 'slim');
  assert.deepEqual(r.front, { x: 44, y: 20, w: 3, h: 12 });
  assert.deepEqual(r.back, { x: 51, y: 20, w: 3, h: 12 });
  assert.deepEqual(r.right, { x: 40, y: 20, w: 4, h: 12 });
  assert.deepEqual(r.left, { x: 47, y: 20, w: 4, h: 12 });
  assert.deepEqual(r.up, { x: 44, y: 16, w: 3, h: 4 });
  assert.deepEqual(r.down, { x: 47, y: 16, w: 3, h: 4 });
  const wide = core.mcFaceRects('rightArm', 1, 'wide');
  assert.deepEqual(wide.front, { x: 44, y: 20, w: 4, h: 12 });
});

test('defaultRig slim: 3px arms, outer face pulls in, legs untouched', () => {
  const rig = core.defaultRig(1, 'slim');
  // vanilla/Blockbench convention: Right Arm (uv 40,16) is on the -x side
  const ra = rig.find((e) => e.id === 'rightArm');
  assert.deepEqual(ra.from, [-7, 12, -2]);
  assert.deepEqual(ra.to, [-4, 24, 2]);
  const la = rig.find((e) => e.id === 'leftArm');
  assert.deepEqual(la.from, [4, 12, -2]);
  assert.deepEqual(la.to, [7, 24, 2]);
  assert.deepEqual(ra.uv.front, { x: 44, y: 20, w: 3, h: 12 });
  const leg = rig.find((e) => e.id === 'rightLeg');
  assert.deepEqual(leg.from, [-3.9, 0, -2]);
  assert.deepEqual(leg.to, [0.1, 12, 2]);
});

test('defaultRig: limbs follow the vanilla placement (sides + leg offsets)', () => {
  const rig = core.defaultRig(1, 'wide');
  const ra = rig.find((e) => e.id === 'rightArm');
  assert.deepEqual(ra.from, [-8, 12, -2]); // right arm on -x, flush with body
  assert.deepEqual(ra.to, [-4, 24, 2]);
  assert.deepEqual(ra.origin, [-5, 22, 0]);
  const rl = rig.find((e) => e.id === 'rightLeg');
  const ll = rig.find((e) => e.id === 'leftLeg');
  assert.deepEqual(rl.from, [-3.9, 0, -2]); // vanilla 1.9 pivot offsets
  assert.deepEqual(ll.from, [-0.1, 0, -2]);
  assert.ok(rl.to[0] < ll.to[0], 'legs must not overlap into one column');
});

test('defaultRig: double-layer shells exist (hat 0.5, jacket/sleeves/pants 0.25)', () => {
  const rig = core.defaultRig(1, 'wide');
  const parts = Object.fromEntries(rig.map((e) => [e.part, e]));
  const inflateOf = (el, base) => +Math.abs(el.from[0] - base.from[0]).toFixed(2);
  assert.equal(parts.hat.overlay, true);
  assert.equal(inflateOf(parts.hat, parts.head), 0.5); // vanilla headwear
  for (const p of ['jacket', 'rightSleeve', 'leftSleeve', 'rightPants', 'leftPants']) {
    assert.ok(parts[p], p + ' shell missing');
    assert.equal(parts[p].overlay, true);
  }
  assert.equal(inflateOf(parts.jacket, parts.body), 0.25);
  assert.deepEqual(parts.jacket.uv.front, { x: 20, y: 36, w: 8, h: 12 });
  assert.deepEqual(parts.rightSleeve.uv.front, { x: 44, y: 36, w: 4, h: 12 });
  assert.deepEqual(parts.leftSleeve.uv.front, { x: 52, y: 52, w: 4, h: 12 });
  assert.deepEqual(parts.rightPants.uv.front, { x: 4, y: 36, w: 4, h: 12 });
  assert.deepEqual(parts.leftPants.uv.front, { x: 4, y: 52, w: 4, h: 12 });
});

test('applyArmVariant: wide ↔ slim conversion is lossless geometry-wise', () => {
  const wide = core.defaultRig(1, 'wide');
  const slim = core.applyArmVariant(JSON.parse(JSON.stringify(wide)), 'slim', 1);
  const ra = slim.find((e) => e.id === 'rightArm');
  assert.equal(ra.from[0], -7);
  assert.equal(ra.uv.front.w, 3);
  const sleeve = slim.find((e) => e.id === 'rightSleeve');
  assert.equal(sleeve.from[0], -7.25, 'sleeve shell follows arm width + 0.25 inflate');
  assert.equal(sleeve.to[0], -3.75);
  const back = core.applyArmVariant(JSON.parse(JSON.stringify(slim)), 'wide', 1);
  const ra2 = back.find((e) => e.id === 'rightArm');
  assert.equal(ra2.from[0], -8);
  assert.equal(ra2.uv.front.w, 4);
  assert.deepEqual(ra2.to, [-4, 24, 2], 'inner face stays flush with the body');
});

test('generatePresetTexture arms option paints the matching layout', () => {
  const wide = core.generatePresetTexture('steve', 1, 64, 64, { arms: 'wide' });
  const slim = core.generatePresetTexture('steve', 1, 64, 64, { arms: 'slim' });
  assert.equal(core.getPixel(wide, 64, 55, 20)[3], 255, 'wide paints x=55 (4px arm back)');
  assert.equal(core.getPixel(slim, 64, 55, 20)[3], 0, 'slim leaves x=55 empty (3px arm back)');
  assert.equal(core.getPixel(slim, 64, 44, 20)[3], 255, 'slim arm front painted');
});

test('generatePresetTexture: overlay regions transparent + accented (3D layers)', () => {
  const buf = core.generatePresetTexture('steve', 1, 64, 64);
  // jacket body region must NOT be solid (so shells don't look puffed-solid)
  assert.equal(core.getPixel(buf, 64, 22, 40)[3], 0, 'jacket interior transparent');
  // sleeve cuff accent painted near the bottom of the right sleeve front
  assert.equal(core.getPixel(buf, 64, 44, 47)[3], 255, 'sleeve cuff painted');
  // hat overlay still fully painted (hair volume) — hat up rect is (40,0,8,8)
  assert.equal(core.getPixel(buf, 64, 42, 2)[3], 255, 'hat overlay painted');
});

console.log(`\n${passed} tests passed`);
