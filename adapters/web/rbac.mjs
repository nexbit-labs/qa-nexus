// Role x route access matrix. config.rbac: [{role, route, expect: "allow"|"deny"}]; role "anonymous" = no login.
// Denied = HTTP >= 400 or redirected to a different path. Needs auth.mjs to have produced <runDir>/auth/<role>.json.
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadPlaywright, PW_BLOCKER, authFile, contextFor, mkFinding, finish, cli, slug } from './auth.mjs';

export async function run({ runDir, baseUrl, config = {} }) {
  const t0 = Date.now(); const tests = []; const findings = []; const A = 'web.rbac';
  const pw = await loadPlaywright();
  if (!pw) return finish(runDir, A, t0, tests, findings, { blocker: PW_BLOCKER });
  if (!baseUrl) return finish(runDir, A, t0, tests, findings, { blocker: 'no baseUrl: pass --base-url' });
  const rules = config.rbac ?? [];
  if (!rules.length) return finish(runDir, A, t0, [{ id: A, itemId: null, category: 'auth', status: 'SKIPPED', durationMs: 0, message: 'no config.rbac rules' }], findings);
  const browser = await pw.chromium.launch();
  try {
    for (const { role = 'anonymous', route, expect } of rules) {
      const id = `web.rbac.${role}.${slug(route)}`; const s0 = Date.now();
      const done = (status, message) => tests.push({ id, itemId: null, category: 'auth', status, durationMs: Date.now() - s0, message });
      if (role !== 'anonymous' && !existsSync(authFile(runDir, role))) { done('BLOCKED', `no auth state for role ${role} (login blocked or auth not run)`); continue; }
      const ctx = await contextFor(browser, role, runDir, { baseURL: baseUrl }, config), page = await ctx.newPage(), f0 = findings.length;
      try {
        const res = await page.goto(route, { timeout: config.timeouts?.pageMs ?? 30000 });
        const finalPath = new URL(page.url()).pathname; const status = res?.status() ?? 0;
        const denied = status >= 400 || finalPath !== new URL(route, 'http://x').pathname;
        const actual = denied ? `denied (HTTP ${status}, landed on ${finalPath})` : `allowed (HTTP ${status})`;
        if (denied === (expect === 'deny')) { done('PASSED', actual); continue; }
        done('FAILED', `expected ${expect}, got ${actual}`);
        findings.push(mkFinding({
          title: expect === 'deny' ? `Role ${role} can access ${route}, expected deny` : `Role ${role} is denied ${route}, expected allow`,
          description: `RBAC matrix mismatch: expected ${expect}, observed ${actual}.`, category: 'auth', route, role,
          severity: expect === 'deny' ? 'S1' : 'S2', priority: expect === 'deny' ? 'P0' : 'P1',
          classification: expect === 'deny' ? 'CONFIRMED_DEFECT' : 'SUSPECTED_DEFECT', confidence: expect === 'deny' ? 0.85 : 0.7,
          expected: expect, actual, reportedBy: A, impact: expect === 'deny' ? 'Possible broken access control' : 'Legitimate users blocked',
        }));
      } catch (e) { done('FAILED', String(e.message).split('\n')[0]); } finally {
        const t = tests.at(-1), ev = await ctx.qnCapture(page, `rbac.${role}${route}`, t.status === 'FAILED');
        if (ev.length) for (const x of [t, ...findings.slice(f0)]) x.evidence = [...(x.evidence ?? []), ...ev];
        await ctx.close();
      }
    }
  } finally { await browser.close(); }
  return finish(runDir, A, t0, tests, findings);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli(run);
