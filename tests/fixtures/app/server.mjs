// Fixture app with intentional defects. See KNOWN_DEFECTS.md. Port from PORT env, default 4599.
import { createServer } from 'node:http';

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:sans-serif;margin:16px}.wide{width:1200px;background:#ddd;height:40px}.b1{margin-right:4px}.b2{margin-right:23px}.b3{margin-right:9px}</style></head><body>${body}</body></html>`;

const pages = {
  '/': page('Fixture Home', `<h1>Welcome to Fixture Shop</h1>
<nav><a href="/about">About</a> <a href="/signup">Sign up</a> <a href="/missing">Old pricing</a></nav>
<p>Recieve our newsletter and manage your acount settings.</p>
<div class="wide">Wide banner</div>
<div><button class="b1">Save</button><button class="b2">Cancel</button><button class="b3">Reset</button></div>
<img src="/logo.svg">
<input type="text" name="q" placeholder="">
<script>console.error('fixture: intentional console error');</script>`),
  '/about': page('About', `<h1>About us</h1><p>We sell widgets.</p><a href="/">Home</a>`),
  '/signup': page('Sign up', `<h1>Create account</h1><form method="post" action="/api/signup"><label for="e">Email</label><input id="e" name="email" type="text"><button>Join</button></form><a href="/">Home</a>`),
};
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };

// Auth/OTP UX (KNOWN_DEFECTS 30-39): /ax is defective, /ax-ok is the same flow done right. Not linked from / on purpose
// (integration tests crawl / and count its defects). Login ann / fx-pass; OTP 123456 valid, 111111 expired.
const AX = { sessions: new Set(), tries: new Map() };
export const resetAuthux = () => { AX.sessions.clear(); AX.tries.clear(); };
const sidOf = (req) => /(?:^|;\s*)sid=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
const formOf = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)).on('end', () => r(new URLSearchParams(b))); });
const html = (res, code, body, h = {}) => { res.writeHead(code, { 'content-type': 'text/html', ...h }); res.end(body); };
const axLogin = (P, ok, q, msg = '') => page('Sign in', `<h1>Sign in</h1>${msg && `<p role="alert">${msg}</p>`}<form method="post" action="${P}/login${q}">
<label for="u">Email</label><input id="u" name="user" autocomplete="username">
<label for="pw">Password</label><input id="pw" name="pass" type="password" ${ok ? 'autocomplete="current-password"' : 'autocomplete="off" onpaste="return false"'}>
${ok ? `<button type="button" aria-label="Show password" onclick="pw.type=pw.type==='password'?'text':'password'">Show</button>` : ''}
<label><input type="checkbox" name="remember"> Remember me</label><button id="go">Sign in</button></form>`);
const axOtp = (P, ok, msg = '') => page('Verify', `<h1>Enter code</h1><p>We sent a 6-digit code to your phone.</p>${msg && `<p role="alert">${msg}</p>`}
<form id="f" method="post" action="${P}/otp">${[1, 2, 3, 4, 5, 6].map((i) => `<input name="d${i}" maxlength="1" aria-label="Digit ${i}"${ok ? ` inputmode="numeric"${i === 1 ? ' autocomplete="one-time-code"' : ''}` : ''}>`).join('')}<button>Verify</button></form>
${ok ? `<button type="button" disabled>Resend code in 30s</button><script>
const b = [...document.querySelectorAll('#f input')];
b.forEach((x, i) => { x.addEventListener('input', () => x.value && b[i + 1]?.focus());
  x.addEventListener('paste', (e) => { const t = e.clipboardData.getData('text').replace(/\\D/g, ''); if (t.length < 2) return; e.preventDefault(); b.forEach((y, j) => (y.value = t[j] ?? '')); }); });
</script>` : `<a href="${P}/otp">Resend code</a>`}`);

async function authux(req, res, ok, p, q) {
  const P = ok ? '/ax-ok' : '/ax', sid = sidOf(req), post = req.method === 'POST';
  if (p === '/login' && !post) return html(res, 200, axLogin(P, ok, q));
  if (p === '/login') {
    const f = await formOf(req);
    if (f.get('user') !== 'ann' || f.get('pass') !== 'fx-pass') return html(res, 401, axLogin(P, ok, q, 'Wrong email or password.'));
    const s = Math.random().toString(36).slice(2); AX.sessions.add(s);
    const next = new URLSearchParams(q).get('next');
    return html(res, 302, '', { location: ok && /^\/[^/\\]/.test(next ?? '') ? next : `${P}/account`, // #38: bad drops the return URL
      'set-cookie': `sid=${s}; HttpOnly; Path=/${ok && f.get('remember') ? '; Max-Age=2592000' : ''}` }); // #39: bad ignores remember me
  }
  if (p === '/account') {
    if (!AX.sessions.has(sid)) return html(res, 302, '', { location: ok ? `${P}/login?next=${encodeURIComponent(P + '/account')}` : `${P}/login` });
    return html(res, 200, page('Account', `<h1>Your account</h1><p>Signed in as ann.</p><a href="${P}/logout">Log out</a>`), ok ? { 'cache-control': 'no-store' } : {}); // #37
  }
  if (p === '/logout') { AX.sessions.delete(sid); return html(res, 302, '', { location: `${P}/login`, 'set-cookie': 'sid=; Path=/; Max-Age=0' }); }
  if (p === '/otp' && !post) return html(res, 200, axOtp(P, ok));
  if (p === '/otp') {
    const f = await formOf(req), code = [1, 2, 3, 4, 5, 6].map((i) => f.get(`d${i}`) ?? '').join('');
    const n = (AX.tries.get(P) ?? 0) + 1; AX.tries.set(P, n);
    if (ok && n > 5) return html(res, 429, page('Locked', '<h1>Too many attempts</h1><p>Try again in 15 minutes.</p>'));
    if (code === '123456' || (!ok && code === '111111')) return html(res, 200, page('Verified', '<h1>Code verified</h1>')); // #35: bad accepts the expired code
    if (!ok) return html(res, 200, axOtp(P, ok)); // #33 no error, #34 no limit
    return html(res, 200, axOtp(P, ok, code === '111111' ? 'This code has expired. Request a new one.' : `Incorrect code. ${5 - n} attempts left.`));
  }
  html(res, 404, page('Not found', '<h1>Not found</h1>'));
}

export const server = createServer((req, res) => {
  const { pathname: p, search } = new URL(req.url, 'http://x');
  const ax = /^\/ax(-ok)?(\/.*)$/.exec(p);
  if (ax) return authux(req, res, !!ax[1], ax[2], search);
  if (pages[p]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pages[p]); }
  if (p === '/logo.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#06c"/></svg>'); }
  if (p === '/api/users') return json(res, 200, [{ id: 1, username: 'ann' }]); // contract wants "name"
  if (p === '/api/admin') return json(res, 200, { secret: 'admin-panel', users: 3 }); // no auth
  if (p === '/api/slow') return setTimeout(() => json(res, 200, { ok: true }), 1500);
  if (p === '/api/health') return json(res, 200, { status: 'ok' });
  if (p === '/api/signup' && req.method === 'POST') { req.resume(); return json(res, 200, { ok: true }); } // accepts any email
  res.writeHead(404, { 'content-type': 'text/html' }); res.end(page('Not found', '<h1>Not found</h1>'));
});

if (process.argv[1]?.endsWith('server.mjs'))
  server.listen(Number(process.env.PORT) || 4599, () => console.log('fixture on ' + (process.env.PORT || 4599)));
