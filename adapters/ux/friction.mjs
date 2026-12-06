import { define, finding, test, join, readFileSync, existsSync, isLocal, redact } from '../lib.mjs';
import { QN_SRC } from '../web/dom.mjs';
import { routesOf, guardedContext, contextFor, authFile, loadPlaywright, PW_BLOCKER } from '../web/auth.mjs';

// ux.friction: measures each form (fields, required, clicks, keystrokes, time) and journey (config.ux.journeys), then flags
// redundant input: the same value asked twice, city/state typed although the PIN code gives them, a typed address after
// "use my location", a logged-in user re-asked for profile data, and missing input assists (autocomplete, inputmode,
// one-time-code, defaults, saved addresses, current location). Findings are PRODUCT_IMPROVEMENT (category friction)
// with an estimate of what the fix saves. Safety: the location control is clicked only where mutation is allowed.

// Purpose of a field. autocomplete token first (most reliable), then name/id/label/placeholder text. Order matters.
const AC = { tel: 'phone', 'tel-national': 'phone', email: 'email', 'postal-code': 'pincode', 'address-level2': 'city', 'address-level1': 'state',
  'street-address': 'address', 'address-line1': 'address', 'address-line2': 'address2', name: 'name', 'given-name': 'given-name',
  'family-name': 'family-name', 'one-time-code': 'otp', bday: 'dob', country: 'country', 'country-name': 'country', 'current-password': 'password', 'new-password': 'password' };
const RX = [
  ['password', /pass(word|code)?\b|\bpwd\b/], ['pincode', /pin.?code|\bpin\b|postal|\bzip\b|post.?code/], ['otp', /\botp\b|one.?time|verification code|verify code|\bcode\b/],
  ['email', /e-?mail/], ['phone', /phone|mobile|\btel\b|contact (no|number)/], ['given-name', /first.?name|given.?name/], ['family-name', /last.?name|surname|family.?name/],
  ['dob', /\bdob\b|birth/], ['country', /country/], ['city', /\bcity\b|\btown\b|district/], ['state', /\bstate\b|province/],
  ['address2', /line.?2|landmark|apartment|suite/], ['address', /address|street|house|flat|line.?1|locality/], ['name', /^(?!.*user.?name).*\b(full.?)?name\b/],
];
export function kindOf(f) {
  const ac = String(f.autocomplete ?? '').toLowerCase().split(/\s+/).pop();
  if (AC[ac]) return AC[ac];
  const s = `${f.name ?? ''} ${f.label ?? ''} ${f.placeholder ?? ''}`.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return RX.find(([, r]) => r.test(s))?.[0] ?? null;
}

// ponytail: fixed per-field typing lengths and timings (1.5 s to read/focus a field, 0.3 s a keystroke, 1 s a click);
// rough estimates, not measurements. Replace with recorded timings once a recorder (backlog #26) exists.
const TYPICAL = { phone: 10, pincode: 6, otp: 6, email: 20, name: 15, 'given-name': 8, 'family-name': 8, address: 30, address2: 15, city: 10, state: 10, dob: 8, password: 10, country: 8 };
const SEC = { field: 1.5, key: 0.3, click: 1 };
const TEXTY = (f) => !['checkbox', 'radio', 'select-one', 'select-multiple', 'select', 'file', 'range', 'color'].includes(f.type);
export const estimate = (fields) => {
  const keys = fields.filter(TEXTY).reduce((n, f) => n + (f.value ? 0 : TYPICAL[kindOf(f)] ?? 8), 0);
  const clicks = fields.filter((f) => !TEXTY(f)).length;
  return { fields: fields.length, keystrokes: keys, clicks, seconds: Math.round(fields.length * SEC.field + keys * SEC.key + clicks * SEC.click) };
};
const saves = (fields) => { const e = estimate(fields); return `removes ${e.fields} field${e.fields === 1 ? '' : 's'} / ~${e.seconds} s`; };

