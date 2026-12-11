// Role login -> Playwright storageState at <runDir>/auth/<role>.json. Also hosts small helpers shared by the
// other web-gaps adapters (visual, matrix, rbac) so each stays one file.
// Env values are read from process.env only and never logged. State files hold live cookies, so they are
// chmod 600 inside the gitignored .qa-nexus/ dir and are never copied into results/findings.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { lockDown } from '../lib.mjs';
import { join, resolve, dirname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { redact } from '../../orchestrator/redact.mjs';
import { guardBrowserContext, targetOfRunDir } from '../../orchestrator/policy.mjs';

export const authFile = (runDir, role) => join(runDir, 'auth', `${String(role).replace(/[^\w.-]/g, '_')}.json`);
export const targetOf = (runDir, target) => resolve(target ?? join(runDir, '..', '..', '..'));
export const slug = (s) => String(s).replace(/^\/+|\/+$/g, '').replace(/[^\w.-]+/g, '_') || 'index';
export const readJson = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };

// Failure evidence: config.evidence.trace / .video = off | on-failure | always. Defaults: trace on-failure (staged by Playwright
// in an OS temp dir removed at browser.close(), saved to the run only when a check fails); video off (ffmpeg encodes every page even when the file is thrown away, and the
// trace already carries a screenshot filmstrip). Traces hold cookies, headers, request bodies and storage UNREDACTED:
// they stay under <runDir>/evidence (gitignored, chmod 600, pruned by evidence retention) and must not be shared outside.
const MODES = ['off', 'on-failure', 'always'];
export const captureMode = (config, kind) => (MODES.includes(config?.evidence?.[kind]) ? config.evidence[kind] : kind === 'trace' ? 'on-failure' : 'off');
const CAPTURE_DIR = join('evidence', 'web', 'capture');

/** New BrowserContext with the safety policy's route guard (host allowlist, redirects, mutation methods), and failure
 *  capture: call `await ctx.qnCapture(page, name, failed)` when a page's checks are done. It closes the page, keeps
 *  <name>.trace.zip / .webm under evidence/web/capture/ per config, and returns their run-relative paths (else []).
 *  Pages never passed to qnCapture keep nothing. One page at a time per context: trace chunks are per context. */
export async function guardedContext(browser, opts, { config = {}, runDir, target } = {}) {
  const tr = runDir ? captureMode(config, 'trace') : 'off', vid = runDir ? captureMode(config, 'video') : 'off';
  const tmp = vid !== 'off' && join(runDir, CAPTURE_DIR, `.tmp-${randomUUID()}`);
  const ctx = await browser.newContext(tmp ? { ...opts, recordVideo: { dir: tmp } } : opts);
  ctx.qnPolicyBlocked = await guardBrowserContext(ctx, { config, target: target ?? targetOfRunDir(runDir) });
  if (tr !== 'off') await ctx.tracing.start({ screenshots: true, snapshots: true });
  ctx.qnCapture = async (page, name, failed) => {
    const keep = (m) => m === 'always' || (m === 'on-failure' && failed), base = join(CAPTURE_DIR, slug(name)), out = [];
    const save = async (ext, write) => { const f = join(runDir, base + ext); mkdirSync(dirname(f), { recursive: true }); await write(f); lockDown(f); out.push(base + ext); };
    try { // evidence is best effort: a capture error never changes a test result
      if (tr !== 'off') { if (keep(tr)) await save('.trace.zip', (path) => ctx.tracing.stopChunk({ path })); else await ctx.tracing.stopChunk(); await ctx.tracing.startChunk(); }
      const v = page.video(); await page.close();
      if (v && keep(vid)) await save('.webm', (f) => v.saveAs(f));
      await v?.delete();
    } catch { await page.close().catch(() => {}); }
    return out;
  };
  const close = ctx.close.bind(ctx);
  ctx.close = async (o) => { try { await close(o); } finally { if (tmp) rmSync(tmp, { recursive: true, force: true }); } };
  return ctx;
}

