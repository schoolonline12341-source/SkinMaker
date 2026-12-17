/**
 * SkinMaker agent tool registry.
 *
 * Follows the craft-anything tool-id scheme (`<area>_<object>_<action>`):
 * every capability of the editor is a named, schema-described tool that any
 * agent — in-app autopilot, browser console, or external caller via
 * `POST /api/tools/:id` — invokes the same way.
 *
 * scope:
 *   'core'   — pure data, runs on server AND client (via shared/core.mjs or rust)
 *   'server' — needs the server (project store, PNG encoding)
 *   'client' — needs the live editor (viewport, themes, selection)
 */

import * as core from './core.mjs';
import { validateTextureBuffer, validatePixel, isValidSkinSize } from './security.mjs';

function texArgs(args) {
  const w = args.width, h = args.height;
  const buf = decodeB64(args.data || '');
  validateTextureBuffer(buf, w, h);
  return { buf, w, h };
}

function presetSize(args) {
  const w = args.width ?? 64, h = args.height ?? 64;
  if (!isValidSkinSize(w, h)) throw new Error(`invalid texture size ${w}x${h}`);
  if (w !== h) throw new Error('preset generation requires a square texture (64×32 legacy is import-only)');
  return { w, h };
}

/** @typedef {{id:string,title:string,area:string,scope:string,description:string,input:object,run:Function}} Tool */

/** @type {Map<string, Tool>} */
export const TOOLS = new Map();

export function defineTool(tool) {
  TOOLS.set(tool.id, tool);
  return tool;
}

export function listTools() {
  return [...TOOLS.values()].map(({ id, title, area, scope, description, input }) => ({
    id, title, area, scope, description, input,
  }));
}

/* ------------------------------ core ------------------------------ */

defineTool({
  id: 'core_engine_show', title: 'Engine status', area: 'core', scope: 'core',
  description: 'Which core engine is live (rust or js) and the API version.',
  input: {},
  run: async (_args, ctx) => ({
    engine: ctx?.engine || 'js',
    api: core.API_VERSION,
    core: core.CORE_NAME,
  }),
});

defineTool({
  id: 'texture_flood_fill', title: 'Flood fill', area: 'texture', scope: 'core',
  description: 'Fill a connected region of a texture with a color.',
  input: {
    width: 'number', height: 'number', x: 'number', y: 'number',
    color: '#rrggbb', tolerance: 'number(0-255)',
    data: 'base64 RGBA buffer',
  },
  run: async (args, ctx) => {
    const { buf, w, h } = texArgs(args);
    validatePixel(args.x, args.y, w, h);
    const rgba = core.hexToRgb(args.color);
    const painted = core.floodFill(buf, w, h, args.x, args.y, rgba, args.tolerance || 0);
    return { painted, data: encodeB64(buf) };
  },
});

defineTool({
  id: 'texture_mirror_apply', title: 'Mirror texture', area: 'texture', scope: 'core',
  description: 'Mirror the texture across X (left→right) or Y (top→bottom).',
  input: { width: 'number', height: 'number', axis: "'x'|'y'", data: 'base64 RGBA' },
  run: async (args) => {
    const { buf, w, h } = texArgs(args);
    if (args.axis === 'y') core.mirrorY(buf, w, h);
    else core.mirrorX(buf, w, h);
    return { data: encodeB64(buf) };
  },
});

defineTool({
  id: 'texture_palette_auto', title: 'Auto palette', area: 'texture', scope: 'core',
  description: 'Extract the most-used colors of a texture as a palette.',
  input: { width: 'number', height: 'number', max: 'number', data: 'base64 RGBA' },
  run: async (args) => {
    const { buf, w, h } = texArgs(args);
    const max = Math.max(1, Math.min(32, args.max || 12));
    return { palette: core.autoPalette(buf, max), width: w, height: h };
  },
});

defineTool({
  id: 'texture_replace_apply', title: 'Replace color', area: 'texture', scope: 'core',
  description: 'Replace every pixel of one color with another.',
  input: { width: 'number', height: 'number', from: '#rrggbb', to: '#rrggbb', tolerance: 'number', data: 'base64 RGBA' },
  run: async (args) => {
    const { buf, w, h } = texArgs(args);
    const n = core.replaceColor(buf, w, h, core.hexToRgb(args.from), core.hexToRgb(args.to), args.tolerance || 0);
    return { replaced: n, data: encodeB64(buf) };
  },
});

