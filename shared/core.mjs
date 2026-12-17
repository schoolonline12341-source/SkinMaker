/**
 * SkinMaker core — pure, dependency-free algorithms shared by:
 *   - the browser app  (app/js/*)
 *   - the API server   (server/server.mjs)
 *   - the Rust crate   (rust/skincore)  ← 1:1 API parity, see tools/parity-check.mjs
 *
 * Every exported function here has a same-named Rust counterpart. Keep the
 * signatures isomorphic: buffers are RGBA Uint8 arrays, coordinates are pixels.
 */

export const API_VERSION = 1;
export const CORE_NAME = 'skincore';

/* ------------------------------------------------------------------ */
/* Color                                                               */
/* ------------------------------------------------------------------ */

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

export function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** Lighten (amount > 0) or darken (amount < 0) an RGBA color in place-safe way. */
export function shade(rgba, amount) {
  const [r, g, b, a] = rgba;
  const f = amount >= 0 ? 1 + amount : 1 + amount;
  return [Math.min(255, r * f), Math.min(255, g * f), Math.min(255, b * f), a];
}

/* ------------------------------------------------------------------ */
/* Texture buffers (RGBA, row-major, w*h*4 bytes)                      */
/* ------------------------------------------------------------------ */

export function createTexture(w, h, rgba = [0, 0, 0, 0]) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = rgba[0]; buf[i + 1] = rgba[1]; buf[i + 2] = rgba[2]; buf[i + 3] = rgba[3];
  }
  return buf;
}

export function pixelIndex(x, y, w) { return (y * w + x) * 4; }

export function getPixel(buf, w, x, y) {
  const i = pixelIndex(x, y, w);
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
}

export function setPixel(buf, w, x, y, rgba) {
  const i = pixelIndex(x, y, w);
  buf[i] = rgba[0]; buf[i + 1] = rgba[1]; buf[i + 2] = rgba[2]; buf[i + 3] = rgba[3];
}

export function fillRect(buf, w, h, x0, y0, rw, rh, rgba) {
  for (let y = Math.max(0, y0); y < Math.min(h, y0 + rh); y++) {
    for (let x = Math.max(0, x0); x < Math.min(w, x0 + rw); x++) setPixel(buf, w, x, y, rgba);
  }
}

/** 4-connected flood fill with tolerance (0 = exact match on RGBA). */
export function floodFill(buf, w, h, x, y, rgba, tolerance = 0) {
  if (x < 0 || y < 0 || x >= w || y >= h) return 0;
  const target = getPixel(buf, w, x, y);
  if (target[0] === rgba[0] && target[1] === rgba[1] && target[2] === rgba[2] && target[3] === rgba[3]) return 0;
  const match = (px) => {
    for (let c = 0; c < 4; c++) if (Math.abs(px[c] - target[c]) > tolerance) return false;
    return true;
  };
  const stack = [[x, y]];
  let painted = 0;
  while (stack.length) {
    const [cx, cy] = stack.pop();
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
    const i = pixelIndex(cx, cy, w);
    const px = [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
    if (!match(px)) continue;
    setPixel(buf, w, cx, cy, rgba);
    painted++;
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return painted;
}

/** Mirror left half of the texture onto the right half (across vertical axis). */
export function mirrorX(buf, w, h) {
  const half = Math.floor(w / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < half; x++) {
      const src = pixelIndex(x, y, w);
      const dst = pixelIndex(w - 1 - x, y, w);
      buf[dst] = buf[src]; buf[dst + 1] = buf[src + 1]; buf[dst + 2] = buf[src + 2]; buf[dst + 3] = buf[src + 3];
    }
  }
}

/** Mirror top half onto bottom half. */
export function mirrorY(buf, w, h) {
  const half = Math.floor(h / 2);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < w; x++) {
      const src = pixelIndex(x, y, w);
      const dst = pixelIndex(x, h - 1 - y, w);
      buf[dst] = buf[src]; buf[dst + 1] = buf[src + 1]; buf[dst + 2] = buf[src + 2]; buf[dst + 3] = buf[src + 3];
    }
  }
}

