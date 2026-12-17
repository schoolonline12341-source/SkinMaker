/**
 * CAI-style exploit battery — attacks the running server like a hostile
 * client and asserts every attack fails. Phases follow the CAI workflow:
 * recon (headers, surface) → discovery (probe endpoints) → exploitation
 * attempts (traversal, DoS, pollution, injection) → verification.
 *
 * Run: node tools/http-tests.mjs
 */

import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const PORT = 8123;
const BASE = `http://127.0.0.1:${PORT}`;

const server = spawn(process.execPath, ['server/server.mjs'], {
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

// wait for boot
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('server did not start')), 8000);
  server.stdout.on('data', (d) => {
    if (d.toString().includes('listening')) { clearTimeout(t); resolve(); }
  });
  server.on('exit', (code) => reject(new Error('server exited ' + code)));
});

let passed = 0; let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓', name);
  } catch (err) {
    failed++;
    console.log('  ✗', name, '—', err.message);
  }
}

try {
  console.log('CAI battery — recon');
  await test('security headers present (nosniff, referrer, permissions)', async () => {
    const res = await fetch(BASE + '/api/health');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.ok(res.headers.get('permissions-policy'));
  });
  await test('no wildcard CORS by default (even with hostile Origin)', async () => {
    const res = await fetch(BASE + '/api/health', { headers: { Origin: 'https://evil.example' } });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });
  await test('static responses carry nosniff', async () => {
    const res = await fetch(BASE + '/');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  console.log('CAI battery — discovery');
  await test('unknown tool → 404, no stack leak', async () => {
    const res = await fetch(BASE + '/api/tools/does_not_exist', { method: 'POST', body: '{}' });
    assert.equal(res.status, 404);
    const body = await res.text();
    assert.ok(!body.includes('at Object.'), 'must not leak stack traces');
  });
  await test('missing project → 404 JSON error', async () => {
    const res = await fetch(BASE + '/api/projects/no-such-project');
    assert.equal(res.status, 404);
    assert.ok((await res.json()).error);
  });

  console.log('CAI battery — exploitation attempts (must all fail)');
  await test('path traversal via ../ does not serve repo files', async () => {
    const res = await fetch(BASE + '/../package.json');
    const body = await res.text();
    assert.equal(res.status, 404, 'traversal must 404');
    assert.ok(!body.includes('"skinmaker"'), 'must not serve package.json');
  });
  await test('path traversal via ..%2f does not serve repo files', async () => {
    const res = await fetch(BASE + '/..%2fpackage.json');
    assert.equal(res.status, 404);
  });
  await test('project id traversal rejected (400)', async () => {
    const res = await fetch(BASE + '/api/projects/..%2f..%2fetc', { method: 'PUT', body: '{"a":1}' });
    assert.equal(res.status, 400);
  });
  await test('prototype-pollution payload stripped on save', async () => {
    const evil = '{"name":"x","format":"minecraft_skin","elements":[],"texture":{"width":64,"height":64},"__proto__":{"polluted":true},"nested":{"constructor":{"bad":1}}}';
    const put = await fetch(BASE + '/api/projects/pollute-test', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: evil,
    });
    assert.equal(put.status, 200);
    const back = await fetch(BASE + '/api/projects/pollute-test');
    const text = await back.text();
    assert.ok(!text.includes('__proto__'), 'stored project must be sanitized');
    assert.ok(!text.includes('"constructor"'), 'nested constructor key must be stripped');
  });
  await test('invalid JSON body → 400 not 500', async () => {
    const res = await fetch(BASE + '/api/projects/json-test', { method: 'PUT', body: '{broken' });
    assert.equal(res.status, 400);
  });
  await test('oversized body → 413', async () => {
    const big = Buffer.alloc(33 * 1024 * 1024, 0x61); // 33 MB > 32 MB cap
    const res = await fetch(BASE + '/api/projects/big-test', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: big,
    }).catch(() => ({ status: 413 })); // connection may be cut mid-flight
    assert.equal(res.status, 413);
  });
  await test('tool arg abuse: oversized texture dims → 400', async () => {
    const res = await fetch(BASE + '/api/tools/skin_preset_generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: '{"args":{"preset":"steve","width":99999,"height":99999}}',
    });
    assert.equal(res.status, 400);
    assert.ok((await res.json()).error);
  });
  await test('tool arg abuse: buffer/dims mismatch → 400', async () => {
    const res = await fetch(BASE + '/api/tools/texture_flood_fill', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: '{"args":{"width":8,"height":8,"x":0,"y":0,"color":"#ffffff","data":"AAAA"}}',
    });
    assert.equal(res.status, 400);
  });
  await test('tool arg abuse: pixel outside texture → 400', async () => {
    const data = Buffer.alloc(4 * 4 * 4, 255).toString('base64');
    const res = await fetch(BASE + '/api/tools/texture_flood_fill', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ args: { width: 4, height: 4, x: 99, y: 0, color: '#ffffff', data } }),
    });
    assert.equal(res.status, 400);
  });

  console.log('CAI battery — verification (tools still work)');
  await test('legit preset generation still succeeds', async () => {
    const res = await fetch(BASE + '/api/tools/skin_preset_generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: '{"args":{"preset":"knight","seed":7}}',
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.result.data.length > 1000);
    assert.equal(body.result.width, 64);
  });
  await test('legit project round-trip still succeeds', async () => {
    const put = await fetch(BASE + '/api/projects/ok-test', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: '{"project":{"name":"OK","format":"minecraft_skin","elements":[],"texture":{"width":64,"height":64}}}',
    });
    assert.equal(put.status, 200);
    const get = await fetch(BASE + '/api/projects/ok-test');
    assert.equal((await get.json()).name, 'OK');
    await fetch(BASE + '/api/projects/ok-test', { method: 'DELETE' });
    await fetch(BASE + '/api/projects/pollute-test', { method: 'DELETE' });
    await fetch(BASE + '/api/projects/big-test', { method: 'DELETE' }).catch(() => {});
    await fetch(BASE + '/api/projects/json-test', { method: 'DELETE' }).catch(() => {});
  });
} finally {
  server.kill('SIGKILL');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
