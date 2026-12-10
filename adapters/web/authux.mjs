// web.authux: OTP, password-field and session UX. Extends web.auth (login) and ux.friction (generic autocomplete gaps):
// here split-box OTP behaviour (paste, auto-advance), resend cooldown, password paste/toggle/autocomplete tokens, and live
// wrong/expired/throttled OTP, logout, return-URL and remember-me checks.
// Static checks (GET + in-page events, nothing submitted) always run. Live checks submit forms and log in, so they need
// config.roles AND a host that allows mutations (local, or listed in config.allowMutations); otherwise NOT_TESTED.
// config.authux: { otpUrl?, privateUrl?, logoutUrl?, role?, expiredOtpEnv?, wrongOtp?, maxOtpAttempts? (6), maxPages? (30) }
import { define, blocked, finding, test, redact } from '../lib.mjs';
import { guardedContext, routesOf, login } from './auth.mjs';
import { authorize } from '../../orchestrator/policy.mjs';

const ERR = /incorrect|invalid|wrong|expired|did ?n.?t match|not valid|try again|too many/i;
const LOCK = /too many|locked|try again (later|in)|attempts? (left|remaining)|temporarily/i;

// In-page scan (serialized by Playwright: no outer references). Indices are into document.querySelectorAll('input').
function scan() {
  const ins = [...document.querySelectorAll('input')];
  const txt = (e) => [e.name, e.id, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].join(' ');
  const pw = ins.filter((e) => e.type === 'password').map((e) => {
    const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
    e.dispatchEvent(ev);
    const scope = e.form ?? e.parentElement?.parentElement ?? document.body;
    const toggle = [...scope.querySelectorAll('button,[role=button],input[type=checkbox]')]
      .some((b) => /show|hide|reveal|visib/i.test([b.innerText, b.getAttribute('aria-label'), b.title, b.labels?.[0]?.innerText].join(' ')));
    return { name: e.name || e.id || 'password', ac: (e.getAttribute('autocomplete') || '').toLowerCase(), pasteBlocked: ev.defaultPrevented, toggle };
  });
  const cand = ins.filter((e) => !['hidden', 'password', 'checkbox', 'radio', 'submit', 'button', 'email'].includes(e.type));
  const groups = new Map();
  for (const e of cand) { const k = e.form ?? e.parentElement; groups.set(k, [...(groups.get(k) ?? []), e]); }
  const otps = [];
  for (const g of groups.values()) {
    const boxes = g.filter((e) => e.maxLength === 1);
    const f = boxes.length >= 4 ? boxes : g.filter((e) => e.autocomplete === 'one-time-code' || /otp|one.?time|verification|passcode|\bcode\b/i.test(txt(e))).slice(0, 1);
    if (!f.length) continue;
    otps.push({ idx: f.map((e) => ins.indexOf(e)), split: f.length > 1, len: f.length > 1 ? f.length : f[0].maxLength > 0 ? f[0].maxLength : 6,
      ac: f.some((e) => e.getAttribute('autocomplete') === 'one-time-code'),
      numeric: f.every((e) => ['numeric', 'tel', 'decimal'].includes(e.inputMode) || ['tel', 'number'].includes(e.type)) });
  }
  const rs = [...document.querySelectorAll('a,button,[role=button]')].find((e) => /resend|send (it |code |a new code )?again|new code|did ?n.?t (get|receive)/i.test(e.innerText));
  const resend = rs ? { cooldown: rs.disabled || rs.getAttribute('aria-disabled') === 'true' || /\d+\s*(s|secs?|seconds)\b|\d+:\d\d/.test(rs.parentElement?.innerText ?? rs.innerText) } : null;
  const remember = [...document.querySelectorAll('input[type=checkbox]')].findIndex((e) => /remember|keep me|stay signed/i.test(txt(e)));
  return { pw, otps, resend, remember, hasPassword: pw.length > 0 };
}

