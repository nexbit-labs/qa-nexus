import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { deflateSync } from 'node:zlib';
import { start } from '../fixtures/webgaps/server.mjs';
import { run as auth } from '../../adapters/web/auth.mjs';
import { run as visual, diffRatio } from '../../adapters/web/visual.mjs';
import { run as matrix } from '../../adapters/web/matrix.mjs';
import { run as rbac } from '../../adapters/web/rbac.mjs';
import { run as gen } from '../../adapters/web/gen-regression.mjs';

let fx, tgt, runDir;
const routes = ['/', '/about', '/dash', '/admin', '/bad'];
const roles = [
  { name: 'admin', loginUrl: '/login', steps: [{ fill: '#user', valueEnv: 'FX_ADMIN_USER' }, { fill: '#pass', valueEnv: 'FX_ADMIN_PASS' }, { click: '#go' }] },
  { name: 'alice', loginUrl: '/login', steps: [{ fill: '#user', valueEnv: 'FX_ALICE_USER' }, { fill: '#pass', valueEnv: 'FX_ALICE_PASS' }, { click: '#go' }] },
  { name: 'ghost', loginUrl: '/login', steps: [{ fill: '#user', valueEnv: 'FX_GHOST_USER' }] },
];
Object.assign(process.env, { FX_ADMIN_USER: 'admin', FX_ADMIN_PASS: 'x-pass-1', FX_ALICE_USER: 'alice', FX_ALICE_PASS: 'x-pass-2' });
delete process.env.FX_GHOST_USER;

before(async () => {
  fx = await start();
  // target lives under the repo so generated specs can resolve `playwright/test`; .qa-nexus/ is gitignored
  tgt = mkdtempSync(join(process.cwd(), 'tests', 'fixtures', 'webgaps', 'tgt-'));
  runDir = join(tgt, '.qa-nexus', 'runs', 'r1'); mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'inventory.json'), JSON.stringify({ items: [
    ...routes.map((n, i) => ({ id: `ROUTE-00${i}`, type: 'route', name: n, source: 'x', meta: {} })),
    { id: 'ROUTE-009', type: 'route', name: '/users/:id', source: 'x', meta: {} },
    { id: 'BUTTON-001', type: 'button', name: 'Click', source: 'x', meta: { route: '/about', selector: '#b' } },
    { id: 'TEXT-001', type: 'text', name: 'Home', source: 'x', meta: { route: '/' } },
  ] }));
});
after(() => { fx?.close(); rmSync(tgt, { recursive: true, force: true }); });

test('png diff: identical 0, different >0', () => {
  // 2x1 RGB PNGs built by hand (filter 0)
  const png = (px) => { const ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); return b; };
    const h = Buffer.alloc(13); h.writeUInt32BE(2, 0); h.writeUInt32BE(1, 4); h[8] = 8; h[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', deflateSync(Buffer.from([0, ...px]))), ch('IEND', Buffer.alloc(0))]); };
  assert.equal(diffRatio(png([0, 0, 0, 255, 255, 255]), png([0, 0, 0, 255, 255, 255])), 0);
  assert.equal(diffRatio(png([0, 0, 0, 255, 255, 255]), png([0, 0, 0, 0, 0, 0])), 0.5);
});

test('auth: logs in, saves state 0600, BLOCKED on missing env, no secrets in results', async () => {
  const r = await auth({ runDir, baseUrl: fx.url, config: { roles } });
  const by = Object.fromEntries(r.tests.map((t) => [t.id, t]));
  assert.equal(by['web.auth.admin'].status, 'PASSED');
  assert.equal(by['web.auth.alice'].status, 'PASSED');
  assert.equal(by['web.auth.ghost'].status, 'BLOCKED');
  assert.match(by['web.auth.ghost'].message, /FX_GHOST_USER/);
  const state = join(runDir, 'auth', 'admin.json');
  if (process.platform === 'win32') { // no POSIX modes on NTFS: the ACL must be owner-only (inheritance removed, no Everyone/Users)
    const acl = execFileSync('icacls', [state], { encoding: 'utf8' });
    assert.ok(acl.includes(process.env.USERNAME), acl);
    assert.ok(!/Everyone|BUILTIN\\Users|Authenticated Users/.test(acl), acl);
  } else assert.equal(statSync(state).mode & 0o777, 0o600);
  assert.ok(!readFileSync(join(runDir, 'results', 'web.auth.json'), 'utf8').includes('x-pass'));
});

