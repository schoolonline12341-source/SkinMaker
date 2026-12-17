/**
 * SkinMaker server — zero-dependency Node HTTP server.
 *
 *   • static app  →  app/  (+ /shared/ modules)
 *   • JSON API    →  /api/*  (tools, projects, engine, introspection)
 *
 * Binds 0.0.0.0:8000 so it answers on 127.0.0.1:8000 locally and through
 * the sandbox preview proxy. Override with PORT / HOST env vars.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import * as core from '../shared/core.mjs';
import { TOOLS, listTools, defineServerTools, decodeB64, encodeB64 } from '../shared/tools.mjs';
import { safeJoin, sanitizeJson, securityHeaders, corsHeaders } from '../shared/security.mjs';
import * as rustBridge from './rust-bridge.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_DIR = path.join(ROOT, 'app');
const SHARED_DIR = path.join(ROOT, 'shared');
const DATA_DIR = path.join(ROOT, 'data', 'projects');
const PORT = Number(process.env.PORT || 8000);
const HOST = process.env.HOST || '0.0.0.0';
const STARTED = Date.now();

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ------------------------------------------------------------------ */
/* PNG encoder (RGBA → PNG, std zlib)                                  */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(rgba, width, height) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer ?? rgba, (rgba.byteOffset ?? 0) + y * width * 4, width * 4)
      .copy(raw, y * (width * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------ */
/* Project store                                                       */
/* ------------------------------------------------------------------ */

const slugRe = /^[a-z0-9][a-z0-9-_]{0,63}$/i;

const store = {
  save(id, project) {
    if (!slugRe.test(id)) throw Object.assign(new Error('bad project id (use letters, digits, - or _)'), { status: 400 });
    const clean = sanitizeJson(project); // prototype-pollution hygiene
    const file = path.join(DATA_DIR, id + '.json');
    fs.writeFileSync(file, JSON.stringify({ ...clean, id, saved: Date.now() }, null, 2));
    return { ok: true, id, bytes: fs.statSync(file).size };
  },
  load(id) {
    if (!slugRe.test(id)) throw Object.assign(new Error('bad project id'), { status: 400 });
    const file = path.join(DATA_DIR, id + '.json');
    if (!fs.existsSync(file)) throw Object.assign(new Error('no such project: ' + id), { status: 404 });
    return sanitizeJson(JSON.parse(fs.readFileSync(file, 'utf8')));
  },
  list() {
    return fs.readdirSync(DATA_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const id = f.slice(0, -5);
        const st = fs.statSync(path.join(DATA_DIR, f));
        let name = id, format = '?';
        try {
          const j = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
          name = j.name || id; format = j.format || '?';
        } catch { /* keep defaults */ }
        return { id, name, format, size: st.size, saved: st.mtimeMs };
      })
      .sort((a, b) => b.saved - a.saved);
  },
  remove(id) {
    if (!slugRe.test(id)) throw new Error('bad project id');
    const file = path.join(DATA_DIR, id + '.json');
    if (!fs.existsSync(file)) throw new Error('no such project: ' + id);
    fs.unlinkSync(file);
    return { ok: true, id };
  },
  encodePng,
};

defineServerTools(store);

/* ------------------------------------------------------------------ */
/* Core tool execution (rust preferred, js parity fallback)            */
/* ------------------------------------------------------------------ */

function runCoreTextureOp(id, args) {
  const opMap = {
    texture_flood_fill: 'flood-fill',
    texture_mirror_apply: args.axis === 'y' ? 'mirror-y' : 'mirror-x',
    texture_palette_auto: 'auto-palette',
    uv_box_unwrap: 'unwrap-box',
  };
  const op = opMap[id];
  if (!op) return null;
  const bytes = args.data ? decodeB64(args.data) : null;
  try {
    if (op === 'flood-fill' && bytes) {
      return rustBridge.coreOp('flood-fill', { w: args.width, h: args.height, x: args.x, y: args.y, color: args.color, tolerance: args.tolerance }, bytes);
    }
    if ((op === 'mirror-x' || op === 'mirror-y') && bytes) {
      return rustBridge.coreOp(op, { w: args.width, h: args.height }, bytes);
    }
    if (op === 'auto-palette' && bytes) {
      return rustBridge.coreOp('auto-palette', { w: args.width, h: args.height, max: args.max }, bytes);
    }
    if (op === 'unwrap-box') {
      return rustBridge.coreOp('unwrap-box', args);
    }
  } catch (err) {
    return { engine: 'rust-error', error: String(err.message || err) };
  }
  return null;
}

async function execTool(id, args, extraCtx = {}) {
  const tool = TOOLS.get(id);
  if (!tool) {
    const err = new Error('unknown tool: ' + id + ' (see GET /api/tools)');
    err.status = 404;
    throw err;
  }
  const t0 = Date.now();

  // Rust fast-path for core texture ops
  const rustResult = runCoreTextureOp(id, args);
  if (rustResult && rustResult.engine === 'rust') {
    const out = {};
    if (rustResult.data instanceof Uint8ClampedArray) out.data = encodeB64(rustResult.data);
    else Object.assign(out, rustResult.data);
    return { ok: true, id, engine: 'rust', ms: Date.now() - t0, result: out };
  }

  const result = await tool.run(args, { engine: rustBridge.engineInfo().engine, ...extraCtx })
    .catch((err) => {
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), { status: 400 });
    });
  return { ok: true, id, engine: rustBridge.engineInfo().engine, ms: Date.now() - t0, result };
}

