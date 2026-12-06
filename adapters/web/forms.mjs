import { define, blocked, finding, test, join, isLocal, redact } from '../lib.mjs';
import { routesOf, guardedContext, readJson } from './auth.mjs';
import { QN_SRC } from './dom.mjs';

// web.forms: edge inputs per form field (empty, whitespace, maxlength+1, Unicode, RTL, numbers, dates, email/phone and
// Indian formats; SQL/XSS-looking strings on local hosts only), client vs server verdict, error placement, input kept
// after an error, double submit, reload and back after submit.
// Safety: submits (UI and replayed requests) only on local hosts or config.allowMutations hosts; elsewhere each probe is
// checked against native validation without submitting. The browser context carries the policy route guard.
// Server verdict = HTTP status only (>= 400 rejects); an app answering 200 with an error body reads as "accepted".

const SYNTH = { email: 'qa.tester@example.com', phone: '9876543210', pincode: '560001', pan: 'ABCDE1234F', gst: '29ABCDE1234F1Z5', ifsc: 'SBIN0001234', text: 'QA Test' };
export const kindOf = (f) => {
  const s = `${f.name} ${f.id} ${f.label}`.toLowerCase();
  if (f.type === 'email' || /e-?mail/.test(s)) return 'email';
  if (/ifsc/.test(s)) return 'ifsc';
  if (/gst/.test(s)) return 'gst';
  if (/\bpan\b/.test(s)) return 'pan';
  if (/pin ?code|postal|\bzip|\bpin\b/.test(s)) return 'pincode';
  if (f.type === 'tel' || /mobile|phone/.test(s)) return 'phone';
  if (['date', 'datetime-local', 'month'].includes(f.type)) return 'date';
  if (f.type === 'number') return 'number';
  return 'text';
};
const validFor = (f, k, cfg = {}) => {
  const own = cfg[f.name] ?? cfg[k]; if (own !== undefined) return String(own);
  if (k === 'date') return new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  if (k === 'number') return String(f.min !== '' && !isNaN(f.min) ? Number(f.min) : 1);
  const v = SYNTH[k] ?? SYNTH.text;
  return f.maxLength > 0 ? v.slice(0, f.maxLength) : v;
};
// [label, value, should] should: 'reject' = a correct app refuses it, 'any' = only crashes/reflection/disagreement count.
export function probesFor(f, k, local) {
  const p = [['empty', '', f.required ? 'reject' : 'any'], ['whitespace-only', '   ', f.required ? 'reject' : 'any']];
  if (f.maxLength > 0) p.push(['maxlength+1', 'x'.repeat(f.maxLength + 1), 'reject']);
  const bad = {
    email: [['invalid email', 'user@@example.com']], phone: [['short mobile', '12345'], ['11-digit mobile', '98765432101']],
    pincode: [['5-digit pincode', '12345'], ['pincode with leading 0', '056001']], pan: [['short PAN', 'ABCD1234F'], ['PAN digits in place of letter', 'ABCDE12345']],
    gst: [['short GSTIN', '29ABCDE1234F1Z']], ifsc: [['IFSC 5th char not 0', 'SBIN1001234']],
  }[k] ?? [];
  p.push(...bad.map(([l, v]) => [l, v, 'reject']));
  if (k === 'number') p.push(['leading zeros', '007', 'any'], ['negative', '-1', 'any'], ['decimal', '1.5', 'any']);
  if (k === 'date') p.push(['past date', '1900-01-01', 'any'], ['far-future date', '2999-12-31', 'any']);
  if (k === 'text') {
    p.push(['Unicode/emoji', 'Zoë 😀 नमस्ते', 'any'], ['RTL text', 'مرحبا بالعالم', 'any']);
    if (local) p.push(['SQL-looking', "' OR '1'='1' --", 'any'], ['XSS-looking', '<script>alert(1)</script>', 'any']);
  }
  return p;
}