test('rbac: passes on matches, flags allow/deny mismatch, BLOCKED for role without state', async () => {
  const rules = [
    { role: 'admin', route: '/admin', expect: 'allow' },
    { role: 'alice', route: '/admin', expect: 'deny' },
    { role: 'anonymous', route: '/dash', expect: 'deny' },
    { role: 'alice', route: '/dash', expect: 'deny' }, // mismatch: alice may see dash
    { role: 'alice', route: '/admin', expect: 'allow' }, // mismatch: denied but expected allow
    { role: 'ghost', route: '/dash', expect: 'allow' },
  ];
  const r = await rbac({ runDir, baseUrl: fx.url, config: { rbac: rules } });
  assert.deepEqual(r.tests.map((t) => t.status), ['PASSED', 'PASSED', 'PASSED', 'FAILED', 'FAILED', 'BLOCKED']);
  assert.equal(r.findings.length, 2);
  assert.equal(r.findings[0].severity, 'S1');
  assert.equal(r.status, 'FAILED');
  for (const f of r.findings) assert.ok(f.evidence.some((e) => e.endsWith('.trace.zip') && existsSync(join(runDir, e))), 'rbac mismatch keeps a trace');
  assert.ok(r.tests.filter((t) => t.status === 'PASSED').every((t) => !t.evidence));
});

test('visual: first run SKIPPED + baseline, second PASSED, change FAILED, mask hides change', async () => {
  const cfg = (mask = []) => ({ routes: ['/', '/about'], visual: { viewports: [375], mask } });
  const a = await visual({ runDir, baseUrl: fx.url, config: cfg(['#clock']) });
  assert.equal(a.status, 'SKIPPED');
  assert.ok(existsSync(join(tgt, '.qa-nexus', 'baselines', 'index@375.png')));
  const b = await visual({ runDir, baseUrl: fx.url, config: cfg(['#clock']) }); // clock text differs but is masked
  assert.equal(b.status, 'PASSED', JSON.stringify(b.tests));
  await fetch(`${fx.url}/__shade?c=%23f00`);
  const c = await visual({ runDir, baseUrl: fx.url, config: cfg(['#clock']) });
  assert.equal(c.status, 'FAILED');
  assert.equal(c.findings.length, 1);
  assert.ok(c.findings[0].evidence.some((e) => e.endsWith('.trace.zip') && existsSync(join(runDir, e))), 'visual failure keeps a trace');
  assert.equal(c.tests.find((t) => t.id.includes('about')).status, 'PASSED');
  await fetch(`${fx.url}/__shade?c=%23fff`);
});

test('matrix: flags console error + overflow, offline reload not blank, missing browser BLOCKED', async () => {
  const r = await matrix({ runDir, baseUrl: fx.url, config: { routes: ['/about', '/bad'], browsers: ['chromium', 'webkit', 'netscape'], matrix: { profiles: ['online', 'offline', 'slow-3g'], maxRoutes: 2, slowDelayMs: 50 } } });
  const get = (id) => r.tests.find((t) => t.id === id);
  assert.equal(get('web.matrix.chromium.online.about').status, 'PASSED');
  assert.equal(get('web.matrix.chromium.online.bad').status, 'FAILED');
  assert.match(get('web.matrix.chromium.online.bad').message, /console errors.*overflow/);
  assert.equal(get('web.matrix.chromium.offline.about').status, 'PASSED');
  assert.equal(get('web.matrix.chromium.slow-3g.about').status, 'PASSED');
  assert.equal(get('web.matrix.webkit.offline.about').status, 'PASSED');
  assert.equal(get('web.matrix.netscape').status, 'BLOCKED');
  // failure evidence: the failing page keeps a trace referenced from its finding; the passing page keeps nothing
  assert.ok(get('web.matrix.chromium.online.bad').evidence.every((e) => existsSync(join(runDir, e))) && get('web.matrix.chromium.online.bad').evidence.some((e) => e.endsWith('.trace.zip')));
  assert.ok(r.findings.find((f) => f.title === '/bad fails smoke in chromium (online)').evidence.length);
  assert.ok(!get('web.matrix.chromium.online.about').evidence);
  assert.deepEqual(readdirSync(join(runDir, 'evidence', 'web', 'capture')).filter((f) => f.includes('about')), []);
});

test('gen-regression: writes only under .qa-nexus/regression, specs actually pass', async () => {
  const before = readdirSync(tgt).sort();
  const r = await gen({ runDir, baseUrl: fx.url, config: {} });
  assert.equal(r.status, 'PASSED');
  assert.deepEqual(readdirSync(tgt).sort(), before); // nothing new next to target's own files
  const dir = join(tgt, '.qa-nexus', 'regression');
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.spec.mjs')).length, 5); // dynamic route skipped
  assert.match(readFileSync(join(dir, 'about.spec.mjs'), 'utf8'), /#b/);
  // async: the fixture server shares this process, spawnSync would deadlock it. Expected failures: /bad (console error), /admin (403 anonymous)
  const p = await promisify(execFile)(process.execPath, [join(createRequire(import.meta.url).resolve('playwright/package.json'), '..', 'cli.js'), 'test', '-c', join(dir, 'playwright.config.mjs'), '--reporter=line', '--timeout=10000'], { env: { ...process.env, QA_BASE_URL: fx.url }, cwd: process.cwd() }).catch((e) => e);
  const o = p.stdout + p.stderr;
  assert.match(o, /2 failed/, o);
  assert.match(o, /3 passed/, o);
});