/** Metrics of one form: fields, required, clicks (selects/choices + submit), keystrokes, screens, estimated time. */
export function metrics(fields, screens = 1) {
  const e = estimate(fields);
  return { fields: fields.length, required: fields.filter((f) => f.required).length, clicks: e.clicks + screens, keystrokes: e.keystrokes, screens, seconds: e.seconds + screens * SEC.click };
}

const DEDUP = ['phone', 'email', 'pincode', 'name', 'given-name', 'family-name', 'dob', 'city', 'state'];
/** Same value asked more than once (in one form or across a journey's forms). Password confirmation is left alone on purpose. */
export function duplicates(fields) {
  const by = {};
  for (const f of fields) { const k = kindOf(f); if (DEDUP.includes(k)) (by[k] ??= []).push(f); }
  return Object.entries(by).filter(([, fs]) => fs.length > 1).map(([kind, fs]) => ({ kind, fields: fs }));
}

const editableEmpty = (f) => !f.readonly && !f.value;
const lbl = (f) => f.label || f.name || f.sel;

/** Pure checks on one form. ctx: {loggedIn, savedAddress, hasLocate}. Returns issue objects (turned into findings by run). */
export function analyzeForm(fields, ctx = {}) {
  const issues = [], kinds = fields.map(kindOf);
  for (const d of duplicates(fields))
    issues.push({ type: 'duplicate', severity: 'S3', title: `Same ${d.kind} asked ${d.fields.length} times (${saves(d.fields.slice(1))})`, fields: d.fields, actual: `fields: ${d.fields.map(lbl).join(', ')}`, expected: `ask for ${d.kind} once and reuse it` });
  if (kinds.includes('pincode')) {
    const derivable = fields.filter((f, i) => ['city', 'state'].includes(kinds[i]) && editableEmpty(f));
    if (derivable.length) issues.push({ type: 'derivable', severity: 'S3', title: `${derivable.map((f) => kindOf(f)).join(' and ')} typed by hand although the PIN code gives ${derivable.length > 1 ? 'them' : 'it'} (${saves(derivable)})`, fields: derivable, actual: `editable empty fields: ${derivable.map(lbl).join(', ')}`, expected: 'fill city/state from the PIN code (lookup) and let the user correct them' });
  }
  if (ctx.loggedIn) {
    const reask = fields.filter((f, i) => ['name', 'given-name', 'family-name', 'email', 'phone'].includes(kinds[i]) && editableEmpty(f));
    if (reask.length) issues.push({ type: 'reask', severity: 'S3', title: `Logged-in user asked again for ${[...new Set(reask.map(kindOf))].join(', ')} (${saves(reask)})`, fields: reask, actual: `empty for a signed-in user: ${reask.map(lbl).join(', ')}`, expected: 'prefill from the stored profile' });
  }
  const gaps = [];
  fields.forEach((f, i) => {
    const k = kinds[i], ac = String(f.autocomplete ?? '').toLowerCase(), im = String(f.inputmode ?? '').toLowerCase(), numericKb = ['numeric', 'tel', 'decimal'].includes(im) || ['tel', 'number'].includes(f.type);
    if (k && (!ac || ac === 'off')) gaps.push([f, `"${lbl(f)}" has ${ac ? 'autocomplete="off"' : 'no autocomplete'} (${k})`]);
    if (k === 'phone' && !numericKb) gaps.push([f, `phone "${lbl(f)}" opens a text keyboard (type="${f.type}", no inputmode="tel")`]);
    if (k === 'otp' && ac !== 'one-time-code') gaps.push([f, `OTP "${lbl(f)}" lacks autocomplete="one-time-code" (no SMS autofill)`]);
    if (['otp', 'pincode'].includes(k) && !numericKb) gaps.push([f, `${k} "${lbl(f)}" opens a text keyboard (no inputmode="numeric")`]);
    if (k === 'country' && f.tag === 'select' && !f.value) gaps.push([f, `country "${lbl(f)}" has no default`]);
  });
  const addressy = kinds.filter((k) => ['address', 'city', 'state', 'pincode'].includes(k)).length >= 2;
  if (addressy && !ctx.hasLocate) gaps.push([null, 'address form without "use my current location"']);
  if (addressy && ctx.loggedIn && !ctx.savedAddress) gaps.push([null, 'address form for a signed-in user with no saved-address choice']);
  if (gaps.length) {
    const fs = [...new Set(gaps.map(([f]) => f).filter(Boolean))], e = estimate(fs);
    issues.push({ type: 'assist', severity: 'S4', title: `${gaps.length} input-assist gap${gaps.length > 1 ? 's' : ''} (autofill/keyboard could save ~${Math.round(e.keystrokes * SEC.key)} s)`, fields: fs, actual: gaps.map(([, m]) => m).join('; '), expected: 'autocomplete tokens, tel/numeric keyboards, one-time-code, sensible defaults, saved addresses and current location' });
  }
  return issues;
}

