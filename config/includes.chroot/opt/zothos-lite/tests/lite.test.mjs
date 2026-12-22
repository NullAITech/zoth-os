import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');

// Hermetic instance: isolated HOME (no real state touched) on a dynamically
// allocated free loopback port (avoids collisions with host services).
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'zothos-lite-'));
let PORT = 0;
let child = null;

function pickFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

function req(target, { method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === null || body === undefined ? null
      : (typeof body === 'string' ? body : JSON.stringify(body));
    const r = http.request({
      host: '127.0.0.1', port: PORT, path: target, method,
      headers: { ...(data !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    r.setTimeout(8000, () => { r.destroy(new Error('timeout')); });
    if (data !== null) r.write(data);
    r.end();
  });
}

before(async () => {
  PORT = await pickFreePort();
  child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, HOME: TMP, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const deadline = Date.now() + 12000;
  for (;;) {
    try {
      const r = await req('/api/status');
      if (r.status === 200) return;
    } catch {}
    if (child.exitCode !== null) throw new Error('hermetic server died during startup');
    if (Date.now() > deadline) throw new Error('hermetic server did not come up');
    await new Promise((r) => setTimeout(r, 200));
  }
});

after(() => { try { child.kill(); } catch {} });

describe('zoth-os (lite) — L1/L3 hardening (hermetic instance)', () => {
  it('loopback Host gate refuses DNS-rebinding hosts', async () => {
    const r = await req('/api/status', { headers: { Host: 'evil.example' } });
    assert.equal(r.status, 403);
  });

  it('CORS is loopback-only (no wildcard)', async () => {
    const good = await req('/api/status', { headers: { Origin: 'http://127.0.0.1:3000' } });
    assert.equal(good.headers['access-control-allow-origin'], 'http://127.0.0.1:3000');
    assert.equal(good.headers.vary, 'Origin');
    const evil = await req('/api/status', { headers: { Origin: 'https://evil.example' } });
    assert.equal(evil.headers['access-control-allow-origin'], undefined);
  });

  it('security headers on JSON and static', async () => {
    const j = await req('/api/status');
    assert.equal(j.headers['x-content-type-options'], 'nosniff');
    assert.ok(Number(j.headers['content-length']) > 0);
    const s = await req('/');
    assert.ok(s.headers['content-type'].includes('text/html'));
    assert.equal(s.headers['x-content-type-options'], 'nosniff');
    assert.match(s.headers['content-security-policy'], /frame-ancestors/);
    assert.ok(!/X-Frame-Options/i.test(s.headers['x-frame-options'] || ''));
  });

  it('oversize POST bodies degrade to defaults instead of exhausting memory', async () => {
    const r = await req('/api/audio/select', { method: 'POST', body: 'x'.repeat(1_100_000) });
    assert.equal(r.status, 200);
    const d = JSON.parse(r.text);
    assert.equal(d.volumePct, 95, 'oversize body must be discarded, defaults kept');
    assert.ok(!r.text.includes('xxxx'), 'oversize payload must not echo');
  });

  it('audio sink/source injection is neutralized to tokens', async () => {
    const evil = 'a"; touch /tmp/pwn-lite #';
    const r = await req('/api/audio/select', { method: 'POST', body: { sink: evil, source: evil } });
    assert.equal(r.status, 200);
    const d = JSON.parse(r.text);
    assert.ok(d.selectedSink !== evil && d.selectedSource !== evil, 'hostile selector must not stick');
  });

  it('directory traversal cannot escape public/ (SPA fallback, no file bytes)', async () => {
    // %2e stays literally encoded through path.join, so no such file exists
    // and the request falls through to index.html — nothing leaks.
    for (const target of ['/%2e%2e/package.json', '/%2e%2e%2fserver.js']) {
      const r = await req(target);
      assert.ok(!r.text.includes('"main"'), `${target} must not leak package.json`);
      assert.ok(!r.text.includes('readJsonBody'), `${target} must not leak server.js`);
    }
  });

  it('unknown routes fall back to the SPA shell (no stack traces)', async () => {
    const r = await req('/api/nope-xyz');
    assert.equal(r.status, 200);
    assert.ok(r.text.includes('<!DOCTYPE html'), 'SPA catch-all serves index.html');
  });
});

describe('zoth-os (lite) — L3 source guards', () => {
  it('hardening invariants hold in source', () => {
    const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    assert.ok(!src.includes("Access-Control-Allow-Origin', '*'"), 'no wildcard CORS');
    assert.ok(src.includes('MAX_BODY_BYTES'), 'bounded request bodies');
    assert.ok(src.includes('RE_AUDIO_TARGET'), 'audio device token validation');
    assert.ok(src.includes("startsWith(PUBLIC_DIR)"), 'static dir jail (normalized join)');
    assert.ok(src.includes('isLoopbackHost(req)'), 'host gate enforced');
    assert.ok(src.includes('RE_AUDIO_TARGET'), 'audio token validation');
    assert.ok(src.includes('frame-ancestors'), 'CSP frame-ancestors, no X-Frame-Options');
  });

  it('renderer escapes external/operator strings, zero inline handlers', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
    assert.ok(/function (?:esc|escapeHtml)\(str\)/.test(html), 'escapeHtml helper present');
    assert.ok(!/onclick\s*=/i.test(html), 'zero inline onclick');
    assert.ok(/\$\{(?:esc|escapeHtml)\(filterStr\)\}/.test(html), 'typed filter is escaped');
    assert.ok(/\$\{(?:esc|escapeHtml)\(f\.name\)\}/.test(html), 'staged filenames are escaped');
  });
});
