import { QN_SRC, stableId } from './dom.mjs';
import { define, blocked, finding, test, join, mkdirSync, writeFileSync, redact } from '../lib.mjs';
import { authorize, targetOfRunDir } from '../../orchestrator/policy.mjs';
import { guardedContext } from './auth.mjs';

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
  const ctx = await guardedContext(browser, {}, { config, runDir, target }), policyBlocked = ctx.qnPolicyBlocked;
  const status = async (u) => { if (!linkStatus.has(u)) { try { const r = await ctx.request.get(u, { timeout: tmo }); linkStatus.set(u, r.status()); } catch { linkStatus.set(u, 0); } } return linkStatus.get(u); };
  const slug = (u) => (new URL(u).pathname.replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'home');
  let n = 0;
  const add = (type, name, source, meta = {}, el = {}) => items.push({ type, name, source, meta, selector: el.sel ?? 'html', role: el.role ?? 'document', an: el.an ?? name });

  while (queue.length && seen.size < max) {
    const url = norm(queue.shift());
    if (seen.has(url)) continue;
    seen.add(url);
    const route = new URL(url).pathname;
    const page = await ctx.newPage(), consoleErrs = [];
    const push = (t, extra = {}) => tests.push(Object.assign(t, { page: route }, extra));
    const f0 = findings.length, t0 = tests.length;
    const done = async () => { // trace/video of this page, kept only if a behavioural check failed: axe and spacing
      // findings are static DOM checks that already carry the HTML, and nearly every real page has one
      const hit = [...findings.slice(f0), ...tests.slice(t0).filter((t) => t.status === 'FAILED')].filter((x) => !['accessibility', 'design-consistency'].includes(x.category));
      const ev = await ctx.qnCapture(page, `crawl${route}`, hit.length > 0);
      for (const x of ev.length ? hit : []) x.evidence = [...(x.evidence ?? []), ...ev];
    };
    page.on('console', (m) => m.type() === 'error' && consoleErrs.push(m.text()));
    page.on('pageerror', (e) => consoleErrs.push(e.message));
    let resp;
    try { resp = await page.goto(url, { timeout: tmo, waitUntil: 'load' }); } catch (e) { push(test(`web.load.${route}`, 'functional', 'FAILED', redact(e.message))); await done(); continue; }
    const code = resp?.status() ?? 0;
    const title = await page.title(); add('page', route, 'runtime', { status: code, title }, { sel: 'html', role: 'document', an: title });
    if (code >= 400) { await done(); continue; } // broken-link finding is raised by the referrer check

    await page.evaluate(QN_SRC);
    const d = await page.evaluate(() => {
      const { sel, role, an, vis } = window.__qn, E = (e) => ({ sel: sel(e), role: role(e), an: an(e) });
      const lab = (e) => e.labels?.[0]?.innerText || e.getAttribute('aria-label') || e.placeholder || '';
      return {
        links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: a.innerText.trim(), el: E(a) })),
        buttons: [...document.querySelectorAll('button,[role=button],input[type=submit]')].map((b) => { const s = getComputedStyle(b); return { text: (b.innerText || b.value || '').trim(), mr: s.marginRight, ml: s.marginLeft, pad: s.padding, el: E(b) }; }),
        forms: [...document.forms].map((f) => ({ action: f.getAttribute('action'), method: f.method, el: E(f) })),
        inputs: [...document.querySelectorAll('input,select,textarea')].map((i) => ({ type: i.type, name: i.name, label: lab(i), el: E(i) })),
        texts: [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && vis(e) && !['SCRIPT', 'STYLE'].includes(e.tagName)).map((e) => ({ t: e.innerText?.trim(), el: E(e) })).filter((x) => x.t),
        bodyText: document.body.innerText,
      };
    });
    d.links.forEach((l) => add('link', l.href, route, { text: l.text }, l.el));
    d.buttons.forEach(({ el, ...b }) => add('button', b.text, route, b, el));
    d.forms.forEach(({ el, ...f }) => add('form', f.action || route, route, f, el));
    d.inputs.forEach(({ el, ...i }) => add('input', i.name || i.type, route, i, el));
    const uniq = [...new Map(d.texts.map((x) => [x.t, x])).values()];
    uniq.forEach((x) => add('text', x.t.slice(0, 200), route, {}, x.el));
    strings[route] = uniq.map((x) => x.t);
    const sels = new Set(items.filter((i) => i.source === route).map((i) => i.selector));

    for (const l of d.links) {
      let u; try { u = norm(l.href); } catch { continue; }
      if (!/^https?:/.test(u)) continue;
      if (new URL(u).origin === origin) { if (!seen.has(u)) queue.push(u); }
      if (new URL(u).origin === origin) {
        const st = await status(u);
        push(test(`web.link.${route}.${u}`, 'functional', st >= 400 || st === 0 ? 'FAILED' : 'PASSED', `HTTP ${st}`), { _k: ['link', route, l.el.sel] });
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
      // axe nodes -> the closest inventoried element (self or ancestor), so each violation is traceable to an item.
      const hits = await page.evaluate(({ vs, sels }) => vs.flatMap((v) => v.nodes.map((n, k) => { let e = null; try { e = document.querySelector(n.target.find((x) => typeof x === 'string')); } catch {} while (e && !sels.includes(window.__qn.sel(e))) e = e.parentElement; return e ? { rule: v.id, k, sel: window.__qn.sel(e) } : null; })).filter(Boolean), { vs: ax.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target })) })), sels: [...sels] });
      for (const h of hits) push(test(`web.a11y.${route}.${h.rule}.${h.k}`, 'accessibility', 'FAILED', `axe ${h.rule}`, { _k: [null, route, h.sel] }));
      for (const v of ax.violations) findings.push(finding({ title: `axe: ${v.id} - ${v.help}`, category: 'accessibility', classification: 'CONFIRMED_DEFECT', confidence: 0.9, severity: { critical: 'S1', serious: 'S2', moderate: 'S3', minor: 'S4' }[v.impact] || 'S3', route, feature: v.id, expected: v.description, actual: redact(v.nodes.slice(0, 3).map((x) => x.html).join(' ')).slice(0, 400), remediation: v.helpUrl }));
    } catch (e) { push(test(`web.a11y.${route}`, 'accessibility', 'BLOCKED', e.message)); }
    push(test(`web.console.${route}`, 'functional', consoleErrs.length ? 'FAILED' : 'PASSED', `${consoleErrs.length} errors`));
    n++;
    await done();
  }
  const ver = browser.version(); await ctx.close(); await browser.close();
  writeFileSync(join(evDir, 'strings.json'), JSON.stringify(strings, null, 2));
  // Runtime ids carry an R so they never clash with static discovery ids (static wins on clash in coverage).
  // Ids are stable: hash of route + role + accessible name + selector path (see dom.mjs). Collisions get -2, -3...
  const used = new Set(), byKey = new Map();
  for (const it of items) {
    const route = it.type === 'page' ? it.name : it.source;
    let id = stableId(it.type, route, it.role, it.an, it.selector), k = 1;
    while (used.has(id)) id = `${stableId(it.type, route, it.role, it.an, it.selector)}-${++k}`;
    used.add(id); it.id = id; delete it.an;
    if (!byKey.has(`${route}|${it.selector}`) || it.type !== 'text') byKey.set(`${route}|${it.selector}`, id);
  }
  // Each test carries the itemId of the element it exercised (via _k route+selector); otherwise the page.
  const pageId = new Map(items.filter((i) => i.type === 'page').map((i) => [i.name, i.id]));
  for (const t of tests) { t.itemId = (t._k && byKey.get(`${t._k[1]}|${t._k[2]}`)) || pageId.get(t.page) || null; delete t._k; }
  return { tool: 'playwright', toolVersion: ver, tests, findings, meta: { inventory: items, pages: n, ...(policyBlocked.length ? { policyBlocked: policyBlocked.slice(0, 50).map((b) => ({ url: redact(b.url), reason: redact(b.reason) })) } : {}) } };
}, import.meta.url);
