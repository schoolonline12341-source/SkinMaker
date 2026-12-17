/**
 * security.mjs — shared guard rails (CAI-style hardening).
 *
 * Used by the server (and testable standalone):
 *   safeJoin              — traversal-proof static path resolution
 *   sanitizeJson          — prototype-pollution key stripping
 *   isValidSkinSize       — texture dimension whitelist
 *   validateTextureBuffer — bounds + length check for raw RGBA buffers
 *   securityHeaders       — response hardening (preview-safe)
 */

import path from 'node:path';

/**
 * Join a URL-relative path onto a base directory, refusing anything that
 * escapes the base. Unlike a plain `startsWith` check this is immune to
 * sibling-directory prefixes (`/base/app` vs `/base/app-secret`).
 */
export function safeJoin(base, urlPath) {
  const resolved = path.normalize(path.join(base, urlPath));
  const rel = path.relative(base, resolved);
  if (rel === '') return resolved;
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Deep-clone JSON data, dropping prototype-pollution gadget keys. */
export function sanitizeJson(value) {
  if (Array.isArray(value)) return value.map(sanitizeJson);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      out[k] = sanitizeJson(v);
    }
    return out;
  }
  return value;
}

/** Minecraft skin texture sizes (format spec: 64x64, 64x32 legacy, 128x128 HD). */
export function isValidSkinSize(w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h)) return false;
  return (w === h && [32, 64, 128].includes(w)) || (w === 64 && h === 32);
}

export const MAX_TEXTURE_DIM = 512;

/**
 * Validate a raw RGBA buffer argument set. Throws with a clear message on
 * abuse: oversized dims (memory DoS), negative/NaN coords, length mismatch.
 */
export function validateTextureBuffer(buf, w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h)) throw new Error('invalid texture size');
  if (w < 1 || h < 1 || w > MAX_TEXTURE_DIM || h > MAX_TEXTURE_DIM) {
    throw new Error(`invalid texture size ${w}x${h} (max ${MAX_TEXTURE_DIM})`);
  }
  if (!buf || buf.length !== w * h * 4) {
    throw new Error(`buffer length ${buf?.length ?? 0} does not match ${w}x${h} RGBA`);
  }
  return true;
}

/** Bounded coordinate check for pixel operations. */
export function validatePixel(x, y, w, h) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) throw new Error('invalid pixel');
  if (x < 0 || y < 0 || x >= w || y >= h) throw new Error(`pixel (${x},${y}) outside ${w}x${h}`);
  return true;
}

/**
 * Response headers that harden the app without breaking the sandbox preview
 * (deliberately NO X-Frame-Options / frame-ancestors: the preview is iframed).
 */
export function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  };
}

/**
 * CORS policy. Default (env CORS_ORIGIN unset): no CORS headers at all —
 * same-origin UI works, curl works, hostile cross-origin pages can't read
 * responses. Set CORS_ORIGIN=* or a comma list to opt in explicitly.
 */
export function corsHeaders(requestOrigin, env = process.env) {
  const allowed = env.CORS_ORIGIN;
  if (!allowed) return {};
  if (allowed === '*') return { 'Access-Control-Allow-Origin': '*' };
  const list = allowed.split(',').map((s) => s.trim());
  if (requestOrigin && list.includes(requestOrigin)) {
    return { 'Access-Control-Allow-Origin': requestOrigin, Vary: 'Origin' };
  }
  return {};
}
