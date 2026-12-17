/**
 * Parity check — verifies the Rust crate and the JS reference engine expose
 * the same algorithm surface. Runs without Rust (compares declared symbols).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Functions the two engines must both provide (rust snake_case / js camelCase).
const REQUIRED = [
  ['hex_to_rgb', 'hexToRgb'], ['rgb_to_hex', 'rgbToHex'], ['rgb_to_hsv', 'rgbToHsv'],
  ['hsv_to_rgb', 'hsvToRgb'], ['shade', 'shade'], ['create_texture', 'createTexture'],
  ['get_pixel', 'getPixel'], ['set_pixel', 'setPixel'], ['fill_rect', 'fillRect'],
  ['flood_fill', 'floodFill'], ['mirror_x', 'mirrorX'], ['mirror_y', 'mirrorY'],
  ['replace_color', 'replaceColor'], ['auto_palette', 'autoPalette'], ['quantize', 'quantize'],
  ['noise2d', 'noise2d'], ['value_noise', 'valueNoise'], ['fbm', 'fbm'],
  ['unwrap_box', 'unwrapBox'], ['box_footprint', 'boxFootprint'], ['auto_place_uv', 'autoPlaceUV'],
  ['scale_texture', 'scaleTexture'],
  ['generate_preset_texture', 'generatePresetTexture'], ['validate_project', 'validateProject'],
];

const rustLib = fs.readFileSync(path.join(ROOT, 'rust/skincore/src/lib.rs'), 'utf8');
const jsCore = await import(path.join(ROOT, 'shared/core.mjs'));

let missing = 0;
const rows = [];
for (const [rust, js] of REQUIRED) {
  const inRust = new RegExp(`pub fn ${rust}\\b`).test(rustLib);
  const inJs = typeof jsCore[js] === 'function';
  rows.push([rust, inRust ? '✓' : '✗', js, inJs ? '✓' : '✗']);
  if (!inRust || !inJs) missing++;
}

console.log('Rust symbol                | ok | JS symbol                  | ok');
console.log('---------------------------|----|----------------------------|----');
for (const r of rows) console.log(`${r[0].padEnd(26)} | ${r[1]}  | ${r[2].padEnd(26)} | ${r[3]}`);

if (missing) {
  console.error(`\nPARITY FAIL: ${missing} symbol(s) missing`);
  process.exit(1);
}
console.log(`\nPARITY OK — ${REQUIRED.length} paired algorithms`);
