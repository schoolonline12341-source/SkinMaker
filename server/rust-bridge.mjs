/**
 * Rust engine bridge.
 *
 * Probes for `rust/skincore/target/release/skincore` (built with rust/build.sh).
 * When present, core texture tools run through the compiled Rust CLI and the
 * server reports `engine: "rust"`. When absent (e.g. sandbox without rustc),
 * the exact same tools run in the JS parity engine — identical results.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN_CANDIDATES = [
  path.join(ROOT, 'rust/skincore/target/release/skincore'),
  path.join(ROOT, 'rust/skincore/target/debug/skincore'),
];

function findBinary() {
  return BIN_CANDIDATES.find((p) => existsSync(p)) || null;
}

let binary = findBinary();
let probed = false;

export function engineInfo() {
  if (!binary && !probed) {
    binary = findBinary();
    probed = true;
  }
  return {
    engine: binary ? 'rust' : 'js',
    binary: binary || null,
    hint: binary ? 'rust engine live' : 'run rust/build.sh to activate the Rust engine (JS parity active)',
  };
}

/** Re-probe (after a build, without restarting the server). */
export function refresh() {
  binary = findBinary();
  probed = true;
  return engineInfo();
}

function runCli(args, input) {
  const res = spawnSync(binary, args, { input, maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`skincore exited ${res.status}: ${res.stderr?.toString()}`);
  return res;
}

/**
 * Execute a core texture op on the Rust engine.
 * Returns { engine:'rust', data: Uint8ClampedArray, meta } or null when the
 * binary is missing (caller falls back to JS).
 */
export function coreOp(op, args, bytes) {
  if (!binary) return null;
  switch (op) {
    case 'flood-fill': {
      const res = runCli(
        ['flood-fill', '--w', String(args.w), '--h', String(args.h), '--x', String(args.x),
         '--y', String(args.y), '--color', args.color, '--tolerance', String(args.tolerance ?? 0)],
        Buffer.from(bytes),
      );
      return { engine: 'rust', data: new Uint8ClampedArray(res.stdout), meta: res.stderr.toString().trim() };
    }
    case 'mirror-x': {
      const res = runCli(['mirror-x', '--w', String(args.w), '--h', String(args.h)], Buffer.from(bytes));
      return { engine: 'rust', data: new Uint8ClampedArray(res.stdout) };
    }
    case 'mirror-y': {
      const res = runCli(['mirror-y', '--w', String(args.w), '--h', String(args.h)], Buffer.from(bytes));
      return { engine: 'rust', data: new Uint8ClampedArray(res.stdout) };
    }
    case 'auto-palette': {
      const res = runCli(['auto-palette', '--w', String(args.w), '--h', String(args.h), '--max', String(args.max ?? 12)], Buffer.from(bytes));
      return { engine: 'rust', data: JSON.parse(res.stdout.toString()) };
    }
    case 'unwrap-box': {
      const res = runCli(['unwrap-box', '--u', String(args.u), '--v', String(args.v), '--w', String(args.w), '--h', String(args.h), '--d', String(args.d)]);
      return { engine: 'rust', data: JSON.parse(res.stdout.toString()) };
    }
    default:
      return null;
  }
}