export const run = define('web.forms', async ({ runDir, baseUrl, target, config }) => {
  if (!baseUrl) return { tool: 'playwright', status: 'SKIPPED', blocker: 'no baseUrl (pass --base-url)', tests: [], findings: [] };
  const routes = runDir ? routesOf(runDir, config) : config.routes ?? [];
  if (!routes.length) return { tool: 'playwright', status: 'SKIPPED', blocker: 'no routes (run web.crawl first or set config.routes)', tests: [], findings: [] };
  let pw;
  try { pw = await import('playwright'); } catch { return blocked('playwright', 'npm i playwright && npx playwright install chromium'); }
  let browser;
  try { browser = await pw.chromium.launch(); } catch { return blocked('playwright', 'npx playwright install chromium'); }

  const host = new URL(baseUrl).hostname, tmo = config.timeouts?.pageMs ?? 30000, local = isLocal(baseUrl);
  const am = config.allowMutations;
  const mutate = local || am === true || (Array.isArray(am) && am.includes(host));
  const why = `non-local host ${host}: validated without submitting (set config.allowMutations to include it)`;
  const inv = (readJson(runDir && join(runDir, 'results', 'web.crawl.json'), {})?.meta?.inventory ?? []);
  const itemOf = (route, sel) => inv.find((i) => i.source === route && i.selector === sel)?.id ?? null;
  const tests = [], findings = [], issues = new Map();
  const T = (id, status, msg, itemId, cat = 'functional') => tests.push(test(id, cat, status, redact(msg), { itemId, interaction: ['PASSED', 'FAILED'].includes(status) }));
  // One finding per form+field+check; probes that hit it are listed.
  let cur = null;
  const issue = (key, o, probe) => { const x = issues.get(key) ?? { ...o, route: cur, probes: [] }; if (probe) x.probes.push(probe); issues.set(key, x); };

  const ctx = await guardedContext(browser, { baseURL: baseUrl }, { config, runDir, target });
  await ctx.addInitScript({ content: QN_SRC }); // window.__qn on every document, including pages a submit navigates to
  const page = await ctx.newPage();
  page.setDefaultTimeout(Math.min(tmo, 10000));
  const posts = []; // every POST/PUT/PATCH the page sends, with its response status
  page.on('request', (q) => { if (!['GET', 'HEAD', 'OPTIONS'].includes(q.method())) posts.push({ q, status: null }); });
  page.on('response', (r) => { const p = posts.find((x) => x.q === r.request()); if (p) p.status = r.status(); });
  const settle = () => page.waitForLoadState('load').catch(() => {}).then(() => page.waitForTimeout(300));
  const open = (url) => page.goto(url, { timeout: tmo, waitUntil: 'load' });

  for (const route of routes) {
    const url = new URL(route, baseUrl).href; cur = route;
    try { await open(url); } catch (e) { T(`web.forms.${route}`, 'NOT_TESTED', `page failed to load: ${e.message.split('\n')[0]}`, null); continue; }
    const forms = await page.evaluate(() => [...document.forms].map((fm) => ({
      sel: window.__qn.sel(fm), method: (fm.getAttribute('method') || 'get').toLowerCase(),
      fields: [...fm.elements].filter((e) => /^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(hidden|submit|button|reset|checkbox|radio|file|image|range|color|password)$/.test(e.type) && !e.disabled && !e.readOnly && e.name)
        .map((e) => ({ name: e.name, id: e.id, type: e.type, label: window.__qn.an(e), required: e.required, maxLength: e.maxLength, min: e.min ?? '', sel: window.__qn.sel(e) })),
    })));
    for (const [fi, fm] of forms.entries()) {
      const formId = itemOf(route, fm.sel), fname = `${route} form ${fi + 1}`, tid = `web.forms.${route}.f${fi + 1}`;
      if (!fm.fields.length) { T(tid, 'NOT_APPLICABLE', 'no text-like named fields', formId); continue; }
      const kinds = Object.fromEntries(fm.fields.map((f) => [f.name, kindOf(f)]));
      const base = Object.fromEntries(fm.fields.map((f) => [f.name, validFor(f, kinds[f.name], config.forms?.values)]));
      const F = () => page.locator('form').nth(fi);
      const fill = async (vals) => { for (const f of fm.fields) await F().locator(`[name="${f.name.replace(/"/g, '\\"')}"]`).first().fill(vals[f.name]); };
      // Submit and wait: returns the first write request it sent (or null when the client held it back).
      const submit = async (dbl = false) => {
        const n = posts.length;
        // Separate Playwright clicks (separate tasks, like a user): a button the app disables after the first is not clicked again.
        const btn = F().locator('button:not([type=button]):not([type=reset]),input[type=submit]').first();
        const hasBtn = await btn.count();
        for (let i = 0; i < (dbl ? 2 : 1); i++) {
          if (hasBtn) await btn.click({ timeout: i ? 500 : 5000, noWaitAfter: true }).catch((e) => { if (!i) throw e; });
          else await F().evaluate((el) => el.requestSubmit()).catch(() => {});
        }
        await page.waitForTimeout(dbl ? 1000 : 600); await settle();
        return posts.slice(n);
      };

      // 1. baseline valid submission: learns the endpoint for replays; then reload and back must not resend it.
      let tpl = null, tplWhy = why, sendsWrites = false; // a missing write request means "rejected" only on forms whose valid submission sends one
      if (mutate) {
        await fill(base);
        const sent = await submit();
        const s = sent[0]; sendsWrites = !!s;
        if (!s) tplWhy = 'valid synthetic values sent no write request (held back by the client, or a GET form); server checks not run';
        else if (!(s.status < 400)) tplWhy = `valid synthetic submission rejected (HTTP ${s.status}); server checks not run`;
        else tpl = { url: s.q.url(), method: s.q.method(), ct: s.q.headers()['content-type'] ?? '', body: s.q.postData() ?? '' };
        T(`${tid}.baseline`, s && s.status < 400 ? 'PASSED' : 'NOT_TESTED', tpl ? `valid submission accepted (HTTP ${s.status})` : tplWhy, formId);
        if (tpl) {
          for (const [step, act] of [['reload', () => page.reload({ waitUntil: 'load' })], ['back', () => page.goBack({ waitUntil: 'load' })]]) {
            const n = posts.length; await act().catch(() => {}); await settle();
            const again = posts.slice(n).filter((p) => p.q.url() === tpl.url);
            T(`${tid}.${step}-after-submit`, again.length ? 'FAILED' : 'PASSED', again.length ? `${step} re-sent ${tpl.method} ${new URL(tpl.url).pathname}` : `${step} after submit sent nothing`, formId);
            if (again.length) issue(`${tid}.${step}`, { title: `${fname}: ${step} after submit re-sends the form`, severity: 'S3', feature: 'form resubmission', expected: 'Post/Redirect/Get: reload and back never resend the submission', actual: `${step} re-sent ${tpl.method} ${new URL(tpl.url).pathname} (HTTP ${again[0].status})`, steps: [`open ${route}`, 'submit valid values', step] });
          }
          // 2. double submit: two clicks in one task; a guarded form sends one request or the server refuses the second.
          await open(url); await fill(base);
          const ok = (await submit(true)).filter((p) => p.q.url() === tpl.url && p.status < 400);
          T(`${tid}.double-submit`, ok.length > 1 ? 'FAILED' : 'PASSED', `${ok.length} accepted submission(s) from a double click`, formId);
          if (ok.length > 1) issue(`${tid}.double`, { title: `${fname}: double submit accepted twice`, severity: 'S2', feature: 'double submit', expected: 'one record per user action (button disabled or idempotency key)', actual: `${ok.length} ${tpl.method} ${new URL(tpl.url).pathname} answered ${ok.map((p) => p.status).join(', ')}`, steps: [`open ${route}`, 'fill valid values', 'double-click submit'] });
        }
      } else T(`${tid}.baseline`, 'NOT_TESTED', why, formId);

      // 3. edge probes per field.
      for (const f of fm.fields) {
        const k = kinds[f.name], fieldId = itemOf(route, f.sel);
        for (const [label, value, should] of probesFor(f, k, local)) {
          const id = `${tid}.${f.name}.${label.replace(/\W+/g, '-')}`;
          try {
            await open(url);
            const vals = { ...base, [f.name]: value };
            await fill(vals);
            const fld = F().locator(`[name="${f.name.replace(/"/g, '\\"')}"]`).first();
            const nat = await fld.evaluate((e) => ({ valid: e.checkValidity(), v: e.value, msg: e.validationMessage }));
            const truncated = nat.v !== value;
            if (!mutate) {
              const rej = !nat.valid || truncated;
              T(id, should === 'reject' && !rej ? 'FAILED' : 'PASSED', `${label}: client ${rej ? 'rejects' : 'accepts'} (${why})`, fieldId);
              if (should === 'reject' && !rej) issue(`${tid}.${f.name}.client`, { title: `${fname}: "${f.name}" has no client check for malformed ${k}`, severity: 'S3', feature: 'form validation', expected: `${k} format enforced`, actual: 'native validation accepts', steps: [`open ${route}`, `type the probe into "${f.name}"`] }, label);
              continue;
            }
            const before = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => window.__qn.vis(e) && e.innerText?.trim() && ![...e.children].some((c) => c.innerText?.trim() === e.innerText.trim())).map((e) => e.innerText.trim()));
            const sent = (await submit()).filter((p) => !tpl || p.q.url() === tpl.url);
            const s = sent[0];
            const clientRej = !nat.valid || truncated || (!s && sendsWrites);
            // UI rejected after the browser let it through (JS or server): an error next to the field, every value kept.
            const uiRej = nat.valid && !truncated && (s ? !(s.status < 400) : sendsWrites);
            let bad = false; const uiNotes = [];
            if (uiRej) {
              const ui = await page.evaluate(([old, name, fiIdx]) => {
                const seen = new Set(old), fm = document.forms[fiIdx], el = fm?.elements[name];
                const r0 = el?.getBoundingClientRect(), d = el && (el.getAttribute('aria-describedby') || el.getAttribute('aria-errormessage'));
                const linked = !!d && d.split(/\s+/).some((x) => document.getElementById(x)?.innerText.trim());
                const fresh = [...document.querySelectorAll('body *')].filter((e) => window.__qn.vis(e) && e.innerText?.trim() && !seen.has(e.innerText.trim()) && ![...e.children].some((c) => c.innerText?.trim() === e.innerText.trim()));
                const gap = (r) => Math.hypot(Math.max(0, r.left - r0.right, r0.left - r.right), Math.max(0, r.top - r0.bottom, r0.top - r.bottom));
                const dist = r0 && fresh.length ? Math.min(...fresh.map((e) => gap(e.getBoundingClientRect()))) : null;
                const values = fm ? Object.fromEntries([...fm.elements].filter((e) => e.name).map((e) => [e.name, e.value])) : {};
                return { linked, dist, msg: fresh.map((e) => e.innerText.trim()).join(' | ').slice(0, 120), values };
              }, [before, f.name, fi]).catch(() => null);
              if (ui) {
                if (!ui.linked && ui.dist === null) { bad = true; issue(`${tid}.${f.name}.noerror`, { title: `${fname}: no error shown when "${f.name}" is rejected`, category: 'ux', severity: 'S3', feature: 'error feedback', expected: 'a visible error next to the field', actual: 'submission refused with no new message', steps: [`open ${route}`, `submit the probe in "${f.name}"`] }, label); }
                else if (!ui.linked && ui.dist > 150) { bad = true; issue(`${tid}.${f.name}.far`, { title: `${fname}: error for "${f.name}" is not next to the field`, category: 'ux', severity: 'S3', feature: 'error placement', expected: 'error within ~150px of the field or linked by aria-describedby', actual: `"${ui.msg}" shown ${Math.round(ui.dist)}px away`, steps: [`open ${route}`, `submit the probe in "${f.name}"`] }, label); }
                const lost = Object.entries(vals).filter(([n, v]) => v.trim() && ui.values[n] === '').map(([n]) => n);
                if (lost.length) { bad = true; issue(`${tid}.cleared`, { title: `${fname}: input cleared after a validation error`, category: 'ux', severity: 'S3', feature: 'input preserved', expected: 'every typed value kept after an error', actual: `emptied: ${lost.join(', ')}`, steps: [`open ${route}`, `submit a value the server rejects in "${f.name}"`] }, `${f.name}: ${label}`); }
                uiNotes.push(ui.linked ? 'error linked to field' : ui.dist === null ? 'no error text' : `error ${Math.round(ui.dist)}px away`);
              }
            }
            // server verdict: from the UI submission, else a replay of the learned request with this value (same origin, in-page fetch: guarded).
            const resp = s && await s.q.response().catch(() => null);
            let srv = s ? { status: s.status, ct: resp?.headers()['content-type'] ?? '', body: await resp?.text().catch(() => '') } : null;
            let srvWhy = tplWhy;
            if (!srv && tpl) {
              let body = null;
              if (/json/.test(tpl.ct)) { try { const o = JSON.parse(tpl.body); if (f.name in o) body = JSON.stringify({ ...o, [f.name]: value }); } catch {} }
              else if (/urlencoded/.test(tpl.ct)) { const q = new URLSearchParams(tpl.body); if (q.has(f.name)) { q.set(f.name, value); body = q.toString(); } }
              if (body === null) srvWhy = `field "${f.name}" not found in a ${tpl.ct || 'non'} body; server check not run`;
              else {
                srv = await page.evaluate(async ([u, m, ct, b]) => { const r = await fetch(u, { method: m, headers: { 'content-type': ct }, body: b, redirect: 'manual' }); return { status: r.type === 'opaqueredirect' ? 302 : r.status, ct: r.headers.get('content-type') ?? '', body: await r.text() }; }, [tpl.url, tpl.method, tpl.ct, body]).catch((e) => ({ status: null, err: e.message }));
              }
            }
            const srvRej = srv?.status >= 400; // 3xx (Post/Redirect/Get) = accepted
            const notes = [`client ${clientRej ? 'rejects' : 'accepts'}${truncated ? ' (truncated)' : !nat.valid ? ' (native)' : ''}`, srv?.status ? `server HTTP ${srv.status}` : `server: ${srv?.err ?? srvWhy}`];
            notes.push(...uiNotes);
            if (srv?.status >= 500) { bad = true; issue(`${tid}.${f.name}.5xx`, { title: `${fname}: "${f.name}" edge input crashes the server`, category: 'reliability', severity: 'S2', feature: 'form validation', expected: 'a 4xx validation error', actual: `HTTP ${srv.status}`, steps: [`open ${route}`, `submit an edge value in "${f.name}"`] }, label); }
            if (label === 'XSS-looking' && /html/.test(srv?.ct) && srv?.body?.includes(value)) { bad = true; issue(`${tid}.${f.name}.xss`, { title: `${fname}: "${f.name}" echoes markup unescaped`, category: 'security', severity: 'S2', feature: 'output encoding', expected: 'HTML-escaped echo', actual: 'response body contains the raw <script> probe', steps: [`open ${route}`, `submit <script> in "${f.name}"`] }, label); }
            if (clientRej && srv && !srvRej) { bad = true; issue(`${tid}.${f.name}.agree`, { title: `${fname}: server accepts "${f.name}" values the client rejects`, classification: 'CONFIRMED_DEFECT', confidence: 0.9, severity: 'S2', feature: 'client/server validation', expected: 'server enforces the same rules as the client', actual: `server answered ${srv.status} to a request the UI would block`, steps: [`open ${route}`, `send the form request with the probe in "${f.name}" (bypassing the UI)`] }, label); }
            if (should === 'reject' && !clientRej && srv && !srvRej) { bad = true; issue(`${tid}.${f.name}.${/empty|whitespace/.test(label) ? 'blank' : 'malformed'}`, { title: /empty|whitespace/.test(label) ? `${fname}: blank "${f.name}" accepted` : `${fname}: malformed ${k} accepted in "${f.name}"`, severity: 'S3', confidence: 0.8, feature: 'form validation', expected: `${k} format rejected by client and server`, actual: `client and server (HTTP ${srv.status}) accept it`, steps: [`open ${route}`, `submit the probe in "${f.name}"`] }, label); }
            T(id, bad ? 'FAILED' : 'PASSED', `${label}: ${notes.join('; ')}`, fieldId);
          } catch (e) { T(id, 'FAILED', `${label}: probe failed: ${e.message.split('\n')[0]}`, fieldId); }
        }
      }
    }
  }
  const ver = browser.version(); await browser.close();
  for (const [, x] of issues) {
    const { probes, ...o } = x;
    findings.push(finding({ category: 'functional', classification: 'SUSPECTED_DEFECT', confidence: 0.8, ...o, actual: redact(o.actual), description: redact(probes.length ? `Probes: ${probes.join(', ')}` : '') }));
  }
  return { tool: 'playwright', toolVersion: ver, tests, findings, meta: { routes: routes.length, mutationsAllowed: mutate } };
}, import.meta.url);
