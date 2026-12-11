// Smoke pass per browser x network profile: loads, console errors, horizontal overflow; offline reload must show a real error page.
// config.browsers (chromium|firefox|webkit), config.matrix: {profiles: [online|offline|slow-3g], maxRoutes, slowDelayMs}
import { pathToFileURL } from 'node:url';
import { loadPlaywright, PW_BLOCKER, routesOf, slug, mkFinding, finish, cli, guardedContext } from './auth.mjs';

export async function run({ runDir, baseUrl, config = {} }) {
  const t0 = Date.now(); const tests = []; const findings = []; const A = 'web.matrix';
  const pw = await loadPlaywright();
  if (!pw) return finish(runDir, A, t0, tests, findings, { blocker: PW_BLOCKER });
  if (!baseUrl) return finish(runDir, A, t0, tests, findings, { blocker: 'no baseUrl: pass --base-url' });
  const m = { profiles: ['online', 'offline', 'slow-3g'], maxRoutes: 5, slowDelayMs: 400, ...config.matrix };
  const routes = (routesOf(runDir, config).length ? routesOf(runDir, config) : ['/']).slice(0, m.maxRoutes);
  const pageMs = config.timeouts?.pageMs ?? 30000;
  for (const bname of config.browsers?.length ? config.browsers : ['chromium']) {
    let browser;
    try { browser = await pw[bname].launch({ timeout: 15000 }); } catch (e) {
      tests.push({ id: `web.matrix.${bname}`, itemId: null, category: 'cross-browser', status: 'BLOCKED', durationMs: 0, message: `${bname} unavailable (not installed or failed to launch): npx playwright install ${bname}` }); continue;
    }
    try {
      for (const profile of m.profiles) for (const route of routes) {
        const id = `web.matrix.${bname}.${profile}.${slug(route)}`; const s0 = Date.now();
        const ctx = await guardedContext(browser, { baseURL: baseUrl }, { config, runDir }); const page = await ctx.newPage(); page.setDefaultTimeout(pageMs);
        const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (c) => c.type() === 'error' && errs.push(c.text()));
        const problems = []; const cat = bname === 'chromium' ? 'network' : 'cross-browser';
        try {
          // ponytail: slow-3g = per-request delay via route(), no bandwidth cap; add CDP emulation for chromium if needed
          if (profile === 'slow-3g') await ctx.route('**/*', async (r) => { await new Promise((x) => setTimeout(x, m.slowDelayMs)); r.fallback().catch(() => {}); }); // fallback: the policy guard still runs
          const res = await page.goto(route);
          if (res && res.status() >= 400) problems.push(`HTTP ${res.status()}`);
          if (profile === 'offline') {
            await ctx.setOffline(true);
            await page.reload().catch(() => {}); // browsers' own error page is acceptable; blank is not
            const shown = await page.evaluate(() => (document.body?.innerText ?? '').trim().length + document.title.length).catch(() => 1);
            const blank = !shown && !page.url().startsWith('chrome-error') && !page.url().startsWith('about:neterror');
            if (blank) problems.push('blank page when reloaded offline');
          } else {
            if (errs.length) problems.push(`console errors: ${errs.slice(0, 3).join(' | ').slice(0, 300)}`);
            const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => 0);
            if (over > 1) problems.push(`horizontal overflow ${over}px`);
          }
        } catch (e) { problems.push(String(e.message).split('\n')[0]); }
        const evidence = await ctx.qnCapture(page, `matrix.${bname}.${profile}${route}`, problems.length > 0); await ctx.close();
        tests.push({ id, itemId: null, category: cat, status: problems.length ? 'FAILED' : 'PASSED', durationMs: Date.now() - s0, message: problems.join('; '), ...(evidence.length ? { evidence } : {}) });
        if (problems.length) findings.push(mkFinding({ title: `${route} fails smoke in ${bname} (${profile})`, description: problems.join('; '), category: profile === 'online' ? 'cross-browser' : 'network', route, platform: 'web', expected: 'loads cleanly, no console errors, no overflow; sensible error offline', actual: problems.join('; '), evidence, reportedBy: A, confidence: 0.75 }));
      }
    } finally { await browser.close(); }
  }
  return finish(runDir, A, t0, tests, findings);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli(run);
