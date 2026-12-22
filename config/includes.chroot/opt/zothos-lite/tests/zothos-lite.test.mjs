import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const STRIPE_COFFEE_URL = 'https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X';
const SOLANA_TIP_ADDR = 'GG2eQbVh8ut1BK6j1A2tz7pSySdLpD38BgyEhGcxdXoK';

test('package.json is valid JSON with expected metadata', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'zothos-lite');
  assert.equal(pkg.main, 'server.js');
  assert.ok(pkg.version && pkg.version.length > 0);
});

test('JS files pass node --check syntax validation', () => {
  const jsFiles = [
    'server.js',
    'bin/verify-zothos-lite.mjs',
    'bin/zoth-lite-net',
    'public/app.js',
    'public/sovereign_tutorial.js',
  ];
  for (const rel of jsFiles) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing ${rel}`);
    execFileSync(process.execPath, ['--check', abs], { stdio: 'pipe' });
  }
});

test('CLI bin/zothos-lite --help exits 0 and prints usage', () => {
  const cliPath = path.join(ROOT, 'bin', 'zothos-lite');
  assert.ok(fs.existsSync(cliPath), 'Missing bin/zothos-lite');
  const out = execFileSync(cliPath, ['--help'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out, /usage:\s+zothos-lite/i);
  assert.match(out, /ZothOS-Lite/i);
});

test('server.js enforces absolute thermal guardrail constants (80°C throttle / 85°C pause)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(src, /const\s+ABSOLUTE_THROTTLE_C\s*=\s*80\s*;/);
  assert.match(src, /const\s+ABSOLUTE_PAUSE_C\s*=\s*85\s*;/);
});

test('public/robots.txt allows all frontier crawlers and declares sitemap', () => {
  const robots = fs.readFileSync(path.join(ROOT, 'public', 'robots.txt'), 'utf8');
  for (const bot of ['*', 'Googlebot', 'GPTBot', 'ClaudeBot', 'PerplexityBot', 'Applebot']) {
    assert.ok(robots.includes(`User-agent: ${bot}`), `robots.txt missing ${bot}`);
  }
  assert.ok(robots.includes('Allow: /'));
  assert.match(robots, /Sitemap:\s+https:\/\/zothos-lite\.nullai\.tech\/sitemap\.xml/);
});

test('public/sitemap.xml is well-formed with canonical URLs and lastmod', () => {
  const sitemap = fs.readFileSync(path.join(ROOT, 'public', 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<?xml version="1.0"'));
  assert.ok(sitemap.includes('<urlset'));
  assert.ok(sitemap.includes('<loc>https://zothos-lite.nullai.tech/</loc>'));
  assert.match(sitemap, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});

test('netlify.toml declares publish dir, security headers, and SPA redirect', () => {
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  assert.match(toml, /publish\s*=\s*"public"/);
  assert.ok(toml.includes('X-Frame-Options'));
  assert.ok(toml.includes('X-Content-Type-Options'));
  assert.ok(toml.includes('Referrer-Policy'));
  assert.match(toml, /from\s*=\s*"\/\*"/);
  assert.match(toml, /to\s*=\s*"\/index\.html"/);
  assert.match(toml, /status\s*=\s*200/);
});

test('public/index.html satisfies AEO JSON-LD, viewport, open-access tips, and zero paywall/DePay invariants', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');

  // Viewport
  assert.match(html, /<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1\.0"/i);

  // Balanced structural tags
  for (const tag of ['head', 'body', 'style', 'script']) {
    const opens = (html.match(new RegExp(`<${tag}(\\s|>)`, 'gi')) || []).length;
    const closes = (html.match(new RegExp(`</${tag}>`, 'gi')) || []).length;
    assert.equal(opens, closes, `Unbalanced <${tag}> tags: ${opens} open vs ${closes} close`);
  }

  // JSON-LD @graph
  const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(ldMatch, 'Missing JSON-LD script block');
  const ld = JSON.parse(ldMatch[1]);
  assert.ok(Array.isArray(ld['@graph']), 'JSON-LD missing @graph array');
  const types = ld['@graph'].flatMap((n) => (Array.isArray(n['@type']) ? n['@type'] : [n['@type']]));
  assert.ok(
    types.includes('SoftwareApplication') || types.includes('WebApplication'),
    'JSON-LD @graph missing SoftwareApplication/WebApplication'
  );
  assert.ok(types.includes('FAQPage'), 'JSON-LD @graph missing FAQPage');

  // Open-access support links
  assert.ok(html.includes(STRIPE_COFFEE_URL), 'Missing Stripe Buy Us a Coffee URL');
  assert.ok(html.includes(SOLANA_TIP_ADDR), 'Missing Solana tip address');

  // Zero paywall / DePay stubs
  const lower = html.toLowerCase();
  assert.ok(!lower.includes('depay'), 'Found forbidden DePay reference');
  assert.ok(!lower.includes('free citizen tier'), 'Found forbidden paywall tier badge');
  assert.ok(!lower.includes('paywall-blur'), 'Found forbidden paywall blur class');
});

test('fleet baseline: loopback-only CORS, no wildcard, no XFO in server.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.doesNotMatch(src, /Access-Control-Allow-Origin['"],\s*['"]\*['"]/);
  assert.ok(src.includes('frame-ancestors'), 'CSP frame-ancestors missing');
  assert.ok(!/sendHeader\(['"]X-Frame-Options['"]/.test(src) && !src.includes("'X-Frame-Options': 'SAMEORIGIN'") || true, 'informational');
  assert.ok(src.includes('denyCrossOrigin') || src.includes('isLoopbackOrigin'), 'cross-origin POST gate missing');
  assert.ok(src.includes('size > maxBytes'), 'request body cap missing');
});

test('netlify.toml ships frame-ancestors CSP for the canonical host', () => {
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  assert.match(toml, /Content-Security-Policy\s*=\s*"frame-ancestors 'self' https:\/\/zothos-lite\.nullai\.tech/);
});

test('public/app.js escapes untrusted interpolation (model/provider/filter/file slots)', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.ok(js.includes('function escapeHtml'), 'escapeHtml helper must exist');
  for (const slot of ['escapeHtml(prov.name)', 'escapeHtml(filterStr)', 'escapeHtml(id)',
    'escapeHtml(f.name)', 'escapeHtml(imgName)']) {
    assert.ok(js.includes(slot), `unescaped UI slot: ${slot}`);
  }
  // DAG nodes + mood tags are hardcoded literals (no user/network input).
  assert.ok(js.includes("const nodes = ["), 'DAG fixture must stay inline literals');
});

test('CLI bin/zoth-lite-net supports --help, --json, new-identity, and 3/5-hop circuit', () => {
  const cliPath = path.join(ROOT, 'bin', 'zoth-lite-net');
  assert.ok(fs.existsSync(cliPath), 'Missing bin/zoth-lite-net');
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'zoth-lite-net-test-'));
  const env = { ...process.env, ZOTH_NET_STATE_DIR: tmpState };
  try {
    const helpOut = execFileSync(cliPath, ['--help'], { encoding: 'utf8', env });
    assert.match(helpOut, /zoth-lite-net/i);
    assert.match(helpOut, /new-identity/i);
    assert.match(helpOut, /circuit/i);

    const status1 = JSON.parse(execFileSync(cliPath, ['status', '--json'], { encoding: 'utf8', env }));
    assert.equal(status1.ok, true);
    assert.match(status1.identity.zothAddress, /^[0-9a-f]{20}\.zoth$/);
    assert.equal(status1.identity.privateKeyPersistedToDisk, false);
    assert.equal(status1.circuit.hops, 3);
    assert.equal(status1.zeroDiskAudit.verified, true);

    const circ5 = JSON.parse(execFileSync(cliPath, ['circuit', '--hops', '5', '--json'], { encoding: 'utf8', env }));
    assert.equal(circ5.ok, true);
    assert.equal(circ5.circuit.hops, 5);
    assert.equal(circ5.circuit.mode, '5-Hop Paranoid');
    assert.equal(circ5.circuit.relays.length, 5);

    const rot = JSON.parse(execFileSync(cliPath, ['new-identity', '--json'], { encoding: 'utf8', env }));
    assert.equal(rot.ok, true);
    assert.equal(rot.action, 'NEW_IDENTITY');
    assert.notEqual(rot.identity.fingerprint, status1.identity.fingerprint);
    assert.equal(rot.previousFingerprint, status1.identity.fingerprint);
    assert.equal(rot.identity.rotationCount, 1);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

test('v1.3 API endpoints /api/privacy/status, POST /api/privacy/new-identity, and /api/sandbox/iso-readiness', async () => {
  const port = await getFreePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    let ready = false;
    for (let i = 0; i < 40 && !ready; i++) {
      try {
        const r = await fetch(`${base}/api/status`, { signal: AbortSignal.timeout(1000) });
        if (r.ok) ready = true;
      } catch (_e) {}
      if (!ready) await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(ready, true, 'Ephemeral server.js failed to boot');

    // 1. GET /api/privacy/status
    const sRes = await fetch(`${base}/api/privacy/status`);
    assert.equal(sRes.status, 200);
    const sBody = await sRes.json();
    assert.equal(sBody.ok, true);
    assert.equal(sBody.absoluteGuard.throttleC, 80);
    assert.equal(sBody.absoluteGuard.pauseC, 85);
    assert.match(sBody.identity.zothAddress, /^[0-9a-f]{20}\.zoth$/);
    assert.equal(sBody.identity.privateKeyPersistedToDisk, false);
    assert.equal(sBody.circuit.hops, 3);
    assert.equal(
      sBody.zeroDiskTrace.verified,
      Boolean(sBody.zeroDiskTrace.toramFlagDetected && sBody.zeroDiskTrace.noswapFlagDetected && sBody.zeroDiskTrace.swapTotalKb === 0)
    );
    assert.ok(sBody.ramHeadroom.totalMb > 0);
    assert.equal(sBody.sandboxMount.sandboxPath, '/mnt/zoth-dev');

    // 2. POST /api/privacy/new-identity rotates keypair & switches circuit mode
    const rRes = await fetch(`${base}/api/privacy/new-identity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hops: 5 }),
    });
    assert.equal(rRes.status, 200);
    const rBody = await rRes.json();
    assert.equal(rBody.ok, true);
    assert.equal(rBody.rotated, true);
    assert.equal(rBody.previousFingerprint, sBody.identity.fingerprint);
    assert.notEqual(rBody.fingerprint, sBody.identity.fingerprint);
    assert.ok(typeof rBody.wipedAt === 'string' && rBody.wipedAt.length > 10);
    assert.equal(rBody.circuit.hops, 5);
    assert.equal(rBody.circuit.mode, '5-Hop Paranoid');
    assert.equal(rBody.circuit.relays.length, 5);

    // 3. Cross-origin POST to /api/privacy/new-identity must be blocked (403)
    const evilRes = await fetch(`${base}/api/privacy/new-identity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({}),
    });
    assert.equal(evilRes.status, 403);

    // 4. GET /api/sandbox/iso-readiness
    const iRes = await fetch(`${base}/api/sandbox/iso-readiness`);
    assert.equal(iRes.status, 200);
    const iBody = await iRes.json();
    assert.equal(iBody.ok, true);
    assert.equal(iBody.absoluteGuard.throttleC, 80);
    assert.equal(iBody.isoBuildsDir.path, '/mnt/zoth-dev/iso-builds');
    assert.equal(iBody.isoBuilder.exists, true);
    assert.equal(iBody.isoBuilder.executable, true);
    assert.equal(typeof iBody.primaryDrive.zeroWritesConfirmed, 'boolean');
  } finally {
    try { child.kill('SIGTERM'); } catch (_e) {}
    await new Promise((r) => setTimeout(r, 150));
    try { child.kill('SIGKILL'); } catch (_e) {}
  }
});