/* ------------------------------------------------------------------ */
/* Static files                                                        */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

function serveFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  const body = fs.readFileSync(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'max-age=60',
    ...securityHeaders(),
  });
  res.end(body);
}

/* ------------------------------------------------------------------ */
/* Introspection (evidence-style, mirrors REA/craft-anything)          */
/* ------------------------------------------------------------------ */

function selfInspection() {
  return {
    name: 'SkinMaker',
    engine: rustBridge.engineInfo(),
    api: core.API_VERSION,
    uptime_ms: Date.now() - STARTED,
    routes: [
      'GET  /api/health', 'GET  /api/engine', 'POST /api/engine/refresh',
      'GET  /api/tools', 'POST /api/tools/:id',
      'GET  /api/projects', 'GET  /api/projects/:id', 'PUT  /api/projects/:id', 'DELETE /api/projects/:id',
      'GET  /api/inspect/self', 'POST /api/core/png',
    ],
    tools: listTools().map((t) => t.id),
    tool_count: TOOLS.size,
    core_functions: Object.keys(core).filter((k) => typeof core[k] === 'function'),
    ui_panels: ['outliner', 'viewport', 'properties', 'texture_paint', 'uv_preview', 'ai_toolbox', 'plugins', 'settings', 'theme_editor', 'keymap'],
    themes: ['dark', 'light', 'contrast', 'custom'],
    clean_room: 'recreation study of web.blockbench.net UI (no source copied)',
  };
}

/* ------------------------------------------------------------------ */
/* HTTP handling                                                       */
/* ------------------------------------------------------------------ */

function json(req, res, code, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    ...securityHeaders(),
    ...corsHeaders(req.headers.origin),
  });
  res.end(body);
}

const MAX_BODY = 32 * 1024 * 1024; // 32 MB — generous for skins, hostile to DoS

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseJsonBody(buf) {
  try {
    return JSON.parse(buf.toString() || '{}');
  } catch (err) {
    throw Object.assign(new Error('invalid JSON body'), { status: 400 });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;

  try {
    /* --- API --- */
    if (p === '/api/health') {
      return json(req, res, 200, { ok: true, name: 'SkinMaker', engine: rustBridge.engineInfo().engine, api: core.API_VERSION, uptime_ms: Date.now() - STARTED, tools: TOOLS.size });
    }
    if (p === '/api/engine') {
      return json(req, res, 200, rustBridge.engineInfo());
    }
    if (p === '/api/engine/refresh' && req.method === 'POST') {
      return json(req, res, 200, rustBridge.refresh());
    }
    if (p === '/api/inspect/self') {
      return json(req, res, 200, selfInspection());
    }
    if (p === '/api/tools' && req.method === 'GET') {
      return json(req, res, 200, { tools: listTools(), scheme: '<area>_<object>_<action> (craft-anything convention)' });
    }
    if (p === '/api/core/png' && req.method === 'POST') {
      const body = parseJsonBody(await readBody(req));
      const png = encodePng(decodeB64(body.data), body.width, body.height);
      res.writeHead(200, {
        'Content-Type': 'image/png',
        ...securityHeaders(),
        ...corsHeaders(req.headers.origin),
      });
      return res.end(png);
    }
    if (p.startsWith('/api/tools/') && req.method === 'POST') {
      const id = p.slice('/api/tools/'.length);
      const body = parseJsonBody(await readBody(req));
      return json(req, res, 200, await execTool(id, body.args ?? body));
    }

    /* --- project store --- */
    if (p === '/api/projects' && req.method === 'GET') {
      return json(req, res, 200, { projects: store.list() });
    }
    const m = p.match(/^\/api\/projects\/([^/]+)$/i);
    if (m) {
      const id = m[1];
      if (req.method === 'GET') return json(req, res, 200, store.load(id));
      if (req.method === 'PUT') {
        const body = parseJsonBody(await readBody(req));
        return json(req, res, 200, store.save(id, body.project ?? body));
      }
      if (req.method === 'DELETE') return json(req, res, 200, store.remove(id));
    }

    /* --- static --- */
    let file = null;
    if (p === '/' || p === '/index.html') file = path.join(APP_DIR, 'index.html');
    else if (p.startsWith('/shared/')) file = safeJoin(SHARED_DIR, p.slice('/shared/'.length));
    else file = safeJoin(APP_DIR, p.slice(1));

    if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return serveFile(res, file);
    }
    json(req, res, 404, { error: 'not found', path: p });
  } catch (err) {
    const status = err.status || (err instanceof SyntaxError ? 400 : 500);
    json(req, res, status, { error: String(err.message || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SkinMaker listening on http://${HOST}:${PORT}/`);
  console.log(`engine: ${rustBridge.engineInfo().engine}  (${rustBridge.engineInfo().hint})`);
  console.log(`tools:  ${TOOLS.size} registered`);
});
