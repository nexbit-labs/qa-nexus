import { define, finding, test, skipped, blocked, isLocal, redact } from '../lib.mjs';
import { contextFor, routesOf, loadPlaywright, slug } from './auth.mjs';

// web.location: pages that ask for location, show a map or offer address autocomplete.
// Per route, a granted run at a fixed synthetic coordinate classifies the page (geolocation calls, map requests, map
// element, address field); then only the checks that apply run, each in a fresh context:
//   granted  -> did the page change after the position arrived (field filled, text, map moved)?
//   denied / timeout (stubbed in an init script, not left to the browser) -> no spinner forever, no blank page
//   map      -> tile/SDK requests aborted: is there an error state, not an empty box?
//   autocomplete -> type a query, ArrowDown + Enter, no mouse: does a suggestion get picked?
// Forms never submit (capture-phase preventDefault). "Use my location" buttons are clicked only when policy allows mutation.
const COORD = { latitude: 48.8584, longitude: 2.2945 }; // synthetic, public landmark
const BLOCK = /maps\.googleapis\.com|maps\.gstatic\.com|api\.mapbox\.com|tiles?\.[\w.-]*openstreetmap|unpkg\.com\/(leaflet|maplibre)|arcgis|\/tiles?\/\d+\/\d+\/\d+|map-?sdk/i;
const MAP_SEL = '#map,[id*=map i]:not([id*=sitemap i]),[class*=map i]:not([class*=sitemap i]),[data-map],iframe[src*=map i],.leaflet-container,.mapboxgl-map,.maplibregl-map,gmp-map';
const AC_SEL = '[role=combobox],[aria-autocomplete],input[autocomplete*=address],input[name*=address i],input[placeholder*=address i],input[name*=location i],input[placeholder*=location i]';
const LOCATE = /use (my )?(current )?location|locate me|near me|detect (my )?location|my location/i;
const ERR = /error|unavailable|failed|could ?n[o']t|can't|cannot|try again|offline|not (be )?load/i;

function init({ mode, waitMs }) {
  addEventListener('submit', (e) => e.preventDefault(), true);
  const sig = () => [document.body?.innerText, ...[...document.querySelectorAll('input,textarea,select')].map((e) => e.value),
    ...[...document.querySelectorAll('iframe,img')].map((e) => e.src), ...[...document.querySelectorAll('[style]')].map((e) => e.getAttribute('style'))].join('\u0001');
  const st = window.__qnGeo = { calls: 0, before: null, sig };
  const g = navigator.geolocation; if (!g) return;
  const E = (code, message) => ({ code, message, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
  const wrap = (orig) => function (ok, err, opt) {
    st.calls++;
    if (mode === 'denied') { setTimeout(() => err?.(E(1, 'User denied Geolocation')), 0); return 1; }
    // Timeout fires only when the page asked for one; with no options.timeout a real browser can wait forever, so do we.
    if (mode === 'timeout') { if (Number.isFinite(opt?.timeout)) setTimeout(() => err?.(E(3, 'Timeout expired')), Math.min(opt.timeout, waitMs / 2)); return 1; }
    return orig.call(g, (p) => { st.before ??= sig(); ok(p); }, err, opt);
  };
  g.getCurrentPosition = wrap(g.getCurrentPosition); g.watchPosition = wrap(g.watchPosition);
}

export const run = define('web.location', async ({ runDir, baseUrl, config }) => {
  if (!baseUrl) return skipped('playwright', 'no baseUrl: pass --base-url');
  const routes = routesOf(runDir, config);
  if (!routes.length) return skipped('playwright', 'no static routes (run web.crawl or set config.routes)');
  const pw = await loadPlaywright();
  if (!pw) return blocked('playwright', 'npm install playwright && npx playwright install chromium');
  const browser = await pw.chromium.launch(), ver = browser.version();
  const lc = config.location ?? {}, waitMs = lc.waitMs ?? 3000, block = lc.block ? new RegExp(lc.block, 'i') : BLOCK;
  const host = new URL(baseUrl).hostname, am = config.allowMutations;
  const mutate = isLocal(baseUrl) || am === true || (Array.isArray(am) && am.includes(host));
  const why = `non-local host ${host}: clicks can mutate state (set config.allowMutations to include it)`;
  const tests = [], findings = [];
  const T = (id, status, msg, extra) => tests.push(test(`web.location.${id}`, extra?.category ?? 'functional', status, redact(msg)));
  const F = (o) => findings.push(finding({ classification: 'SUSPECTED_DEFECT', confidence: 0.7, feature: 'location', ...o }));

  // Fresh context + page with the geolocation stub; returns after load, the locate click and the wait.
  const open = async (route, mode, opts = {}) => {
    const ctx = await contextFor(browser, null, runDir, { baseURL: baseUrl, ...(mode === 'granted' ? { geolocation: COORD, permissions: ['geolocation'] } : {}) }, config);
    if (opts.abortMaps) await ctx.route(block, (r) => r.abort('failed')); // registered after the policy guard, so it runs first
    await ctx.addInitScript(init, { mode, waitMs });
    const page = await ctx.newPage(), mapReqs = [];
    page.on('request', (q) => { if (block.test(q.url())) mapReqs.push(q.url()); });
    await page.goto(route, { waitUntil: 'load', timeout: config.timeouts?.pageMs ?? 30000 }).catch(async (e) => { await ctx.close(); throw e; });
    let clicked = null;
    if (!(await page.evaluate(() => window.__qnGeo.calls))) {
      const b = page.getByRole('button', { name: LOCATE }).or(page.getByRole('link', { name: LOCATE })).first();
      if (await b.isVisible().catch(() => false)) {
        clicked = mutate;
        if (mutate) await b.click({ timeout: 3000 }).catch(() => (clicked = false));
      }
    }
    // Classify after a short settle; only pages with something location-shaped get the full wait.
    // ponytail: a page that requests geolocation later than 500ms after load (and has no map/address field) reads as not applicable.
    const settle = Math.min(500, waitMs);
    await page.waitForTimeout(settle);
    if (clicked !== null || mapReqs.length || await page.evaluate(({ MAP_SEL, AC_SEL }) => !!(window.__qnGeo.calls || document.querySelector(`${MAP_SEL},${AC_SEL}`)), { MAP_SEL, AC_SEL }))
      await page.waitForTimeout(waitMs - settle);
    return { ctx, page, mapReqs, clicked };
  };

  try {
    for (const route of routes) {
      const id = slug(route);
      let g;
      try { g = await open(route, 'granted'); } catch (e) { T(id, 'NOT_TESTED', `page failed to load: ${e.message.split('\n')[0]}`); continue; }
      const p = g.page;
      const s = await p.evaluate(({ MAP_SEL, AC_SEL }) => ({ calls: window.__qnGeo.calls, moved: window.__qnGeo.before !== null && window.__qnGeo.before !== window.__qnGeo.sig(), got: window.__qnGeo.before !== null,
        map: !!document.querySelector(MAP_SEL), ac: !!document.querySelector(AC_SEL) }), { MAP_SEL, AC_SEL });
      if (!s.calls && !s.map && !g.mapReqs.length && !s.ac) {
        if (g.clicked === false) T(id, 'NOT_TESTED', mutate ? 'locate button click failed' : `locate button not clicked: ${why}`);
        else T(id, 'NOT_APPLICABLE', 'no geolocation, map or address autocomplete');
        await g.ctx.close(); continue;
      }
      const steps = (mode) => [`open ${route}`, ...(g.clicked ? ['click the "use my location" button'] : []), mode];

      // 1. granted: position delivered -> something on the page changes.
      if (!s.calls) T(`${id}.granted`, 'NOT_TESTED', g.clicked === false ? `locate button not clicked: ${why}` : 'page never requested geolocation');
      else if (!s.got) T(`${id}.granted`, 'NOT_TESTED', 'geolocation requested but no position delivered');
      else {
        T(`${id}.granted`, s.moved ? 'PASSED' : 'FAILED', s.moved ? 'page changed after the position arrived' : 'position delivered, page unchanged');
        // ponytail: "used" = any text/field/src/style change after the callback; a ticking clock would pass it.
        if (!s.moved) F({ title: 'Granted geolocation is not used', category: 'functional', severity: 'S3', route, steps: steps(`grant geolocation at ${COORD.latitude},${COORD.longitude}`),
          expected: 'the location fills an address/field or recenters the map', actual: `geolocation called ${s.calls}x, nothing on the page changed within ${waitMs}ms` });
      }

      // 4. autocomplete: keyboard only (focus, type, ArrowDown, Enter).
      const ac = p.locator(AC_SEL).first();
      if (s.ac && !(await ac.isVisible().catch(() => false))) T(`${id}.autocomplete`, 'NOT_TESTED', 'address field not visible');
      else if (s.ac) {
        const q = lc.query ?? 'Ma';
        await ac.focus(); await ac.fill(''); await ac.pressSequentially(q, { delay: 40 });
        await p.waitForTimeout(Math.min(waitMs, 1000));
        const opts = await p.locator('[role=option],.pac-item,[class*=suggest i] li').filter({ visible: true }).count();
        if (!opts) T(`${id}.autocomplete`, 'NOT_TESTED', `no suggestions for "${q}"`, { category: 'accessibility' });
        else {
          await p.keyboard.press('ArrowDown');
          const active = await ac.getAttribute('aria-activedescendant');
          await p.keyboard.press('Enter'); await p.waitForTimeout(300);
          const v = await ac.inputValue().catch(() => q), ok = !!active || v !== q;
          T(`${id}.autocomplete`, ok ? 'PASSED' : 'FAILED', ok ? `keyboard picked a suggestion ("${v}")` : `${opts} suggestions shown, ArrowDown + Enter picked none`, { category: 'accessibility' });
          if (!ok) F({ title: 'Address autocomplete needs a mouse', category: 'accessibility', severity: 'S2', route, steps: [`open ${route}`, `focus the address field and type "${q}"`, 'press ArrowDown, then Enter'],
            expected: 'ArrowDown highlights a suggestion and Enter selects it (WCAG 2.1.1)', actual: `${opts} suggestions shown; value stayed "${v}", no aria-activedescendant` });
        }
      }
      await g.ctx.close();

      // 2. denied / timeout: a fallback, not a hang.
      if (s.calls) for (const mode of ['denied', 'timeout']) {
        const r = await open(route, mode);
        const fb = await r.page.evaluate(() => {
          const vis = (e) => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); return b.width > 0 && b.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
          const text = document.body.innerText.trim();
          return { busy: [...document.querySelectorAll('[aria-busy=true],[role=progressbar],.spinner,.loading,[class*=spinner i]')].some(vis), blank: !text,
            input: [...document.querySelectorAll('input:not([type=hidden]):not([type=button]):not([type=submit]):not([disabled]),textarea')].some(vis),
            msg: /locat|address|denied|permission|unavailable|manual|enter|timed? ?out|try again/i.test(text) };
        });
        const bad = fb.busy ? 'loading indicator still shown' : fb.blank ? 'page is blank' : !fb.input && !fb.msg ? 'no message and no manual entry field' : null;
        T(`${id}.${mode}`, bad ? 'FAILED' : 'PASSED', bad ? `${mode}: ${bad} after ${waitMs}ms` : `${mode}: fallback shown`, { category: 'reliability' });
        if (bad) F({ title: mode === 'denied' ? 'Denied geolocation leaves no fallback' : 'Geolocation timeout leaves no fallback', category: 'reliability', severity: 'S2', route,
          steps: steps(mode === 'denied' ? 'deny the location permission' : 'let the position request time out'),
          expected: 'a message and a manual entry path (address/city field)',
          actual: `${bad} after ${waitMs}ms${mode === 'timeout' ? ' (a request with no options.timeout never settles)' : ''}` });
        await r.ctx.close();
      }

      // 3. map: abort tile/SDK requests, expect an error state.
      if (!g.mapReqs.length) { if (s.map) T(`${id}.map`, 'NOT_TESTED', 'map element present but no request matched the tile/SDK pattern (config.location.block)', { category: 'reliability' }); }
      else {
        const r = await open(route, 'granted', { abortMaps: true });
        const err = await r.page.evaluate(({ MAP_SEL, src }) => {
          const re = new RegExp(src, 'i'), vis = (e) => e.getClientRects().length > 0;
          return [...document.querySelectorAll(`${MAP_SEL},[role=alert]`)].some((e) => vis(e) && re.test(e.innerText || e.getAttribute('aria-label') || ''));
        }, { MAP_SEL, src: ERR.source });
        T(`${id}.map`, err ? 'PASSED' : 'FAILED', err ? `${r.mapReqs.length} map requests blocked, error state shown` : `${r.mapReqs.length} map requests blocked, map area shows no error`, { category: 'reliability' });
        if (!err) F({ title: 'Map shows an empty box when tiles or the map SDK fail to load', category: 'reliability', severity: 'S3', route,
          steps: [`open ${route}`, `block map requests (${new URL(g.mapReqs[0]).pathname})`],
          expected: 'an error message or fallback in the map area', actual: 'map container left empty, no error text or role=alert' });
        await r.ctx.close();
      }
    }
  } finally { await browser.close(); }
  const applicable = tests.some((t) => t.status !== 'NOT_APPLICABLE');
  return { tool: 'playwright', toolVersion: ver, tests, findings, ...(applicable ? {} : { status: 'SKIPPED', blocker: 'no page uses geolocation, a map or address autocomplete' }) };
}, import.meta.url);