// In-page extraction (after QN_SRC). Forms plus loose inputs (2+ outside any form) as one pseudo-form per page.
const EXTRACT = () => {
  const q = window.__qn, LOC = /use (my )?(current )?location|detect (my )?location|locate me|current location/i;
  const txt = (b) => (b.innerText || b.getAttribute('aria-label') || b.value || '').trim();
  const fieldsOf = (els) => els.filter((e) => !['hidden', 'submit', 'button', 'reset', 'image'].includes(e.type) && q.vis(e)).map((e) => ({
    sel: q.sel(e), tag: e.tagName.toLowerCase(), type: e.type || e.tagName.toLowerCase(), name: e.name || e.id || '', label: q.an(e), placeholder: e.placeholder || '',
    autocomplete: e.getAttribute('autocomplete'), inputmode: e.getAttribute('inputmode'), required: !!e.required, readonly: !!(e.readOnly || e.disabled),
    value: e.type === 'checkbox' || e.type === 'radio' ? (e.checked ? 'on' : '') : e.tagName === 'SELECT' ? (e.selectedIndex > 0 || e.value ? e.value : '') : e.value || '' }));
  const locOf = (root) => [...root.querySelectorAll('button,a,[role=button],input[type=button]')].find((b) => q.vis(b) && LOC.test(txt(b)));
  const pageLoc = locOf(document);
  const forms = [...document.forms].filter(q.vis).map((f) => ({ sel: q.sel(f), name: f.getAttribute('aria-label') || f.name || f.id || '', fields: fieldsOf([...f.elements]), locate: q.sel(locOf(f) || pageLoc || document.body) === q.sel(document.body) ? null : q.sel(locOf(f) || pageLoc) }));
  const loose = fieldsOf([...document.querySelectorAll('input,select,textarea')].filter((e) => !e.form));
  if (loose.length > 1) forms.push({ sel: 'body', name: '(fields outside a form)', fields: loose, locate: pageLoc ? q.sel(pageLoc) : null });
  return { forms, saved: /saved address|previous address|choose (an |a saved )?address|select (an )?address/i.test(document.body.innerText) };
};

const GEO = { latitude: 12.9716, longitude: 77.5946 }; // synthetic coordinates (Bengaluru)
const countGeo = () => { window.__geoCalls = 0; const g = navigator.geolocation; if (!g) return; for (const m of ['getCurrentPosition', 'watchPosition']) { const o = g[m].bind(g); g[m] = (...a) => { window.__geoCalls++; return o(...a); }; } };