export const run = define('web.authux', async ({ runDir, baseUrl, target, config }) => {
  if (!baseUrl) return { tool: 'playwright', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  let pw;
  try { pw = await import('playwright'); } catch { return blocked('playwright', 'npm i playwright && npx playwright install chromium'); }
  const ax = config.authux ?? {}, roles = config.roles ?? [], tmo = config.timeouts?.pageMs ?? 30000;
  const host = new URL(baseUrl).hostname;
  const mut = authorize({ action: 'request', method: 'POST', url: baseUrl, config, rateLimit: false, log: false }); // same rule the browser guard enforces
  const tests = [], findings = [];
  const T = (id, cat, status, msg) => tests.push(test(`web.authux.${id}`, cat, status, redact(msg)));
  const F = (route, category, severity, title, actual, expected, o = {}) => findings.push(finding({ route, category, severity, title, actual, expected,
    priority: severity <= 'S2' ? 'P1' : 'P2', confidence: 0.8, description: `${title}. Expected: ${expected}`, ...o }));
  const pathOf = (u) => new URL(u, baseUrl).pathname;

  const browser = await pw.chromium.launch();
  const newPage = async () => { const c = await guardedContext(browser, { baseURL: baseUrl }, { config, runDir, target }); const p = await c.newPage(); p.setDefaultTimeout(tmo); return p; };
  try {
    // ---- static: every route plus login/OTP urls. ponytail: visits each route once; filter by crawl inventory if runs get slow.
    const urls = [...new Set([...routesOf(runDir, config), ...roles.map((r) => r.loginUrl).filter(Boolean), ax.otpUrl].filter(Boolean))].slice(0, ax.maxPages ?? 30);
    const page = await newPage();
    let otpUrl = ax.otpUrl, otpLen = 6;
    const seen = new Set();
    for (const u of urls) {
      const before = findings.length;
      const resp = await page.goto(u).catch(() => null);
      const route = pathOf(page.url()); // a private route redirecting to /login is /login
      if (!resp || resp.status() >= 400 || seen.has(route)) continue;
      seen.add(route);
      const s = await page.evaluate(scan);
      if (!s.pw.length && !s.otps.length) continue;
      for (const p of s.pw) {
        if (p.pasteBlocked) F(route, 'ux', 'S3', `Password field "${p.name}" blocks paste`, 'paste event is cancelled', 'paste allowed so password managers work (NIST 800-63B)');
        if (!p.toggle) F(route, 'ux', 'S4', `Password field "${p.name}" has no show/hide toggle`, 'no show/reveal control near the field', 'a show/hide password toggle', { classification: 'PRODUCT_IMPROVEMENT' });
        if (!['current-password', 'new-password'].includes(p.ac)) F(route, 'ux', 'S4', `Password field "${p.name}" lacks autocomplete current-password/new-password`, `autocomplete="${p.ac}"`, 'autocomplete="current-password" (login) or "new-password" (signup/reset)', { classification: 'PRODUCT_IMPROVEMENT' });
      }
      for (const g of s.otps) {
        if (!otpUrl || otpUrl === u) [otpUrl, otpLen] = [page.url(), g.len];
        const gaps = [!g.ac && 'no autocomplete="one-time-code" (no SMS/email autofill)', !g.numeric && 'no inputmode="numeric" (text keyboard)'].filter(Boolean);
        if (gaps.length) F(route, 'ux', 'S4', 'OTP input lacks one-time-code autofill or numeric keyboard', gaps.join('; '), 'autocomplete="one-time-code" on the (first) OTP input and inputmode="numeric" on every box', { classification: 'PRODUCT_IMPROVEMENT' });
        if (!g.split) continue;
        const code = '1234567890'.slice(0, g.len);
        // ponytail: synthetic paste event (no OS clipboard); an app relying only on native insertion into one hidden input reads as a miss.
        const pasted = await page.evaluate(([idx, code]) => {
          const ins = document.querySelectorAll('input'), b = idx.map((i) => ins[i]); const dt = new DataTransfer(); dt.setData('text/plain', code);
          b[0].focus(); b[0].dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
          const v = b.map((x) => x.value).join(''); b.forEach((x) => (x.value = '')); return v;
        }, [g.idx, code]);
        await page.locator('input').nth(g.idx[0]).focus(); await page.keyboard.type('1');
        const advanced = await page.evaluate((i) => document.activeElement === document.querySelectorAll('input')[i], g.idx[1]);
        await page.locator('input').nth(g.idx[0]).fill('');
        const issues = [pasted !== code && `pasting "${code}" into the first box left "${pasted}"`, !advanced && 'typing a digit does not move focus to the next box'].filter(Boolean);
        if (issues.length) F(route, 'ux', 'S3', 'Split OTP boxes do not accept a pasted code or auto-advance', issues.join('; '), 'pasting the full code fills every box; typing a digit moves to the next box');
      }
      if (s.otps.length && s.resend && !s.resend.cooldown) F(route, 'security', 'S3', 'OTP resend has no cooldown or timer', 'resend control is enabled immediately with no countdown', 'resend disabled with a visible countdown (limits SMS cost/pumping and user confusion)');
      T(`static.${route}`, 'ux', findings.length > before ? 'FAILED' : 'PASSED', `${s.pw.length} password, ${s.otps.length} OTP inputs; ${findings.length - before} issues`);
    }
    await page.context().close();

    // ---- live
    const role = roles.find((r) => r.name === ax.role) ?? roles[0];
    const missing = role && (role.steps ?? []).map((x) => x.valueEnv).filter((e) => e && !process.env[e]);
    const why = !role ? 'no config.roles: live OTP/session checks need a test account'
      : !mut.allow ? `live checks submit forms, policy refuses POST to ${host}: ${mut.reason}`
      : missing.length ? `missing env: ${missing.join(', ')}` : null;
    const NT = (id, cat, reason) => T(id, cat, 'NOT_TESTED', reason);
    if (why) { for (const [id, cat] of [['otp.expired', 'security'], ['otp.wrong', 'ux'], ['otp.limit', 'security'], ['session.remember', 'auth'], ['session.logout', 'auth'], ['session.expiry', 'auth']]) NT(id, cat, why); return { tool: 'playwright', tests, findings }; }

    // OTP: expired, wrong (clear error), then repeat wrong until a lockout/throttle signal or the cap.
    // A throw in one live block marks its checks BLOCKED and keeps everything already collected.
    const guard = async (ids, fn) => { try { await fn(); } catch (e) { for (const id of ids) if (!tests.some((t) => t.id === `web.authux.${id}`)) T(id, 'auth', 'BLOCKED', String(e.message).split('\n')[0]); } };
    if (!otpUrl) for (const id of ['otp.expired', 'otp.wrong', 'otp.limit']) NT(id, 'security', 'no OTP input found (set config.authux.otpUrl)');
    else await guard(['otp.expired', 'otp.wrong', 'otp.limit'], async () => {
      const op = await newPage(), route = pathOf(otpUrl);
      const submit = async (code) => {
        await op.goto(otpUrl);
        const g = (await op.evaluate(scan)).otps[0]; if (!g) throw new Error(`no OTP input at ${route}`);
        const at = (k) => op.locator('input').nth(k);
        if (g.split) for (const [j, k] of g.idx.entries()) await at(k).fill(code[j] ?? ''); else await at(g.idx[0]).fill(code);
        const [r] = await Promise.all([op.waitForNavigation({ timeout: 10000 }).catch(() => null), at(g.idx.at(-1)).press('Enter')]);
        const after = await op.evaluate(scan), text = await op.evaluate(() => document.body.innerText);
        return { status: r?.status() ?? 200, text, still: after.otps.length > 0 };
      };
      const rejected = (r) => r.status >= 400 || ERR.test(r.text) || r.still;
      const expired = ax.expiredOtpEnv && process.env[ax.expiredOtpEnv];
      if (!expired) NT('otp.expired', 'security', 'set config.authux.expiredOtpEnv to an env var holding a known-expired code');
      else {
        const r = await submit(expired);
        T('otp.expired', 'security', rejected(r) ? 'PASSED' : 'FAILED', rejected(r) ? 'expired code rejected' : 'expired code accepted');
        if (!rejected(r)) F(route, 'security', 'S2', 'Expired OTP is accepted', 'a known-expired code was accepted', 'expired codes rejected with a message to request a new one');
      }
      const wrong = ax.wrongOtp ?? '0'.repeat(otpLen);
      let r = await submit(wrong);
      const clear = r.status >= 400 || ERR.test(r.text);
      T('otp.wrong', 'ux', clear ? 'PASSED' : 'FAILED', clear ? 'wrong code shows an error' : rejected(r) ? 'wrong code: no error message' : 'wrong code accepted');
      if (!rejected(r)) F(route, 'security', 'S1', 'Wrong OTP is accepted', `code ${wrong} was accepted`, 'wrong codes rejected');
      else if (!clear) F(route, 'ux', 'S3', 'Wrong OTP shows no clear error', 'the form re-renders without any message', 'a visible error such as "Incorrect code, N attempts left"');
      const max = ax.maxOtpAttempts ?? 6; let n = 1;
      const limited = () => [429, 423].includes(r.status) || LOCK.test(r.text);
      while (!limited() && n < max) { r = await submit(wrong); n++; }
      T('otp.limit', 'security', limited() ? 'PASSED' : 'FAILED', limited() ? `limit signalled after ${n} wrong attempts` : `${n} wrong attempts, no lockout or throttle`);
      if (!limited()) F(route, 'security', 'S2', 'No limit on wrong OTP attempts', `${n} wrong codes in a row: no 429, lockout or "attempts left" message`, 'lockout, throttle or attempt counter after a few wrong codes (stops OTP brute force)');
      await op.context().close();
    });

    // Session: login with remember me, private page cacheability, logout + cookie replay, return URL after expiry.
    await guard(['session.remember', 'session.logout', 'session.expiry'], async () => {
    const sp = await newPage();
    let rem = -1;
    const loginPath = await login(sp, role, async (p) => { rem = (await p.evaluate(scan)).remember; if (rem >= 0) await p.locator('input[type=checkbox]').nth(rem).check(); });
    if (pathOf(sp.url()) === loginPath) for (const id of ['session.remember', 'session.logout', 'session.expiry']) NT(id, 'auth', `login as ${role.name} did not leave ${loginPath}`);
    else {
      if (rem < 0) NT('session.remember', 'auth', 'no "remember me" checkbox on the login page');
      else {
        const ok = (await sp.context().cookies()).some((c) => c.expires > Date.now() / 1000 + 86400);
        T('session.remember', 'auth', ok ? 'PASSED' : 'FAILED', ok ? 'persistent cookie set' : 'only session cookies after "remember me"');
        if (!ok) F(loginPath, 'functional', 'S3', '"Remember me" does not persist the session', 'every cookie set at login is a session cookie', 'a cookie lasting days/weeks when "remember me" is ticked');
      }
      const privateUrl = new URL(ax.privateUrl ?? sp.url(), baseUrl).href, priv = pathOf(privateUrl);
      const isPrivate = async (p) => pathOf(p.url()) === priv && !(await p.evaluate(scan)).hasPassword;
      const resp = await sp.goto(privateUrl);
      if (!(await isPrivate(sp))) { NT('session.logout', 'auth', `${priv} not reachable after login`); NT('session.expiry', 'auth', `${priv} not reachable after login`); }
      else {
        const cc = resp?.headers()['cache-control'] ?? '';
        if (!/no-store/i.test(cc)) F(priv, 'auth', 'S3', 'Private page is cacheable: Back after logout can show it', `Cache-Control: ${cc || '(none)'}`, 'Cache-Control: no-store on authenticated pages');
        const saved = await sp.context().cookies();
        const out = ax.logoutUrl ? null : sp.getByRole('link', { name: /log ?out|sign ?out/i }).or(sp.getByRole('button', { name: /log ?out|sign ?out/i })).first();
        if (out && !(await out.count())) NT('session.logout', 'auth', 'no logout link/button (set config.authux.logoutUrl)');
        else {
          if (out) await out.click(); else await sp.goto(ax.logoutUrl);
          await sp.waitForLoadState().catch(() => {});
          const rp = await newPage(); await rp.context().addCookies(saved); await rp.goto(privateUrl);
          const alive = await isPrivate(rp); await rp.context().close();
          T('session.logout', 'auth', alive || !/no-store/i.test(cc) ? 'FAILED' : 'PASSED', alive ? 'old session cookie still opens the private page' : `session ended; Cache-Control: ${cc || '(none)'}`);
          if (alive) F(priv, 'auth', 'S1', 'Logout does not end the session', 'the pre-logout cookie still opens the private page', 'logout invalidates the session server-side');
        }
        const ep = await newPage(); await ep.goto(privateUrl);
        const u = new URL(ep.url()), anon = await isPrivate(ep), onLogin = (await ep.evaluate(scan)).hasPassword;
        const keeps = decodeURIComponent(u.search + u.hash).includes(priv);
        await ep.context().close();
        T('session.expiry', 'auth', !anon && onLogin && keeps ? 'PASSED' : 'FAILED', anon ? 'private page served with no session' : `no session -> ${u.pathname}${u.search}`);
        if (anon) F(priv, 'auth', 'S1', 'Private page is served without a session', 'opened with no cookies', 'redirect to login', { confidence: 0.5 });
        else if (onLogin && !keeps) F(priv, 'ux', 'S3', 'Expired session loses the return URL', `redirected to ${u.pathname}${u.search} without ${priv}`, 'login URL carries the original page (e.g. ?next=) and returns there after sign-in');
      }
    }
    await sp.context().close();
    });
    return { tool: 'playwright', tests, findings, meta: { otpUrl: otpUrl ?? null, live: true } };
  } finally { await browser.close(); }
}, import.meta.url);