defineTool({
  id: 'uv_box_unwrap', title: 'Unwrap box UV', area: 'uv', scope: 'core',
  description: 'Minecraft-cross UV rects for a cuboid at origin (u,v).',
  input: { u: 'number', v: 'number', w: 'number', h: 'number', d: 'number' },
  run: async (a) => {
    const num = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 4096) throw new Error('invalid uv box coordinate');
      return Math.round(n);
    };
    return core.unwrapBox(num(a.u), num(a.v), num(a.w), num(a.h), num(a.d));
  },
});

defineTool({
  id: 'uv_autoplace_run', title: 'Auto-place UVs', area: 'uv', scope: 'core',
  description: 'Shelf-pack cuboid UV footprints into free texture space.',
  input: { boxes: '[{id,size:[w,h,d]}]', width: 'number', height: 'number' },
  run: async (a) => {
    const boxes = (a.boxes || []).slice(0, 256).map((b) => ({
      id: String(b.id).slice(0, 64),
      size: b.size.map((v) => Math.max(1, Math.min(256, Math.round(Number(v) || 1)))),
    }));
    return core.autoPlaceUV(boxes, Math.min(512, a.width || 64), Math.min(512, a.height || 64));
  },
});

defineTool({
  id: 'skin_preset_generate', title: 'Generate preset skin', area: 'skin', scope: 'core',
  description: 'Procedurally generate a character skin texture from a preset story + seed.',
  input: { preset: core.PRESETS.join('|'), seed: 'number', width: 'number', height: 'number', arms: "'wide'|'slim' (Steve 4px / Alex 3px)" },
  run: async (a) => {
    const { w, h } = presetSize(a);
    const seed = Number.isFinite(Number(a.seed)) ? Number(a.seed) : 1;
    const arms = a.arms === 'slim' ? 'slim' : 'wide';
    const buf = core.generatePresetTexture(a.preset || 'steve', seed, w, h, { arms });
    return { preset: a.preset || 'steve', seed, arms, data: encodeB64(buf), width: w, height: h };
  },
});

defineTool({
  id: 'skin_validate', title: 'Validate project', area: 'skin', scope: 'core',
  description: 'Structural checks of a SkinMaker project (elements, texture, format).',
  input: { project: 'SkinMaker project JSON' },
  run: async (a) => core.validateProject(a.project),
});

/* ----------------------------- server ----------------------------- */

export function defineServerTools(store) {
  defineTool({
    id: 'project_save', title: 'Save project', area: 'project', scope: 'server',
    description: 'Persist a project to the server project store.',
    input: { id: 'slug', project: 'project JSON' },
    run: async (a) => store.save(a.id, a.project),
  });
  defineTool({
    id: 'project_load', title: 'Load project', area: 'project', scope: 'server',
    description: 'Load a project from the server project store.',
    input: { id: 'slug' },
    run: async (a) => store.load(a.id),
  });
  defineTool({
    id: 'project_list', title: 'List projects', area: 'project', scope: 'server',
    description: 'List saved projects.',
    input: {},
    run: async () => store.list(),
  });
  defineTool({
    id: 'project_delete', title: 'Delete project', area: 'project', scope: 'server',
    description: 'Delete a saved project.',
    input: { id: 'slug' },
    run: async (a) => store.remove(a.id),
  });
  defineTool({
    id: 'project_export_png', title: 'Export skin PNG', area: 'project', scope: 'server',
    description: 'Encode a raw RGBA texture as a PNG (base64) — headless export.',
    input: { width: 'number', height: 'number', data: 'base64 RGBA' },
    run: async (a) => ({ png: store.encodePng(decodeB64(a.data), a.width, a.height), width: a.width, height: a.height }),
  });
}

/* ----------------------------- helpers ---------------------------- */

export function encodeB64(buf) {
  if (typeof Buffer !== 'undefined') return Buffer.from(buf.buffer ?? buf, buf.byteOffset ?? 0, buf.length).toString('base64');
  let s = '';
  const bytes = new Uint8Array(buf.buffer ?? buf, buf.byteOffset ?? 0, buf.length);
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function decodeB64(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8ClampedArray(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8ClampedArray(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
