// UI states: force each data-driven page into empty, loading, error and long-data states by intercepting its own
// JSON GET calls (page.route), and check what the page shows. Read-only: only GET responses are replaced or delayed;
// everything else falls through to the policy guard. config.states: {delayMs, errorWaitMs, longLen, longItems, maxPages, role}
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadPlaywright, PW_BLOCKER, routesOf, mkFinding, finish, cli, authFile, guardedContext } from './auth.mjs';

const A = 'web.states';
const BAD = /\b(undefined|null|NaN)\b|\[object Object\]/;
const EMPTY = /\b(no|nothing|empty|none)\b[^.\n]{0,40}?\b(items?|results?|data|records?|found|yet|here|available|to show|matches)\b|get started|add (your|a) first|create (your|a) first/i;
const ERR = /error|went wrong|failed|unable|could ?n[o']t|try again|unavailable|problem/i;
const RETRY = /retry|try again|reload|refresh/i;
const LEAK = /\bat \S+ \(|Traceback|Exception:|\{"\w+"\s*:/;
const BUSY = '[aria-busy=true],[role=progressbar],[role=status],progress,.spinner,.loading,.skeleton,[class*=skeleton],[class*=spinner]';

// Page probe: visible text, busy indicator visible, retry control visible, visible button/link texts, horizontal overflow.
const probe = (page) => page.evaluate(([busy, retry]) => {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const rx = new RegExp(retry, 'i'), acts = [...document.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit]')].filter(vis);
  return {
    text: document.body?.innerText ?? '',
    busy: [...document.querySelectorAll(busy)].some(vis) || /loading|please wait|fetching/i.test(document.body?.innerText ?? ''),
    retry: acts.some((e) => rx.test(e.innerText || e.value || e.getAttribute('aria-label') || '')),
    actions: acts.map((e) => (e.innerText || e.value || e.getAttribute('aria-label') || '').trim()).filter(Boolean),
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
  };
}, [BUSY, RETRY.source]);

const emptied = (b) => (Array.isArray(b) ? [] : b && typeof b === 'object' ? Object.fromEntries(Object.entries(b).filter(([, v]) => Array.isArray(v)).map(([k]) => [k, []])) : b);
// Strings become one unbreakable word of `len` chars (spaces would let them wrap); top-level arrays grow to `n` items.
const longify = (b, len, n) => typeof b === 'string' ? (b.replace(/\s+/g, '') || 'x').repeat(len).slice(0, len)
  : Array.isArray(b) ? Array.from({ length: Math.max(n, b.length) }, (_, i) => longify(b[i % (b.length || 1)], len, 0)).filter((x) => x !== undefined)
  : b && typeof b === 'object' ? Object.fromEntries(Object.entries(b).map(([k, v]) => [k, longify(v, len, n)])) : b;

export async function run({ runDir, baseUrl, target, config = {} }) {
  const t0 = Date.now(); const tests = []; const findings = [];
  const pw = await loadPlaywright();
  if (!pw) return finish(runDir, A, t0, tests, findings, { blocker: PW_BLOCKER });
  if (!baseUrl) return finish(runDir, A, t0, tests, findings, { blocker: 'no baseUrl: pass --base-url' });
  const s = { delayMs: 3000, errorWaitMs: 3000, longLen: 300, longItems: 200, maxPages: 20, ...config.states };
  const routes = routesOf(runDir, config).slice(0, s.maxPages), tmo = config.timeouts?.pageMs ?? 30000;
  if (!routes.length) return finish(runDir, A, t0, [{ id: A, itemId: null, category: 'ui', status: 'SKIPPED', durationMs: 0, message: 'no routes in inventory/config' }], findings);
  const browser = await pw.chromium.launch();
  const ctx = await guardedContext(browser, { viewport: { width: 375, height: 800 }, baseURL: baseUrl,
    ...(s.role && existsSync(authFile(runDir, s.role)) ? { storageState: authFile(runDir, s.role) } : {}) }, { config, runDir, target });
  try {
    for (const route of routes) {
      // Baseline: the page's own JSON GETs (xhr/fetch) and what the happy page shows.
      const apis = new Map(), baseErrs = new Set(); let base;
      const page0 = await ctx.newPage();
      page0.on('pageerror', (e) => baseErrs.add(e.message));
      page0.on('response', async (r) => {
        const q = r.request();
        if (q.method() === 'GET' && ['xhr', 'fetch'].includes(q.resourceType()) && /json/.test(r.headers()['content-type'] ?? '') && r.ok())
          try { apis.set(r.url(), await r.json()); } catch { /* not JSON after all */ }
      });
      try { await page0.goto(route, { timeout: tmo, waitUntil: 'networkidle' }); base = await probe(page0); }
      catch (e) { tests.push({ id: `${A}.${route}`, itemId: null, category: 'ui', status: 'BLOCKED', durationMs: 0, message: `page failed to load: ${String(e.message).split('\n')[0]}` }); continue; }
      finally { await page0.close(); }
      if (!apis.size) { tests.push({ id: `${A}.${route}`, itemId: null, category: 'ui', status: 'NOT_APPLICABLE', durationMs: 0, message: 'no JSON GET (xhr/fetch) calls: not a data-driven page' }); continue; }
      const calls = [...apis.keys()].map((u) => new URL(u).pathname).join(', ');

      // One scenario = fresh page, the API calls answered by `handle`, then `check(page, errs, ms)` -> [status, message, finding?].
      const scenario = async (name, handle, check, waitUntil = 'networkidle') => {
        const s0 = Date.now(), page = await ctx.newPage(), errs = [];
        page.on('pageerror', (e) => errs.push(e.message));
        await page.route((u) => apis.has(u.href), (r) => (r.request().method() === 'GET' ? handle(r, apis.get(r.request().url())) : r.fallback()));
        let out;
        try { await page.goto(route, { timeout: tmo, waitUntil }); out = await check(page, errs, s0); }
        catch (e) { out = ['FAILED', `${name}: ${String(e.message).split('\n')[0]}`]; }
        finally { await page.close(); }
        const [status, message, f] = out;
        tests.push({ id: `${A}.${name}.${route}`, itemId: null, category: f?.category ?? 'ui', status, durationMs: Date.now() - s0, message });
        if (f) { const { how, ...rest } = f; findings.push(mkFinding({ route, feature: `${name} state`, reportedBy: A, confidence: 0.75, actual: message, ...rest,
          steps: [`open ${route}`, `make ${calls} ${how}`, 'look at the page'] })); }
      };
      const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      // Only what the forced state added counts: lines, errors and actions already on the happy page are the crawl's business.
      const baseLines = new Set(base.text.split('\n')), fresh = (t) => t.split('\n').filter((l) => !baseLines.has(l)).join('\n');

      await scenario('empty', (r, b) => json(r, emptied(b)), async (page) => {
        const p = await probe(page), bad = fresh(p.text).match(BAD)?.[0];
        if (bad) return ['FAILED', `renders "${bad}" when the API returns no items`, { title: `Empty state on ${route} renders "${bad}"`, category: 'functional', severity: 'S2', how: 'return no items', expected: 'a clear empty message or next step', description: 'The page prints a raw JS value instead of an empty state.' }];
        if (!EMPTY.test(p.text) && !p.actions.some((a) => !base.actions.includes(a))) return ['FAILED', 'no empty-state message when the API returns no items', { title: `No empty-state message on ${route}`, category: 'ux', severity: 'S3', how: 'return no items', expected: 'a clear empty message or next step', description: 'With no data the page shows a blank area.' }];
        return ['PASSED', 'empty state has a message or next step'];
      });

      // Time to feedback counts from when the first API call is held, not from navigation (slow bundles would eat the window).
      let held = null;
      await scenario('loading', (r) => { held ??= Date.now(); setTimeout(() => r.fallback().catch(() => {}), s.delayMs); }, async (page, errs, s0) => {
        for (;;) {
          const busy = (await probe(page)).busy, ms = held ? Date.now() - held : 0;
          if (busy) return ['PASSED', `loading feedback ${ms}ms after the API call started`];
          if ((held && ms >= s.delayMs) || Date.now() - s0 > tmo) break;
          await page.waitForTimeout(100);
        }
        return ['FAILED', `no loading indicator during a ${s.delayMs}ms API delay`, { title: `No loading indicator on ${route}`, category: 'ux', severity: 'S3', how: `respond ${s.delayMs}ms late`, expected: 'a spinner or skeleton while data loads', description: 'The page shows nothing while its data is in flight.' }];
      }, 'domcontentloaded');

      const errorCheck = (how) => async (page, errs) => {
        let p;
        for (const t = Date.now(); Date.now() - t < s.errorWaitMs; await page.waitForTimeout(150)) { p = await probe(page); if (ERR.test(fresh(p.text))) break; }
        const added = fresh(p.text), leak = added.match(LEAK)?.[0], msg = ERR.test(added);
        errs = errs.filter((e) => !baseErrs.has(e));
        const problems = [!msg && (p.busy ? 'keeps loading' : 'no error message'), msg && !p.retry && 'no retry option', leak && `raw stack/JSON shown (${leak})`, errs.length && `uncaught page error: ${errs[0]}`].filter(Boolean);
        if (!problems.length) return ['PASSED', 'error message with retry'];
        const hang = !msg;
        return ['FAILED', `${how}: ${problems.join('; ')} after ${s.errorWaitMs}ms`, { title: `${hang ? 'No error state' : 'Weak error state'} on ${route} when the API ${how === '500' ? 'returns 500' : 'is unreachable'}`, category: hang || errs.length ? 'reliability' : 'ux', severity: hang ? 'S2' : 'S3', how: how === '500' ? 'return HTTP 500' : 'fail at the network', expected: 'an error message with a retry option', description: 'The page does not tell the user the data failed to load or let them retry.' }];
      };
      await scenario('error500', (r) => json(r, { message: 'synthetic failure (qa-nexus)' }, 500), errorCheck('500'), 'domcontentloaded');
      await scenario('offline', (r) => r.abort('failed'), errorCheck('network failure'), 'domcontentloaded');

      await scenario('long', (r, b) => json(r, longify(b, s.longLen, s.longItems)), async (page) => {
        const p = await probe(page);
        if (p.overflow && !base.overflow) return ['FAILED', `content overflows 375px with ${s.longLen}-char strings / ${s.longItems} items`, { title: `Long data overflows the layout on ${route}`, category: 'ui', severity: 'S3', how: `return ${s.longLen}-char strings and ${s.longItems} items`, expected: 'long text wraps or truncates, no horizontal scroll', description: 'Very long values push the page wider than the viewport.' }];
        return ['PASSED', 'long data fits'];
      });
    }
  } finally { await ctx.close(); await browser.close(); }
  return finish(runDir, A, t0, tests, findings);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli(run);