/** Replace one color with another, with tolerance. Returns pixels changed. */
export function replaceColor(buf, w, h, from, to, tolerance = 0) {
  let n = 0;
  for (let i = 0; i < buf.length; i += 4) {
    if (Math.abs(buf[i] - from[0]) <= tolerance && Math.abs(buf[i + 1] - from[1]) <= tolerance &&
        Math.abs(buf[i + 2] - from[2]) <= tolerance && Math.abs(buf[i + 3] - from[3]) <= tolerance) {
      buf[i] = to[0]; buf[i + 1] = to[1]; buf[i + 2] = to[2]; buf[i + 3] = to[3];
      n++;
    }
  }
  return n;
}

/** Pick up-to `max` most-used opaque colors as a palette. */
export function autoPalette(buf, max = 12) {
  const counts = new Map();
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i + 3] < 128) continue;
    const key = (buf[i] << 16) | (buf[i + 1] << 8) | buf[i + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([key]) => [(key >> 16) & 255, (key >> 8) & 255, key & 255, 255]);
}

/** Snap every opaque pixel to the nearest color in `palette`. */
export function quantize(buf, palette) {
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i + 3] < 128) continue;
    let best = 0, bestD = Infinity;
    for (let p = 0; p < palette.length; p++) {
      const c = palette[p];
      const d = (buf[i] - c[0]) ** 2 + (buf[i + 1] - c[1]) ** 2 + (buf[i + 2] - c[2]) ** 2;
      if (d < bestD) { bestD = d; best = p; }
    }
    const c = palette[best];
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
  }
}

/* --- deterministic value noise (seeded) for procedural generation --- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function noise2d(x, y, seed = 1) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + seed * 4.1414) * 43758.5453;
  return s - Math.floor(s);
}

export function valueNoise(x, y, seed = 1) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = noise2d(xi, yi, seed), b = noise2d(xi + 1, yi, seed);
  const c = noise2d(xi, yi + 1, seed), d = noise2d(xi + 1, yi + 1, seed);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

export function fbm(x, y, seed = 1, octaves = 4) {
  let sum = 0, amp = 0.5, freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * freq, y * freq, seed + o * 101) * amp;
    amp *= 0.5; freq *= 2;
  }
  return sum;
}

export function randomInt(rand, min, max) {
  return min + Math.floor(rand() * (max - min + 1));
}

/* ------------------------------------------------------------------ */
/* Geometry / UV — Minecraft-style cuboid unwrap                       */
/* ------------------------------------------------------------------ */

/**
 * Unwrap a cuboid of size [w,h,d] at texture origin (u,v).
 * Face rects: {up,down,front,back,right,left} each {x,y,w,h}.
 * Matches the standard Minecraft skin cross layout.
 */
export function unwrapBox(u, v, w, h, d) {
  return {
    up:    { x: u + d,     y: v,     w, h: d },
    down:  { x: u + d + w, y: v,     w, h: d },
    right: { x: u,         y: v + d, w: d, h },
    front: { x: u + d,     y: v + d, w, h },
    left:  { x: u + d + w, y: v + d, w: d, h },
    back:  { x: u + d + w + d, y: v + d, w, h },
  };
}

/** Footprint of an unwrapped cuboid on the texture. */
export function boxFootprint(w, h, d) {
  return { w: 2 * d + 2 * w, h: d + h };
}

/**
 * The standard Minecraft 64x64 skin layout (public format specification).
 * name → { size:[w,h,d], uv:[u,v] } for base + overlay layers.
 */
export const MC_SKIN_LAYOUT = {
  head:        { size: [8, 8, 8],   uv: [0, 0] },
  body:        { size: [8, 12, 4],  uv: [16, 16] },
  rightArm:    { size: [4, 12, 4],  uv: [40, 16] },
  rightLeg:    { size: [4, 12, 4],  uv: [0, 16] },
  leftLeg:     { size: [4, 12, 4],  uv: [16, 48] },
  leftArm:     { size: [4, 12, 4],  uv: [32, 48] },
  hat:         { size: [8, 8, 8],   uv: [32, 0] },
  jacket:      { size: [8, 12, 4],  uv: [16, 32] },
  rightSleeve: { size: [4, 12, 4],  uv: [40, 32] },
  leftSleeve:  { size: [4, 12, 4],  uv: [48, 48] },
  rightPants:  { size: [4, 12, 4],  uv: [0, 32] },
  leftPants:   { size: [4, 12, 4],  uv: [0, 48] },
};

