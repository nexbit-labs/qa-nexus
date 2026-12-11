import { define, blocked, finding, test, join, readFileSync, existsSync, isLocal, redact } from '../lib.mjs';
import { QN_SRC, stableId } from './dom.mjs';
import { guardedContext } from './auth.mjs';

// web.interact: exercises every crawled element (keyboard focus, hover, click, form validation, input checks) and
// records disabled/empty/error/loading states. Every test carries the itemId of the element it touched.
// Safety: on non-local hosts not listed in config.allowMutations, button clicks are NOT_TESTED, forms are never
// submitted, and every non-GET/HEAD request is aborted by a route guard.
export const run = define('web.interact', async ({ runDir, baseUrl, config, target }) => {
  const f = runDir && join(runDir, 'results', 'web.crawl.json');
  if (!baseUrl || !f || !existsSync(f)) return { tool: 'playwright', status: 'SKIPPED', blocker: 'needs web.crawl results (run web.crawl first)', tests: [], findings: [] };
  const inv = (JSON.parse(readFileSync(f, 'utf8')).meta?.inventory ?? []).filter((i) => i.selector);
  let pw;
  try { pw = await import('playwright'); } catch { return blocked('playwright', 'npm i playwright && npx playwright install chromium'); }
  let browser;
  try { browser = await pw.chromium.launch(); } catch { return blocked('playwright', 'npx playwright install chromium'); }

  const host = new URL(baseUrl).hostname, tmo = config.timeouts?.pageMs ?? 30000;
  const am = config.allowMutations;
  const mutate = isLocal(baseUrl) || am === true || (Array.isArray(am) && am.includes(host));
  const why = `non-local host ${host}: clicks/submits can mutate state (set config.allowMutations to include it)`;
  const tests = [], findings = [], states = [];
  const ctx = await guardedContext(browser, {}, { config, runDir, target });
  if (!mutate) await ctx.route('**/*', (r) => (['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.fallback() : r.abort())); // fallback: the policy guard still runs
  const T = (id, cat, status, msg, item, extra = {}) => tests.push(test(id, cat, status, redact(msg ?? ''), { itemId: item.id, interaction: ['PASSED', 'FAILED'].includes(status), ...extra }));
  const NT = (id, cat, item, reason) => T(id, cat, 'NOT_TESTED', reason, item);

  for (const p of inv.filter((i) => i.type === 'page' && i.meta?.status >= 400)) NT(`web.interact.${p.id}`, 'functional', p, `HTTP ${p.meta.status}: error page, no content to interact with`);
  const routes = [...new Set(inv.filter((i) => i.type === 'page' && i.meta?.status < 400).map((i) => i.name))];
  for (const route of routes) {
    const url = new URL(route, baseUrl).href, pageItem = inv.find((i) => i.type === 'page' && i.name === route);
    const els = inv.filter((i) => i.source === route && ['link', 'button', 'input', 'form', 'text'].includes(i.type));
    const page = await ctx.newPage(), errs = [], f0 = findings.length, t0 = tests.length;
    const done = async () => { // trace/video of this page's sweep, kept only if one of its checks failed
      const failedTests = tests.slice(t0).filter((t) => t.status === 'FAILED'), ev = await ctx.qnCapture(page, `interact${route}`, findings.length > f0 || failedTests.length > 0);
      if (ev.length) for (const x of [...findings.slice(f0), ...failedTests]) x.evidence = [...(x.evidence ?? []), ...ev];
    };
    page.on('pageerror', (e) => errs.push(e.message));
    try { await page.goto(url, { timeout: tmo, waitUntil: 'load' }); await page.evaluate(QN_SRC); }
    catch (e) { for (const i of [pageItem, ...els]) NT(`web.interact.${i.id}`, 'functional', i, `page failed to load: ${e.message}`); await done(); continue; }
    const loc = (i) => page.locator(i.selector).first();
    const info = (i) => loc(i).evaluate((e) => ({ vis: window.__qn.vis(e), disabled: e.disabled || e.getAttribute('aria-disabled') === 'true', focusable: e.matches('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]:not([tabindex="-1"]),[role=button]'), tag: e.tagName, type: e.type, value: e.value ?? '', required: e.required, label: window.__qn.an(e), name: e.name || e.id || '' })).catch(() => null);
    const meta = new Map();
    for (const i of els) meta.set(i.id, await info(i));

    // 1. keyboard reachability: one Tab sweep, then a test per focusable element.
    const reached = new Set(), focusable = els.filter((i) => ['link', 'button', 'input'].includes(i.type));
    await page.evaluate(() => document.activeElement?.blur()).catch(() => {});
    for (let n = 0; n < focusable.length + 10; n++) {
      await page.keyboard.press('Tab');
      const s = await page.evaluate(() => (document.activeElement && document.activeElement !== document.body ? window.__qn.sel(document.activeElement) : null));
      if (s) { if (reached.has(s)) break; reached.add(s); }
    }
    for (const i of focusable) {
      const m = meta.get(i.id), id = `web.focus.${i.id}`;
      if (!m) NT(id, 'accessibility', i, 'element not found in DOM (selector stale)');
      else if (!m.vis) NT(id, 'accessibility', i, 'not visible');
      else if (m.disabled) T(id, 'accessibility', reached.has(i.selector) ? 'FAILED' : 'PASSED', reached.has(i.selector) ? 'disabled element is keyboard-focusable' : 'disabled element correctly skipped by Tab', i);
      else T(id, 'accessibility', reached.has(i.selector) ? 'PASSED' : 'FAILED', reached.has(i.selector) ? 'reachable with Tab' : 'not reachable with Tab', i);
    }
    for (const i of focusable) {
      const id = `web.focus.${i.id}`, t = tests.find((x) => x.id === id);
      if (t?.status === 'FAILED') findings.push(finding({ title: `Keyboard: ${i.type} "${(i.meta?.text || i.meta?.label || i.name || '').slice(0, 40)}" ${meta.get(i.id)?.disabled ? 'focusable while disabled' : 'not reachable with Tab'}`, category: 'accessibility', classification: 'CONFIRMED_DEFECT', confidence: 0.8, severity: 'S2', route, feature: 'keyboard', expected: 'every enabled interactive element is reachable by keyboard', actual: t.message, steps: [`open ${route}`, 'press Tab repeatedly'] }));
    }

    // 2. hover + click: links (same-origin click, external hover only), buttons (click only when mutation allowed).
    for (const i of els.filter((x) => x.type === 'link' || x.type === 'button')) {
      const m = meta.get(i.id);
      if (!m) { NT(`web.click.${i.id}`, 'functional', i, 'element not found in DOM (selector stale)'); continue; }
      if (!m.vis) { NT(`web.click.${i.id}`, 'functional', i, 'not visible'); continue; }
      if (m.disabled) { NT(`web.click.${i.id}`, 'functional', i, 'disabled'); continue; }
      try { await loc(i).hover({ timeout: 3000 }); T(`web.hover.${i.id}`, 'functional', 'PASSED', 'hover ok', i); }
      catch (e) { T(`web.hover.${i.id}`, 'functional', 'FAILED', `hover failed: ${e.message.split('\n')[0]}`, i); }
      if (i.type === 'link') {
        let dest; try { dest = new URL(i.name); } catch { dest = null; }
        if (!dest || dest.origin !== new URL(baseUrl).origin) { NT(`web.click.${i.id}`, 'functional', i, 'external or non-http link: hover only'); continue; }
      } else if (!mutate) { NT(`web.click.${i.id}`, 'functional', i, why); continue; }
      const before = errs.length;
      try {
        await Promise.all([page.waitForLoadState('load', { timeout: 3000 }).catch(() => {}), loc(i).click({ timeout: 3000 })]);
        const left = new URL(page.url()).pathname !== route;
        const bad = errs.length > before;
        T(`web.click.${i.id}`, 'functional', bad ? 'FAILED' : 'PASSED', bad ? `page error after click: ${errs.slice(before).join(' | ')}` : left ? `navigated to ${new URL(page.url()).pathname}` : 'clicked, no page error', i);
        if (left) { await page.goto(url, { timeout: tmo, waitUntil: 'load' }); await page.evaluate(QN_SRC); }
      } catch (e) {
        T(`web.click.${i.id}`, 'functional', 'FAILED', `click failed: ${e.message.split('\n')[0]}`, i);
        await page.goto(url, { timeout: tmo, waitUntil: 'load' }).catch(() => {}); await page.evaluate(QN_SRC).catch(() => {});
      }
    }

    // 3. inputs: label, type vs purpose, fill an invalid value and read native validity / aria-invalid.
    for (const i of els.filter((x) => x.type === 'input')) {
      const m = meta.get(i.id);
      if (!m) { NT(`web.input.${i.id}`, 'functional', i, 'element not found in DOM (selector stale)'); continue; }
      if (!m.vis && m.type !== 'hidden') { NT(`web.input.${i.id}`, 'functional', i, 'not visible'); continue; }
      if (m.disabled) { NT(`web.input.${i.id}`, 'functional', i, 'disabled'); continue; }
      const probs = [];
      if (!m.label) probs.push('no accessible name (label, aria-label or placeholder)');
      const wantsEmail = /e-?mail/i.test(m.name + m.label), wantsTel = /phone|tel/i.test(m.name + m.label);
      if (wantsEmail && m.type !== 'email') probs.push(`looks like an email field but type="${m.type}"`);
      if (wantsTel && m.type !== 'tel') probs.push(`looks like a phone field but type="${m.type}"`);
      let r = null;
      if (!['checkbox', 'radio', 'submit', 'button', 'reset', 'file', 'hidden', 'range', 'color'].includes(m.type) && m.tag !== 'SELECT') {
        const bad = m.type === 'email' ? 'not-an-email' : m.type === 'url' ? 'not a url' : m.type === 'number' ? '' : wantsEmail ? 'not-an-email' : '';
        try {
          await loc(i).fill(bad, { timeout: 3000 });
          r = await loc(i).evaluate((e) => ({ valid: e.checkValidity(), msg: e.validationMessage, aria: e.getAttribute('aria-invalid') }));
          await loc(i).fill(m.value, { timeout: 3000 });
        } catch (e) { probs.push(`fill failed: ${e.message.split('\n')[0]}`); }
        if (r && wantsEmail && r.valid) probs.push('accepted "not-an-email": no native validation');
      }
      const ok = !probs.length;
      T(`web.input.${i.id}`, 'functional', ok ? 'PASSED' : 'FAILED', ok ? `label ok${r ? `, invalid value ${r.valid ? 'allowed (no constraint)' : 'rejected: ' + r.msg}` : ''}` : probs.join('; '), i);
      if (probs.some((p) => /email|phone|accepted/.test(p))) findings.push(finding({ title: `Input "${m.name || m.label}" lacks validation (${probs.find((p) => /email|phone|accepted/.test(p))})`, category: 'functional', classification: 'SUSPECTED_DEFECT', confidence: 0.7, severity: 'S3', route, feature: 'form validation', expected: 'purpose-appropriate type and native validation', actual: probs.join('; '), steps: [`open ${route}`, `type an invalid value into "${m.name || m.label}"`] }));
    }

    // 4. forms: validate without submitting on non-local hosts; submit only when mutation is allowed.
    for (const i of els.filter((x) => x.type === 'form')) {
      const id = `web.form.${i.id}`;
      const v = await loc(i).evaluate((fm) => ({ valid: fm.checkValidity(), fields: fm.elements.length, required: [...fm.elements].filter((e) => e.required).length })).catch(() => null);
      if (!v) { NT(id, 'functional', i, 'element not found in DOM (selector stale)'); continue; }
      const submit = loc(i).locator('button:not([type=button]),input[type=submit]').first();
      if (!mutate) { T(id, 'functional', 'PASSED', `validated without submitting (${why}); constraints: ${v.required} required of ${v.fields} fields`, i); continue; }
      try {
        const req = page.waitForRequest((q) => q.method() === 'POST', { timeout: 3000 }).catch(() => null);
        await submit.click({ timeout: 3000 });
        const sent = await req;
        const resp = sent ? await sent.response().catch(() => null) : null;
        // Fields were left in their (empty/invalid) crawl state: a server accepting that means no validation anywhere.
        const accepted = !!sent && resp?.status() < 400;
        T(id, 'functional', accepted ? 'FAILED' : 'PASSED', sent ? `submitted empty/invalid form, server replied ${resp?.status()}` : 'submit blocked by client-side validation', i);
        if (accepted) findings.push(finding({ title: `Form ${i.name} accepted empty/invalid input (HTTP ${resp.status()})`, category: 'functional', classification: 'SUSPECTED_DEFECT', confidence: 0.7, severity: 'S3', route, feature: 'form validation', expected: 'invalid submission rejected client- or server-side', actual: `POST ${new URL(sent.url()).pathname} -> ${resp.status()}`, steps: [`open ${route}`, 'submit the form with empty fields'] }));
      } catch (e) { T(id, 'functional', 'FAILED', `submit failed: ${e.message.split('\n')[0]}`, i); }
      await page.goto(url, { timeout: tmo, waitUntil: 'load' }).catch(() => {}); await page.evaluate(QN_SRC).catch(() => {});
    }

    // 5. states: disabled, empty, error, loading -> `state` inventory items, each with a test.
    const st = await page.evaluate(() => {
      const q = window.__qn, out = [];
      const add = (state, e, ok, msg) => out.push({ state, sel: q.sel(e), role: q.role(e), an: q.an(e), ok, msg });
      document.querySelectorAll('button,input,select,textarea,[aria-disabled=true]').forEach((e) => { if (e.disabled || e.getAttribute('aria-disabled') === 'true') add('disabled', e, e.disabled || e.getAttribute('aria-disabled') === 'true', 'exposes disabled via attribute'); });
      document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]),textarea').forEach((e) => { if (!e.value) add('empty', e, !!q.an(e), q.an(e) ? 'empty field has an accessible name/placeholder' : 'empty field with no label or placeholder'); });
      document.querySelectorAll('[aria-invalid=true],[role=alert]').forEach((e) => { const d = e.getAttribute('aria-describedby') || e.getAttribute('aria-errormessage'); add('error', e, !!(e.getAttribute('role') === 'alert' ? e.innerText.trim() : d && document.getElementById(d.split(' ')[0])?.innerText.trim()), 'error state exposes a message'); });
      document.querySelectorAll('[aria-busy=true],[role=progressbar],.loading,.spinner').forEach((e) => add('loading', e, !!(q.an(e) || e.getAttribute('role')), 'loading state exposed to assistive tech'));
      return out;
    });
    for (const s of st) {
      const id = stableId('state', route, s.state + ':' + s.role, s.an, s.sel), of = els.find((x) => x.selector === s.sel);
      const item = { id, type: 'state', name: `${s.state}: ${s.an || s.sel}`.slice(0, 200), source: route, selector: s.sel, role: s.role, meta: { state: s.state, of: of?.id ?? null } };
      if (!states.some((x) => x.id === id)) states.push(item);
      T(`web.state.${id}`, 'functional', s.ok ? 'PASSED' : 'FAILED', `${s.state}: ${s.msg}`, item);
    }
    T(`web.interact.${pageItem.id}`, 'functional', errs.length ? 'FAILED' : 'PASSED', errs.length ? `${errs.length} page errors during interaction` : 'interaction sweep complete', pageItem);
    await done();
  }
  const ver = browser.version(); await ctx.close(); await browser.close();
  return { tool: 'playwright', toolVersion: ver, tests, findings, meta: { inventory: states, pages: routes.length, mutationsAllowed: mutate } };
}, import.meta.url);