// Static routes only: dynamic segments need real ids we do not have. Source: config.routes, else the repo's discovered routes,
// else the pages web.crawl reached (targets whose routes the static scan cannot see: Next.js outside the repo root, generated routers).
export function routesOf(runDir, config) {
  // config.appDir (multi-app runs): only routes declared inside that app; another app's /login would 404 on this baseUrl.
  const dir = config.appDir && config.appDir.replace(/^\.?\/|\/$/g, '') + '/';
  let fromInv = (readJson(join(runDir, 'inventory.json'), {}).items ?? []).filter((i) => i.type === 'route' && (!dir || i.source.startsWith(dir))).map((i) => i.name);
  if (!fromInv.some((r) => !/[:[{*]/.test(r))) fromInv = (readJson(join(runDir, 'results', 'web.crawl.json'), {}).meta?.inventory ?? []).filter((i) => i.type === 'page').map((i) => i.name);
  const all = (config.routes?.length ? config.routes : fromInv).filter((r) => typeof r === 'string' && r.startsWith('/') && !/[:[{*]/.test(r));
  return [...new Set(all)];
}

export async function loadPlaywright() {
  try { return await import('playwright'); } catch { return null; }
}
export const PW_BLOCKER = 'tool playwright not installed: npm install playwright && npx playwright install chromium';

export const mkFinding = (o) => ({
  id: null, classification: 'SUSPECTED_DEFECT', severity: 'S3', priority: 'P2', confidence: 0.7, verification: 'UNVERIFIED',
  platform: 'web', status: 'OPEN', steps: [], evidence: [], sourceFiles: [], duplicates: [],
  ...o,
  fingerprint: createHash('sha1').update([o.category, o.route ?? '', String(o.title).toLowerCase().replace(/\d+/g, '#')].join('|')).digest('hex'),
});

// Wraps the common result shape + writes results/<adapter>.json (redacted).
export function finish(runDir, adapter, startedAt, tests, findings, { blocker = null, tool = 'playwright' } = {}) {
  const has = (s) => tests.some((t) => t.status === s);
  const status = blocker ? 'BLOCKED' : has('FAILED') ? 'FAILED' : has('PASSED') ? 'PASSED' : has('BLOCKED') ? 'BLOCKED' : 'SKIPPED';
  let toolVersion = null;
  try { toolVersion = createRequire(import.meta.url)('playwright/package.json').version; } catch { /* optional */ }
  const out = redact({
    adapter, tool, toolVersion, status, blocker: blocker ?? (status === 'BLOCKED' ? tests.find((t) => t.status === 'BLOCKED')?.message ?? null : null),
    startedAt: new Date(startedAt).toISOString(), durationMs: Date.now() - startedAt, tests, findings,
  });
  mkdirSync(join(runDir, 'results'), { recursive: true });
  writeFileSync(join(runDir, 'results', `${adapter}.json`), JSON.stringify(out, null, 2));
  return out;
}

export function cli(run) {
  const a = process.argv.slice(2); const get = (k) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : undefined; };
  const runDir = get('run-dir'); if (!runDir) { console.error('usage: --run-dir <dir> [--base-url URL] [--target DIR] [--config FILE]'); process.exit(2); }
  const config = get('config') ? readJson(get('config'), {}) : {};
  run({ runDir: resolve(runDir), baseUrl: get('base-url') ?? config.baseUrl, target: get('target'), config })
    .then((r) => { console.log(`${r.adapter}: ${r.status} (${r.tests.length} tests, ${r.findings.length} findings)`); process.exit(0); }) // exit: a crashed browser child can keep the loop alive
    .catch((e) => { console.error(e); process.exit(1); });
}

/** Browser context for a role (reuse from other adapters). role null/'anonymous' -> fresh unauthenticated context.
 *  Throws if the role has no saved state (run auth first). */
export async function contextFor(browser, role, runDir, opts = {}, config = {}) {
  if (!role || role === 'anonymous') return guardedContext(browser, opts, { config, runDir });
  const f = authFile(runDir, role);
  if (!existsSync(f)) throw new Error(`no auth state for role "${role}" (auth adapter BLOCKED or not run)`);
  return guardedContext(browser, { ...opts, storageState: f }, { config, runDir });
}

/** Open the role's login page, run beforeSteps(page) (e.g. tick "remember me"), then its steps. Returns the login path. */
export async function login(page, role, beforeSteps) {
  await page.goto(role.loginUrl ?? '/login');
  const loginPath = new URL(page.url()).pathname;
  await beforeSteps?.(page);
  for (const s of role.steps ?? []) {
    if (s.goto) await page.goto(s.goto);
    else if (s.fill !== undefined || (s.selector && s.valueEnv)) await page.fill(s.selector ?? s.fill, process.env[s.valueEnv]);
    else if (s.click || s.selector) await page.click(s.selector ?? s.click);
  }
  await page.waitForLoadState('networkidle').catch(() => {});
  return loginPath;
}

export async function run({ runDir, baseUrl, target, config = {} }) {
  const t0 = Date.now(); const tests = []; const findings = [];
  const roles = config.roles ?? [];
  const pw = await loadPlaywright();
  if (!pw) return finish(runDir, 'web.auth', t0, tests, findings, { blocker: PW_BLOCKER });
  if (!baseUrl) return finish(runDir, 'web.auth', t0, tests, findings, { blocker: 'no baseUrl: pass --base-url' });
  if (!roles.length) return finish(runDir, 'web.auth', t0, [{ id: 'web.auth', itemId: null, category: 'auth', status: 'SKIPPED', durationMs: 0, message: 'no config.roles' }], findings);
  const browser = await pw.chromium.launch();
  try {
    for (const role of roles) {
      const id = `web.auth.${role.name}`; const s0 = Date.now();
      const envs = (role.steps ?? []).map((s) => s.valueEnv).filter(Boolean);
      const missing = envs.filter((e) => !process.env[e]);
      if (missing.length) { tests.push({ id, itemId: null, category: 'auth', status: 'BLOCKED', durationMs: 0, message: `missing env: ${missing.join(', ')}` }); continue; }
      const ctx = await guardedContext(browser, { baseURL: baseUrl }, { config, runDir, target }); const page = await ctx.newPage();
      try {
        page.setDefaultTimeout(config.timeouts?.pageMs ?? 30000);
        const loginPath = await login(page, role);
        if (new URL(page.url()).pathname === loginPath && !role.stayOnLoginUrl) {
          tests.push({ id, itemId: null, category: 'auth', status: 'FAILED', durationMs: Date.now() - s0, message: 'still on login page after steps' });
          findings.push(mkFinding({ title: `Login for role ${role.name} did not leave the login page`, description: 'After running the configured login steps the browser is still on the login URL; credentials may be wrong or login is broken.', category: 'auth', route: loginPath, role: role.name, actual: 'still on login page', expected: 'redirect to an authenticated page', reportedBy: 'web.auth', confidence: 0.6 }));
        } else {
          const f = authFile(runDir, role.name); mkdirSync(dirname(f), { recursive: true });
          await ctx.storageState({ path: f }); lockDown(f);
          tests.push({ id, itemId: null, category: 'auth', status: 'PASSED', durationMs: Date.now() - s0, message: 'storageState saved' });
        }
      } catch (e) {
        tests.push({ id, itemId: null, category: 'auth', status: 'FAILED', durationMs: Date.now() - s0, message: String(e.message).split('\n')[0] });
      } finally { await ctx.close(); } // never qnCapture here: a login trace records the typed password
    }
  } finally { await browser.close(); }
  return finish(runDir, 'web.auth', t0, tests, findings);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli(run);