/** Parts whose width depends on the arm variant (Steve wide 4px / Alex slim 3px). */
export const ARM_PARTS = ['rightArm', 'leftArm', 'rightSleeve', 'leftSleeve'];

/** Face rects for one named part of the standard layout.
 *  `arms`: 'wide' (Steve/classic, 4px) or 'slim' (Alex, 3px) — Minecraft & Bedrock. */
export function mcFaceRects(part, scale = 1, arms = 'wide') {
  const p = MC_SKIN_LAYOUT[part];
  if (!p) throw new Error('unknown skin part: ' + part);
  const slim = arms === 'slim' && ARM_PARTS.includes(part);
  const w = slim ? 3 : p.size[0];
  return unwrapBox(p.uv[0] * scale, p.uv[1] * scale, w * scale, p.size[1] * scale, p.size[2] * scale);
}

/** Nearest-neighbor rescale of a texture (blocky — Minecraft-style HD). */
export function scaleTexture(buf, sw, sh, dw, dh) {
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor((y * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor((x * sw) / dw));
      const si = pixelIndex(sx, sy, sw), di = pixelIndex(x, y, dw);
      out[di] = buf[si]; out[di + 1] = buf[si + 1]; out[di + 2] = buf[si + 2]; out[di + 3] = buf[si + 3];
    }
  }
  return out;
}

/** Scale every UV face rect by a factor (64 ↔ 128 Bedrock-HD layout switch). */
export function scaleUVRects(uv, factor) {
  const out = {};
  for (const [face, r] of Object.entries(uv)) {
    out[face] = {
      x: Math.round(r.x * factor), y: Math.round(r.y * factor),
      w: Math.round(r.w * factor), h: Math.round(r.h * factor),
    };
  }
  return out;
}

/**
 * Default character rig — vanilla placement conventions (evidence E4/E5):
 * Right Arm (uv 40,16) on the -x side, Left Arm (uv 32,48) on +x, legs at
 * the vanilla ∓1.9 pivot offsets. Includes the double-layer shells (hat
 * inflate 0.5; jacket, sleeves, pants inflate 0.25) so overlays render as
 * real 3D depth.
 */
export function defaultRig(scale = 1, arms = 'wide') {
  const armW = arms === 'slim' ? 3 : 4;
  const inf = (from, to, i) => [from.map((v) => v - i), to.map((v) => v + i)];
  const shell = (id, name, part, origin, from, to) => ({
    id, name, part, origin, from, to, rotation: [0, 0, 0],
    uv: mcFaceRects(part, scale, arms), overlay: true, hidden: false,
  });
  const cube = (id, name, part, origin, from, to) => ({
    id, name, part, origin, from, to, rotation: [0, 0, 0],
    uv: mcFaceRects(part, scale, arms), overlay: false,
  });

  const headF = [-4, 24, -4], headT = [4, 32, 4];
  const bodyF = [-4, 12, -2], bodyT = [4, 24, 2];
  const armF = [12, -2], armT = [24, 2]; // y/z shared by arms
  const legF = [0, -2], legT = [12, 2];
  const lArm = armW + 4; // outer face distance from center

  return [
    cube('head', 'Head', 'head', [0, 24, 0], headF, headT),
    shell('hat', 'Hat', 'hat', [0, 24, 0], ...inf(headF, headT, 0.5)),
    cube('body', 'Body', 'body', [0, 24, 0], bodyF, bodyT),
    shell('jacket', 'Jacket', 'jacket', [0, 24, 0], ...inf(bodyF, bodyT, 0.25)),
    cube('rightArm', 'Right Arm', 'rightArm', [-5, 22, 0], [-lArm, ...armF], [-4, ...armT]),
    shell('rightSleeve', 'Right Sleeve', 'rightSleeve', [-5, 22, 0], ...inf([-lArm, ...armF], [-4, ...armT], 0.25)),
    cube('leftArm', 'Left Arm', 'leftArm', [5, 22, 0], [4, ...armF], [lArm, ...armT]),
    shell('leftSleeve', 'Left Sleeve', 'leftSleeve', [5, 22, 0], ...inf([4, ...armF], [lArm, ...armT], 0.25)),
    cube('rightLeg', 'Right Leg', 'rightLeg', [-1.9, 12, 0], [-3.9, ...legF], [0.1, ...legT]),
    shell('rightPants', 'Right Pants', 'rightPants', [-1.9, 12, 0], ...inf([-3.9, ...legF], [0.1, ...legT], 0.25)),
    cube('leftLeg', 'Left Leg', 'leftLeg', [1.9, 12, 0], [-0.1, ...legF], [3.9, ...legT]),
    shell('leftPants', 'Left Pants', 'leftPants', [1.9, 12, 0], ...inf([-0.1, ...legF], [3.9, ...legT], 0.25)),
  ];
}