export const run = define('ux.friction', async ({ runDir, baseUrl, config }) => {
  if (!baseUrl) return { tool: 'playwright', status: 'SKIPPED', blocker: 'no baseUrl: pass --base-url', tests: [], findings: [] };
  const pw = await loadPlaywright();
  if (!pw) return { tool: 'playwright', status: 'BLOCKED', blocker: PW_BLOCKER, tests: [], findings: [] };
  let browser;
  try { browser = await pw.chromium.launch(); } catch { return { tool: 'playwright', status: 'BLOCKED', blocker: 'npx playwright install chromium', tests: [], findings: [] }; }
  const ux = config.ux ?? {}, tmo = config.timeouts?.pageMs ?? 30000, host = new URL(baseUrl).hostname, am = config.allowMutations;
  const mutate = isLocal(baseUrl) || am === true || (Array.isArray(am) && am.includes(host));
  const crawl = runDir && existsSync(join(runDir, 'results', 'web.crawl.json')) ? JSON.parse(readFileSync(join(runDir, 'results', 'web.crawl.json'), 'utf8')).meta?.inventory ?? [] : [];
  const journeyRoutes = (ux.journeys ?? []).flatMap((j) => j.routes ?? []);
  const routes = [...new Set([...(ux.routes ?? (runDir ? routesOf(runDir, config) : [])), ...journeyRoutes])];
  if (!routes.length) routes.push('/');
  const role = ux.role ?? config.roles?.[0]?.name ?? null;
  const tests = [], findings = [], forms = [], fieldsOf = new Map();
  const opts = { geolocation: GEO, permissions: ['geolocation'] };
  let ver = null;

  const scan = async (ctx, loggedIn) => {
    await ctx.addInitScript(countGeo);
    for (const route of routes) {
      const page = await ctx.newPage(), url = new URL(route, baseUrl).href;
      try { await page.goto(url, { timeout: tmo, waitUntil: 'load' }); await page.evaluate(QN_SRC); }
      catch (e) { tests.push(test(`ux.friction.${route}${loggedIn ? '.signed-in' : ''}`, 'friction', 'NOT_TESTED', `page failed to load: ${redact(e.message.split('\n')[0])}`)); await page.close(); continue; }
      const { forms: fs, saved } = await page.evaluate(EXTRACT);
      for (const [n, f] of fs.entries()) {
        if (!f.fields.length) continue;
        const itemId = crawl.find((i) => i.type === 'form' && i.source === route && i.selector === f.sel)?.id ?? null;
        const id = `ux.friction.${route}#${n}${loggedIn ? '.signed-in' : ''}`, m = metrics(f.fields);
        const issues = analyzeForm(f.fields, { loggedIn, savedAddress: saved, hasLocate: !!f.locate });
        // Location then typed address: click "use my location" (mutation allowed only), then see whether the address got filled.
        const addr = f.fields.filter((x) => ['address', 'city', 'state', 'pincode'].includes(kindOf(x)));
        if (f.locate && addr.length && !loggedIn) {
          if (!mutate) tests.push(test(`${id}.locate`, 'friction', 'NOT_TESTED', `non-local host ${host}: location control not clicked (set config.allowMutations to include it)`, { itemId }));
          else {
            let after = null, calls = 0;
            try {
              await page.locator(f.locate).first().click({ timeout: 3000 }); await page.waitForTimeout(ux.locateWaitMs ?? 1000);
              ({ calls, after } = await page.evaluate((sels) => ({ calls: window.__geoCalls, after: sels.map((s) => document.querySelector(s)?.value ?? '') }), addr.map((x) => x.sel)));
            } catch (e) { tests.push(test(`${id}.locate`, 'friction', 'FAILED', `location control click failed: ${redact(e.message.split('\n')[0])}`, { itemId })); }
            if (after) {
              const still = addr.filter((x, i) => !after[i] && !x.readonly);
              const bad = calls > 0 && still.length > 0;
              tests.push(test(`${id}.locate`, 'friction', bad ? 'FAILED' : 'PASSED', calls ? `geolocation used; ${still.length} of ${addr.length} address fields still empty` : 'control did not call geolocation', { itemId }));
              if (bad) issues.unshift({ type: 'locate', severity: 'S3', confidence: 0.85, title: `Location captured but the address is still typed by hand (${saves(still)})`, fields: still, actual: `after "use my location" (geolocation called ${calls}x): empty ${still.map(lbl).join(', ')}`, expected: 'reverse-geocode the location into the address fields and let the user correct them', steps: [`open ${route}`, 'click the "use my current location" control and allow location', 'look at the address fields'] });
            }
          }
        }
        const rec = { route, selector: f.sel, name: f.name, signedIn: loggedIn, itemId, metrics: m, issues: issues.map((i) => i.type) };
        forms.push(rec); fieldsOf.set(rec, f.fields);
        tests.push(test(id, 'friction', issues.some((i) => i.severity !== 'S4') ? 'FAILED' : 'PASSED', `${m.fields} fields (${m.required} required), ${m.keystrokes} keystrokes, ${m.clicks} clicks, ~${m.seconds} s${issues.length ? '; ' + issues.map((i) => i.type).join(', ') : ''}`, { itemId, metrics: m }));
        for (const i of issues) findings.push(finding({
          title: `${route}: ${i.title}`, category: 'friction', classification: 'PRODUCT_IMPROVEMENT', severity: i.severity, priority: i.severity === 'S4' ? 'P3' : 'P2',
          confidence: i.confidence ?? (i.type === 'assist' ? 0.9 : 0.8), route, feature: f.name || 'form', role: loggedIn ? role : null,
          steps: i.steps ?? [`open ${route}${loggedIn ? ` signed in as ${role}` : ''}`, 'fill the form'], expected: i.expected, actual: redact(i.actual),
          impact: `form today: ${m.fields} fields, ~${m.keystrokes} keystrokes, ~${m.seconds} s`, remediation: i.expected,
        }));
      }
      await page.close();
    }
  };

  try {
    const anon = await guardedContext(browser, opts, { config, runDir }); await scan(anon, false); await anon.close();
    if (!role) tests.push(test('ux.friction.signed-in', 'friction', 'NOT_TESTED', 'no config.roles / config.ux.role: logged-in re-ask and saved-address checks need web.auth'));
    else if (!runDir || !existsSync(authFile(runDir, role))) tests.push(test('ux.friction.signed-in', 'friction', 'NOT_TESTED', `no auth state for role "${role}" (run web.auth first)`));
    else { const c = await contextFor(browser, role, runDir, opts, config); await scan(c, true); await c.close(); }
  } finally { ver = browser.version(); await browser.close().catch(() => {}); }

  // Journeys (config.ux.journeys: [{name, routes}]): totals across the screens, and a value asked again on a later screen.
  const journeys = (ux.journeys ?? []).map((j) => {
    const fs = forms.filter((f) => !f.signedIn && (j.routes ?? []).includes(f.route));
    const tot = { fields: 0, required: 0, clicks: 0, keystrokes: 0, seconds: 0 };
    for (const f of fs) for (const k of Object.keys(tot)) tot[k] += f.metrics[k];
    const again = duplicates(fs.flatMap((f) => fieldsOf.get(f).map((x) => ({ ...x, route: f.route })))).filter((d) => new Set(d.fields.map((x) => x.route)).size > 1);
    for (const d of again) findings.push(finding({
      title: `Journey "${j.name}": ${d.kind} asked on ${d.fields.length} screens (${saves(d.fields.slice(1))})`, category: 'friction', classification: 'PRODUCT_IMPROVEMENT', severity: 'S3', priority: 'P2', confidence: 0.8,
      route: d.fields[0].route, feature: j.name, steps: (j.routes ?? []).map((r) => `open ${r}`), expected: `ask for ${d.kind} once in the journey and carry it forward`,
      actual: d.fields.map((x) => `${x.route}: ${lbl(x)}`).join('; '), impact: `journey today: ${fs.length} forms, ${tot.fields} fields, ~${tot.seconds} s`, remediation: `reuse the ${d.kind} entered earlier`,
    }));
    tests.push(test(`ux.friction.journey.${j.name}`, 'friction', again.length ? 'FAILED' : 'PASSED', `${(j.routes ?? []).length} screens, ${tot.fields} fields, ${tot.keystrokes} keystrokes, ~${tot.seconds} s`, { itemId: j.name, metrics: { ...tot, screens: (j.routes ?? []).length } }));
    return { name: j.name, routes: j.routes, screens: (j.routes ?? []).length, ...tot, repeated: again.map((d) => d.kind) };
  });
  // Friction findings are enhancements: the adapter FAILS only when a check could not run (FAILED locate click), not because friction exists.
  const status = tests.some((t) => t.status === 'FAILED' && /click failed/.test(t.message)) ? 'FAILED' : 'PASSED';
  return { tool: 'playwright', toolVersion: ver, status, tests, findings, meta: { forms, journeys, mutationsAllowed: mutate } };
}, import.meta.url);
