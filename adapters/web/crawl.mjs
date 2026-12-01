import { define, blocked, finding, test, join, mkdirSync, writeFileSync, redact } from '../lib.mjs';
import { authorize, guardBrowserContext, targetOfRunDir } from '../../orchestrator/policy.mjs';

export const run = define('web.crawl', async ({ runDir, baseUrl, config, target }) => {
  if (!baseUrl) return { tool: 'playwright', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  target ??= targetOfRunDir(runDir);
  const allowed = authorize({ action: 'navigate', url: baseUrl, config, target });
  if (!allowed.allow) return { tool: 'playwright', status: 'BLOCKED', blocker: `policy: ${allowed.reason}`, tests: [], findings: [] };
  let pw, AxeBuilder;
  try { pw = await import('playwright'); AxeBuilder = (await import('@axe-core/playwright')).default; }
  catch { return blocked('playwright', 'npm i playwright @axe-core/playwright && npx playwright install chromium'); }
  let browser;
  try { browser = await pw.chromium.launch(); }
  catch (e) { return blocked('playwright', 'npx playwright install chromium'); }

  const origin = new URL(baseUrl).origin, max = config.crawl?.maxPages ?? 50, tmo = config.timeouts?.pageMs ?? 30000;
  const vps = config.viewports?.length ? config.viewports : [375, 1280];
  const evDir = join(runDir, 'evidence', 'web'); mkdirSync(evDir, { recursive: true });
  const findings = [], tests = [], items = [], strings = {}, seen = new Set(), queue = [baseUrl], linkStatus = new Map();
  const norm = (u) => { const x = new URL(u); x.hash = ''; return x.href; };
  const ctx = await browser.newContext();
  const policyBlocked = await guardBrowserContext(ctx, { config, target });
  const status = async (u) => { if (!linkStatus.has(u)) { try { const r = await ctx.request.get(u, { timeout: tmo }); linkStatus.set(u, r.status()); } catch { linkStatus.set(u, 0); } } return linkStatus.get(u); };
  const slug = (u) => (new URL(u).pathname.replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'home');
  let n = 0;
  const add = (type, name, source, meta = {}) => items.push({ type, name, source, meta });

  while (queue.length && seen.size < max) {
    const url = norm(queue.shift());
    if (seen.has(url)) continue;
    seen.add(url);
    const route = new URL(url).pathname;
    const page = await ctx.newPage(), consoleErrs = [];
    const push = (t, extra = {}) => tests.push(Object.assign(t, { page: route }, extra));
    page.on('console', (m) => m.type() === 'error' && consoleErrs.push(m.text()));
    page.on('pageerror', (e) => consoleErrs.push(e.message));
    let resp;
    try { resp = await page.goto(url, { timeout: tmo, waitUntil: 'load' }); } catch (e) { push(test(`web.load.${route}`, 'functional', 'FAILED', redact(e.message))); await page.close(); continue; }
    const code = resp?.status() ?? 0;
    add('page', route, 'runtime', { status: code, title: await page.title() });
    if (code >= 400) { await page.close(); continue; } // broken-link finding is raised by the referrer check

    const d = await page.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const lab = (e) => e.labels?.[0]?.innerText || e.getAttribute('aria-label') || e.placeholder || '';
      return {
        links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: a.innerText.trim() })),
        buttons: [...document.querySelectorAll('button,[role=button],input[type=submit]')].map((b) => { const s = getComputedStyle(b); return { text: (b.innerText || b.value || '').trim(), mr: s.marginRight, ml: s.marginLeft, pad: s.padding }; }),
        forms: [...document.forms].map((f) => ({ action: f.getAttribute('action'), method: f.method })),
        inputs: [...document.querySelectorAll('input,select,textarea')].map((i) => ({ type: i.type, name: i.name, label: lab(i) })),
        texts: [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && vis(e) && !['SCRIPT', 'STYLE'].includes(e.tagName)).map((e) => e.innerText?.trim()).filter(Boolean),
        bodyText: document.body.innerText,
      };
    });
    d.links.forEach((l) => add('link', l.href, route, { text: l.text }));
    d.buttons.forEach((b) => add('button', b.text, route, b));
    d.forms.forEach((f) => add('form', f.action || route, route, f));
    d.inputs.forEach((i) => add('input', i.name || i.type, route, i));
    [...new Set(d.texts)].forEach((t) => add('text', t.slice(0, 200), route));
    strings[route] = [...new Set(d.texts)];

    for (const l of d.links) {
      let u; try { u = norm(l.href); } catch { continue; }
      if (!/^https?:/.test(u)) continue;
      if (new URL(u).origin === origin) { if (!seen.has(u)) queue.push(u); }
      if (new URL(u).origin === origin) {
        const st = await status(u);
        push(test(`web.link.${route}.${u}`, 'functional', st >= 400 || st === 0 ? 'FAILED' : 'PASSED', `HTTP ${st}`), { href: l.href });
        if (st >= 400 || st === 0) findings.push(finding({ title: `Broken link ${new URL(u).pathname} (${st})`, category: 'functional', classification: 'CONFIRMED_DEFECT', confidence: 0.95, severity: 'S2', priority: 'P1', route, feature: 'navigation', expected: 'link target returns 2xx/3xx', actual: `HTTP ${st}`, steps: [`open ${route}`, `follow "${l.text}"`], remediation: 'Fix or remove the link.' }));
      }
    }
    if (consoleErrs.length) findings.push(finding({ title: 'Console error on page load', category: 'functional', classification: 'CONFIRMED_DEFECT', confidence: 0.9, severity: 'S3', route, expected: 'no console errors', actual: redact(consoleErrs.join(' | ')).slice(0, 500) }));
    const mrs = [...new Set(d.buttons.map((b) => b.mr))];
    if (d.buttons.length > 1 && mrs.length > 1) findings.push(finding({ title: 'Inconsistent button spacing', category: 'design-consistency', severity: 'S4', priority: 'P3', confidence: 0.7, route, expected: 'uniform spacing between buttons', actual: `margin-right values: ${mrs.join(', ')}` }));

    for (const w of vps) {
      await page.setViewportSize({ width: w, height: 800 });
      const shot = join('evidence', 'web', `${slug(url)}.${w}.png`);
      await page.screenshot({ path: join(runDir, shot), fullPage: true }).catch(() => {});
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      const id = `web.overflow.${route}.${w}`;
      if (sw > w + 1) { push(test(id, 'responsive', 'FAILED', `scrollWidth ${sw} > ${w}`)); findings.push(finding({ title: `Horizontal overflow at ${w}px`, category: 'responsive', classification: 'CONFIRMED_DEFECT', confidence: 0.95, severity: 'S2', priority: 'P1', route, expected: `no horizontal scroll at ${w}px`, actual: `scrollWidth ${sw}px`, evidence: [shot] })); }
      else push(test(id, 'responsive', 'PASSED'));
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    try {
      const ax = await new AxeBuilder({ page }).analyze();
      push(test(`web.a11y.${route}`, 'accessibility', ax.violations.length ? 'FAILED' : 'PASSED', `${ax.violations.length} violations`));
      for (const v of ax.violations) findings.push(finding({ title: `axe: ${v.id} - ${v.help}`, category: 'accessibility', classification: 'CONFIRMED_DEFECT', confidence: 0.9, severity: { critical: 'S1', serious: 'S2', moderate: 'S3', minor: 'S4' }[v.impact] || 'S3', route, feature: v.id, expected: v.description, actual: redact(v.nodes.slice(0, 3).map((x) => x.html).join(' ')).slice(0, 400), remediation: v.helpUrl }));
    } catch (e) { push(test(`web.a11y.${route}`, 'accessibility', 'BLOCKED', e.message)); }
    push(test(`web.console.${route}`, 'functional', consoleErrs.length ? 'FAILED' : 'PASSED', `${consoleErrs.length} errors`));
    n++;
    await page.close();
  }
  const ver = browser.version(); await browser.close();
  writeFileSync(join(evDir, 'strings.json'), JSON.stringify(strings, null, 2));
  // Runtime ids carry an R so they never clash with static discovery ids (static wins on clash in coverage).
  const counters = {}; items.forEach((it) => (it.id = `${it.type.toUpperCase()}-R${String((counters[it.type] = (counters[it.type] || 0) + 1)).padStart(3, '0')}`));
  // Link each test to the item it exercised: link checks -> that link on that page, everything else -> the page.
  const pageId = new Map(items.filter((i) => i.type === 'page').map((i) => [i.name, i.id]));
  const linkId = new Map(items.filter((i) => i.type === 'link').map((i) => [`${i.source}|${i.name}`, i.id]));
  for (const t of tests) { t.itemId = (t.href && linkId.get(`${t.page}|${t.href}`)) || pageId.get(t.page) || null; delete t.href; }
  return { tool: 'playwright', toolVersion: ver, tests, findings, meta: { inventory: items, pages: n, ...(policyBlocked.length ? { policyBlocked: policyBlocked.slice(0, 50).map((b) => ({ url: redact(b.url), reason: redact(b.reason) })) } : {}) } };
}, import.meta.url);