/**
 * Convert the arm elements (and their sleeve shells) between wide (Steve) and
 * slim (Alex). Per the format: inner face stays flush with the body, outer
 * face pulls in 1 unit; sleeves follow with 0.25 inflate. Mutates + returns.
 */
export function applyArmVariant(elements, arms, scale = 1) {
  for (const el of elements) {
    if (!el.part || !ARM_PARTS.includes(el.part)) continue;
    const isSleeve = el.part.endsWith('Sleeve');
    const i = isSleeve ? 0.25 : 0;
    const armW = arms === 'slim' ? 3 : 4;
    const inner = 4 - i, outer = 4 + armW + i;
    const right = el.part.startsWith('right');
    if (right) { el.from[0] = -outer; el.to[0] = -inner; }
    else { el.from[0] = inner; el.to[0] = outer; }
    el.uv = mcFaceRects(el.part, scale, arms);
  }
  return elements;
}

/**
 * Shelf-pack the UV footprints of custom boxes into free texture rows.
 * `used` is a bitmap (w*h booleans) of occupied texels; returns updated map
 * and the chosen origin per element id, or null when the texture is full.
 */
export function autoPlaceUV(boxes, texW, texH, used = null) {
  const occupancy = used || new Array(texW * texH).fill(false);
  const placed = {};
  for (const box of boxes) {
    const fp = boxFootprint(box.size[0], box.size[1], box.size[2]);
    let found = null;
    for (let y = 0; y <= texH - fp.h && !found; y++) {
      for (let x = 0; x <= texW - fp.w; x++) {
        let ok = true;
        for (let yy = y; yy < y + fp.h && ok; yy++) {
          for (let xx = x; xx < x + fp.w; xx++) {
            if (occupancy[yy * texW + xx]) { ok = false; break; }
          }
        }
        if (ok) { found = [x, y]; break; }
      }
    }
    if (!found) return { placed, full: true };
    const [x, y] = found;
    for (let yy = y; yy < y + fp.h; yy++) {
      for (let xx = x; xx < x + fp.w; xx++) occupancy[yy * texW + xx] = true;
    }
    placed[box.id] = { origin: found, uv: unwrapBox(x, y, box.size[0], box.size[1], box.size[2]) };
  }
  return { placed, full: false };
}

/** Mark the texels of the standard layout parts as occupied. */
export function markLayoutUsed(occupancy, texW) {
  for (const part of Object.keys(MC_SKIN_LAYOUT)) {
    const rects = mcFaceRects(part);
    for (const r of Object.values(rects)) {
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          if (y * texW + x < occupancy.length) occupancy[y * texW + x] = true;
        }
      }
    }
  }
  return occupancy;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export function validateProject(project) {
  const errors = [];
  if (!project || typeof project !== 'object') return { ok: false, errors: ['project is not an object'] };
  if (!project.format) errors.push('missing format');
  if (project.arms !== undefined && !['wide', 'slim'].includes(project.arms)) errors.push('arms must be wide or slim');
  if (!Array.isArray(project.elements)) errors.push('elements must be an array');
  else {
    const ids = new Set();
    for (const el of project.elements) {
      if (!el.id) errors.push('element without id');
      if (ids.has(el.id)) errors.push('duplicate element id ' + el.id);
      ids.add(el.id);
      if (!Array.isArray(el.from) || el.from.length !== 3) errors.push(`element ${el.id}: bad from`);
      if (!Array.isArray(el.to) || el.to.length !== 3) errors.push(`element ${el.id}: bad to`);
      for (let i = 0; i < 3; i++) {
        if (el.from && el.to && el.from[i] > el.to[i]) errors.push(`element ${el.id}: from > to on axis ${i}`);
      }
    }
  }
  if (!project.texture) errors.push('missing texture');
  else {
    if (!project.texture.width || !project.texture.height) errors.push('texture without size');
    if (project.texture.width !== project.texture.height && project.texture.height !== 32) {
      errors.push('texture must be square or 64x32 legacy');
    }
    if (![32, 64, 128].includes(project.texture.width)) errors.push('texture width must be 32, 64 or 128');
  }
  return { ok: errors.length === 0, errors };
}

/* ------------------------------------------------------------------ */
/* Procedural skin generation (the "AI" craft engine)                  */
/* ------------------------------------------------------------------ */

export const PRESETS = [
  'steve', 'zombie', 'knight', 'robot', 'ninja', 'astronaut', 'farmer', 'mage', 'robot-gold', 'neon',
];

/** Preset color stories: base skin, shirt, pants, shoes, hair, eyes, accent. */
const PRESET_PALETTES = {
  steve:      { skin: '#b4886b', shirt: '#00afaf', pants: '#3b3b7f', shoes: '#6b4f3a', hair: '#3a2a1a', eyes: '#2a3c8c', accent: '#008f8f' },
  zombie:     { skin: '#568f3f', shirt: '#2e6b6b', pants: '#34437c', shoes: '#2b2b2b', hair: '#274d1c', eyes: '#111111', accent: '#7db85c' },
  knight:     { skin: '#b4886b', shirt: '#9aa4b0', pants: '#5c6672', shoes: '#3b414a', hair: '#2c2620', eyes: '#2a3c8c', accent: '#d8dde3' },
  robot:      { skin: '#8d99a6', shirt: '#5b6b7d', pants: '#3d4a58', shoes: '#242c35', hair: '#39424c', eyes: '#21e6c1', accent: '#21e6c1' },
  'robot-gold': { skin: '#c9a24b', shirt: '#8a6b26', pants: '#5d4715', shoes: '#3c2e0c', hair: '#e8c96a', eyes: '#21c1e6', accent: '#ffe08a' },
  ninja:      { skin: '#b4886b', shirt: '#23262c', pants: '#17191d', shoes: '#0d0e11', hair: '#101114', eyes: '#c22c2c', accent: '#b33636' },
  astronaut:  { skin: '#e8e4dd', shirt: '#e9edf2', pants: '#c8d0d8', shoes: '#7d8791', hair: '#5a4632', eyes: '#2f5e8c', accent: '#e2574c' },
  farmer:     { skin: '#c8976b', shirt: '#7b9c4e', pants: '#6b5136', shoes: '#4a3722', hair: '#6b4a24', eyes: '#3a6b2c', accent: '#d9b06c' },
  mage:       { skin: '#d9c2b0', shirt: '#3a2e66', pants: '#251d45', shoes: '#171130', hair: '#cfcfe6', eyes: '#8f5fe8', accent: '#a97dff' },
  neon:       { skin: '#2b2b33', shirt: '#18e0c8', pants: '#26262e', shoes: '#0f0f14', hair: '#ff2e88', eyes: '#21f0ff', accent: '#ff2e88' },
};

function fillSkinBase(buf, w, h, layout, colors, arms = 'wide') {
  // Base layer fills only the inner skin. Second-layer shells (jacket,
  // sleeves, pants) stay transparent so the overlay reads as real 3D depth;
  // accent trim for them is painted separately. Hat stays hair-colored.
  const parts = {
    head: colors.skin, hat: colors.hair,
    body: colors.shirt,
    rightArm: colors.shirt, leftArm: colors.shirt,
    rightLeg: colors.pants, leftLeg: colors.pants,
  };
  for (const part of Object.keys(layout)) {
    const c = parts[part];
    if (!c) continue;
    const rects = mcFaceRects(part, 1, arms);
    for (const r of Object.values(rects)) fillRect(buf, w, h, r.x, r.y, r.w, r.h, hexToRgb(c));
  }
}

function shadeHex(hex, amount) {
  const [r, g, b, a] = shade(hexToRgb(hex), amount);
  return rgbToHex(r, g, b);
}

function paintFaceDetail(buf, w, h, part, face, colorHex, rect) {
  const r = mcFaceRects(part)[face];
  if (!r) return;
  const x = r.x + (rect?.x || 0), y = r.y + (rect?.y || 0);
  const rw = rect?.w ?? r.w, rh = rect?.h ?? r.h;
  fillRect(buf, w, h, x, y, Math.min(rw, r.w), Math.min(rh, r.h), hexToRgb(colorHex));
}

/**
 * Generate a full character skin texture procedurally.
 * Deterministic for a given (preset, seed). Painted on the 64 layout, then
 * nearest-scaled for 128×128 (Bedrock-HD) or other square sizes.
 */
export function generatePresetTexture(preset, seed = 1, w = 64, h = 64, opts = {}) {
  const base = generateBase64(preset, seed, opts.arms || 'wide');
  return w === 64 && h === 64 ? base : scaleTexture(base, 64, 64, w, h);
}

function generateBase64(preset, seed = 1, arms = 'wide') {
  const w = 64, h = 64;
  const colors = PRESET_PALETTES[preset] || PRESET_PALETTES.steve;
  const buf = createTexture(w, h, [0, 0, 0, 0]);
  const rand = mulberry32(seed);
  fillSkinBase(buf, w, h, MC_SKIN_LAYOUT, colors, arms);

  // Shoes (bottom strip of legs + leg bottoms)
  for (const leg of ['rightLeg', 'leftLeg']) {
    const r = mcFaceRects(leg, 1, arms);
    fillRect(buf, w, h, r.front.x, r.front.y + r.front.h - 2, r.front.w, 2, hexToRgb(colors.shoes));
    fillRect(buf, w, h, r.back.x, r.back.y + r.back.h - 2, r.back.w, 2, hexToRgb(colors.shoes));
    fillRect(buf, w, h, r.right.x, r.right.y + r.right.h - 2, r.right.w, 2, hexToRgb(colors.shoes));
    fillRect(buf, w, h, r.left.x, r.left.y + r.left.h - 2, r.left.w, 2, hexToRgb(colors.shoes));
    fillRect(buf, w, h, r.down.x, r.down.y, r.down.w, r.down.h, hexToRgb(shadeHex(colors.shoes, -0.2)));
    fillRect(buf, w, h, r.front.x, r.front.y + r.front.h - 3, r.front.w, 1, hexToRgb(shadeHex(colors.shoes, 0.15)));
  }

  // Face: eyes on head front, brow, mouth
  const head = mcFaceRects('head', 1, arms);
  const eyeY = head.front.y + 3;
  const eye = hexToRgb(colors.eyes);
  const white = hexToRgb('#f2f2f2');
  setPixel(buf, w, head.front.x + 1, eyeY, white); setPixel(buf, w, head.front.x + 2, eyeY, eye);
  setPixel(buf, w, head.front.x + 5, eyeY, white); setPixel(buf, w, head.front.x + 4, eyeY, eye);
  fillRect(buf, w, h, head.front.x + 1, eyeY + 3, 6, 1, hexToRgb(shadeHex(colors.skin, -0.45)));
  // hair fringe on top of face
  fillRect(buf, w, h, head.front.x, head.front.y, 8, 2, hexToRgb(colors.hair));
  fillRect(buf, w, h, head.up.x, head.up.y, 8, 8, hexToRgb(shadeHex(colors.hair, 0.1)));
  fillRect(buf, w, h, head.back.x, head.back.y, 8, 3, hexToRgb(colors.hair));

  // Shirt detail: collar + accent stripe + shading noise
  const body = mcFaceRects('body', 1, arms);
  fillRect(buf, w, h, body.front.x + 2, body.front.y, 4, 1, hexToRgb(shadeHex(colors.skin, -0.1)));
  fillRect(buf, w, h, body.front.x + 3, body.front.y + 4, 2, 6, hexToRgb(colors.accent));
  fillRect(buf, w, h, body.right.x, body.right.y, body.right.w, body.right.h, hexToRgb(shadeHex(colors.shirt, -0.08)));
  fillRect(buf, w, h, body.left.x, body.left.y, body.left.w, body.left.h, hexToRgb(shadeHex(colors.shirt, -0.16)));

  // Arms: hands (skin) at the bottom
  for (const arm of ['rightArm', 'leftArm']) {
    const r = mcFaceRects(arm, 1, arms);
    for (const face of ['front', 'back', 'right', 'left']) {
      const f = r[face];
      fillRect(buf, w, h, f.x, f.y + f.h - 3, f.w, 3, hexToRgb(colors.skin));
    }
  }

  // Overlay accents: sleeve + pants cuffs, jacket collar & zip
  const cuffS = hexToRgb(shadeHex(colors.shirt, -0.18));
  for (const part of ['rightSleeve', 'leftSleeve']) {
    const r = mcFaceRects(part, 1, arms);
    for (const face of ['right', 'front', 'left', 'back']) {
      const f = r[face];
      fillRect(buf, w, h, f.x, f.y + f.h - 2, f.w, 2, cuffS);
    }
  }
  const cuffP = hexToRgb(shadeHex(colors.pants, -0.18));
  for (const part of ['rightPants', 'leftPants']) {
    const r = mcFaceRects(part, 1, arms);
    for (const face of ['right', 'front', 'left', 'back']) {
      const f = r[face];
      fillRect(buf, w, h, f.x, f.y + f.h - 2, f.w, 2, cuffP);
    }
  }
  const jacket = mcFaceRects('jacket', 1, arms).front;
  fillRect(buf, w, h, jacket.x, jacket.y, jacket.w, 1, hexToRgb(shadeHex(colors.shirt, -0.22)));
  fillRect(buf, w, h, jacket.x + 3, jacket.y + 1, 2, 8, hexToRgb(colors.accent));

  // Deterministic fabric noise on shirt and pants
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = getPixel(buf, w, x, y);
      if (px[3] < 128) continue;
      const n = fbm(x * 0.35, y * 0.35, seed, 3) - 0.5;
      const jitter = (rand() - 0.5) * 6;
      setPixel(buf, w, x, y, [
        Math.max(0, Math.min(255, px[0] + n * 14 + jitter)),
        Math.max(0, Math.min(255, px[1] + n * 14 + jitter)),
        Math.max(0, Math.min(255, px[2] + n * 14 + jitter)),
        px[3],
      ]);
    }
  }

  // Preset-specific extras
  if (preset === 'knight') {
    fillRect(buf, w, h, head.front.x, head.front.y, 8, 2, hexToRgb(colors.accent)); // visor edge
    for (const part of ['rightArm', 'leftArm']) {
      const r = mcFaceRects(part, 1, arms);
      fillRect(buf, w, h, r.front.x, r.front.y, r.front.w, 2, hexToRgb(colors.accent));
    }
  } else if (preset === 'robot' || preset === 'robot-gold') {
    fillRect(buf, w, h, head.front.x + 1, head.front.y + 3, 6, 2, hexToRgb(colors.accent)); // visor
    fillRect(buf, w, h, body.front.x + 1, body.front.y + 8, 6, 1, hexToRgb(colors.accent));
    fillRect(buf, w, h, head.down.x, head.down.y, 8, 8, hexToRgb(shadeHex(colors.skin, -0.35)));
  } else if (preset === 'mage') {
    for (let i = 0; i < 8; i++) {
      const sx = body.front.x + Math.floor(rand() * body.front.w);
      const sy = body.front.y + Math.floor(rand() * body.front.h);
      setPixel(buf, w, sx, sy, hexToRgb(colors.accent));
    }
  } else if (preset === 'ninja') {
    fillRect(buf, w, h, head.front.x, head.front.y + 2, 8, 3, hexToRgb(colors.shirt)); // mask
  } else if (preset === 'astronaut') {
    fillRect(buf, w, h, head.front.x, head.front.y + 1, 8, 5, hexToRgb('#26364a')); // visor glass
    fillRect(buf, w, h, head.front.x + 1, head.front.y + 2, 6, 3, hexToRgb('#4a7ba6'));
    fillRect(buf, w, h, body.front.x + 1, body.front.y + 2, 2, 2, hexToRgb(colors.accent));
  }

  return buf;
}

/* ------------------------------------------------------------------ */
/* Serialization                                                       */
/* ------------------------------------------------------------------ */

export function serializeProject(project) {
  return JSON.stringify({ ...project, core: { name: CORE_NAME, api: API_VERSION } }, null, 2);
}

export function makeProject(opts = {}) {
  const width = opts.width || 64;
  return {
    format: opts.format || 'minecraft_skin',
    name: opts.name || 'Untitled',
    arms: opts.arms === 'slim' ? 'slim' : 'wide',
    texture: { width, height: opts.height || width, data: null },
    elements: defaultRig(width / 64, opts.arms === 'slim' ? 'slim' : 'wide'),
    meta: { created: Date.now(), generator: 'SkinMaker' },
  };
}
