// Fixture app with intentional defects. See KNOWN_DEFECTS.md. Port from PORT env, default 4599.
import { createServer } from 'node:http';

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:sans-serif;margin:16px}.wide{width:1200px;background:#ddd;height:40px}.b1{margin-right:4px}.b2{margin-right:23px}.b3{margin-right:9px}</style></head><body>${body}</body></html>`;

const addressPage = (err = '') => page('Delivery address', `<h1>Delivery address</h1><form method="post" action="/shipping">
<label for="ct">City</label><input id="ct" name="city" required>
<label for="zp">PIN code</label><input id="zp" name="pin" required pattern="[0-9]{6}" aria-describedby="zp-err"><span id="zp-err">${err}</span>
<button>Save address</button></form><a href="/">Home</a>`);
// ok=false plants: position ignored (20), denied -> spinner forever (21), no timeout option -> hang (22),
// map SDK failure -> empty box (23), suggestions pickable by mouse only (24).
const geo = (ok) => `<h1>Find a store</h1><div class="spinner" aria-busy="true">Locating...</div><p id="where"></p>
<label for="addr">Address</label><input id="addr" role="combobox" aria-autocomplete="list" aria-controls="sug" aria-expanded="false" placeholder="Enter your address" autocomplete="off">
<ul id="sug" role="listbox"></ul><div id="map" style="width:300px;height:150px;border:1px solid #999"></div>
<script src="/geo/map-sdk.js"${ok ? ` onerror="document.getElementById('map').textContent='Map could not load. Try again later.'"` : ''}></script>
<script>
const $ = (i) => document.getElementById(i), addr = $('addr'), sug = $('sug'), stop = () => document.querySelector('.spinner')?.remove();
if (window.FakeMap) FakeMap($('map'));
let act = -1;
addr.oninput = () => { act = -1; sug.innerHTML = ['Main Street 1', 'Market Road 2', 'Maple Avenue 3'].filter((s) => addr.value && s.startsWith(addr.value))
  .map((s, i) => '<li role="option" id="o' + i + '">' + s + '</li>').join(''); addr.setAttribute('aria-expanded', String(!!sug.children.length)); };
sug.onclick = (e) => { if (e.target.getAttribute('role') === 'option') { addr.value = e.target.textContent; sug.innerHTML = ''; } };
${ok ? `addr.onkeydown = (e) => {
  const o = [...sug.children]; if (!o.length) return;
  if (e.key === 'ArrowDown') { act = (act + 1) % o.length; o.forEach((x, i) => x.setAttribute('aria-selected', String(i === act))); addr.setAttribute('aria-activedescendant', o[act].id); e.preventDefault(); }
  if (e.key === 'Enter' && act >= 0) { addr.value = o[act].textContent; sug.innerHTML = ''; e.preventDefault(); }
};` : ''}
navigator.geolocation.getCurrentPosition(${ok
    ? `(p) => { stop(); $('where').textContent = 'Stores near ' + p.coords.latitude.toFixed(2) + ', ' + p.coords.longitude.toFixed(2); },
  () => { stop(); $('where').textContent = 'Location unavailable. Enter your address instead.'; addr.focus(); }, { timeout: 5000 }`
    : `() => {}, () => {}`});
</script>`;

const pages = {
  '/': page('Fixture Home', `<h1>Welcome to Fixture Shop</h1>
<nav><a href="/about">About</a> <a href="/signup">Sign up</a> <a href="/missing">Old pricing</a> <a href="/address">Delivery address</a> <a href="/contact">Contact details</a> <a href="/details">Your details</a> <a href="/shipping">Shipping</a></nav>
<p>Recieve our newsletter and manage your acount settings.</p>
<div class="wide">Wide banner</div>
<div><button class="b1">Save</button><button class="b2">Cancel</button><button class="b3">Reset</button></div>
<img src="/logo.svg">
<input type="text" name="q" placeholder="">
<script>console.error('fixture: intentional console error');</script>`),
  '/about': page('About', `<h1>About us</h1><p>We sell widgets.</p><a href="/">Home</a>`),
  // Friction defects (ux.friction): location captured but address typed by hand; city/state not derived from the PIN code.
  '/address': page('Delivery address', `<h1>Delivery address</h1><form method="post" action="/api/address" aria-label="Delivery address">
<button type="button" id="loc">Use my current location</button> <span id="where"></span><br>
<label for="a1">Address line 1</label><input id="a1" name="address1" type="text" required><br>
<label for="pin">PIN code</label><input id="pin" name="pin" type="text" required><br>
<label for="city">City</label><input id="city" name="city" type="text" required><br>
<label for="st">State</label><input id="st" name="state" type="text" required><br>
<button>Save address</button></form><a href="/">Home</a>
<script>document.getElementById('loc').onclick = () => navigator.geolocation.getCurrentPosition((p) => { document.getElementById('where').textContent = 'Location captured'; }, () => {});</script>`),
  // Friction defect: the same phone number asked twice in one form.
  '/contact': page('Contact details', `<h1>Contact details</h1><form method="post" action="/api/contact" aria-label="Contact details">
<label for="fn">Full name</label><input id="fn" name="fullName" autocomplete="name" required><br>
<label for="mob">Mobile number</label><input id="mob" name="mobile" type="tel" autocomplete="tel" required><br>
<label for="em">Email</label><input id="em" name="email" type="email" autocomplete="email" required><br>
<label for="ph2">Phone number for delivery updates</label><input id="ph2" name="deliveryPhone" type="tel" autocomplete="tel" required><br>
<button>Continue</button></form><a href="/">Home</a>`),
  // Forms for web.forms (defects 13-18): client/server disagree, error far from field, no double-submit guard, input cleared, no PRG.
  '/details': page('Your details', `<h1>Your details</h1><p id="banner" aria-live="polite"></p><div style="height:600px">Please fill in the form below.</div>
<form id="details"><label for="nm">Full name</label><input id="nm" name="name" required maxlength="40">
<label for="mb">Mobile number</label><input id="mb" name="mobile" type="tel" required>
<label for="pc">PIN code</label><input id="pc" name="pincode" required pattern="[1-9][0-9]{5}">
<label for="pn">PAN</label><input id="pn" name="pan" required><button>Save details</button></form><a href="/">Home</a>
<script>details.onsubmit = async (e) => { e.preventDefault(); banner.textContent = '';
  const d = Object.fromEntries(new FormData(details));
  if (!/^[6-9][0-9]{9}$/.test(d.mobile)) { banner.textContent = 'Enter a valid 10 digit mobile number'; return; }
  const r = await fetch('/api/details', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
  banner.textContent = r.ok ? 'Saved' : (await r.json()).error; };</script>`),
  '/shipping': addressPage(),
  // UI states (web.states, defects 40-44): /items renders "undefined" when empty, has no loading indicator, hangs on 500,
  // goes blank on a network failure and lets long names overflow. /items-ok handles every state (its empty state is only a
  // "+ New item" link, a next step with no wording); it must yield no finding.
  '/items': page('Items', `<h1>Items</h1><p id="count"></p><ul id="list"></ul>
<script>fetch('/api/items').then((r) => (r.ok ? r.json() : new Promise(() => {}))).then((d) => {
  document.getElementById('count').textContent = d.length + ' items, latest: ' + (d[0] && d[0].name);
  document.getElementById('list').innerHTML = d.map((i) => '<li>' + i.name + '</li>').join('');
});</script>`),
  '/items-ok': page('Items', `<h1>Items</h1><div id="out" role="status" aria-busy="true">Loading items…</div>
<style>#out li{overflow-wrap:anywhere}</style>
<script>const out = document.getElementById('out');
function load() {
  out.setAttribute('aria-busy', 'true'); out.textContent = 'Loading items…';
  fetch('/api/items').then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((d) => {
    out.removeAttribute('aria-busy');
    out.innerHTML = d.length ? '<ul>' + d.map((i) => '<li></li>').join('') + '</ul>' : '<a href="/about">+ New item</a>';
    out.querySelectorAll('li').forEach((li, n) => { li.textContent = d[n].name; });
  }).catch(() => { out.removeAttribute('aria-busy'); out.innerHTML = 'Could not load items. <button>Retry</button>'; out.querySelector('button').onclick = load; });
}
load();</script>`),
  '/signup': page('Sign up', `<h1>Create account</h1><form method="post" action="/api/signup"><label for="e">Email</label><input id="e" name="email" type="text"><button>Join</button></form><a href="/">Home</a>`),
  // Location/maps (KNOWN_DEFECTS 20-24): /geo/stores is broken, /geo/stores-ok is the same page done right.
  '/geo/stores': page('Stores', geo(false)),
  '/geo/stores-ok': page('Stores', geo(true)),
};
export const records = { details: [], shipping: [] };
const body = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => r(s)); });
// Visual-regression fixture (not linked from /): fixed 800x400 canvas so page height never changes. ?regress=1 plants defects 50-52.
const visualPage = (r) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Visual</title><style>body{margin:0;font:16px sans-serif}
#c{position:relative;width:800px;height:400px;background:#fff}#c>*{position:absolute;margin:0;border:0}
#buy{top:80px;left:${r ? 400 : 20}px;width:100px;height:36px;background:#06c;color:#fff}
#ship{top:160px;left:20px;width:300px;height:40px;line-height:40px;background:${r ? '#c22' : '#2a2'};color:#fff}
#help{top:240px;left:20px;width:120px;height:30px;line-height:30px;background:#eee}</style></head>
<body><div id="c"><h1 style="top:10px;left:20px">Visual fixture</h1><button id="buy">Buy now</button><div id="ship">Free shipping</div>${r ? '' : '<div id="help">Help</div>'}</div></body></html>`;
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
  const u = new URL(req.url, 'http://x'), p = u.pathname, search = u.search;
  if (p === '/api/details' && req.method === 'POST') return body(req).then((b) => {
    let d; try { d = JSON.parse(b); } catch { return json(res, 400, { error: 'Bad request' }); }
    if (!String(d.name ?? '').trim()) return json(res, 400, { error: 'Name is required' });
    if (!/^[0-9]{10}$/.test(d.mobile ?? '')) return json(res, 400, { error: 'Enter a valid mobile number' });
    records.details.push(d); return json(res, 201, { id: records.details.length }); // pincode and PAN never checked; no duplicate guard
  });
  if (p === '/shipping' && req.method === 'POST') return body(req).then((b) => {
    const f = new URLSearchParams(b), html = { 'content-type': 'text/html' };
    if (!/^[1-9][0-9]{5}$/.test(f.get('pin') ?? '')) { res.writeHead(422, html); return res.end(addressPage('Enter a valid PIN code')); } // re-rendered empty
    records.shipping.push(Object.fromEntries(f)); res.writeHead(200, html); res.end(page('Address saved', '<h1>Address saved</h1><a href="/">Home</a>')); // 200, not a redirect
  });
  const ax = /^\/ax(-ok)?(\/.*)$/.exec(p);
  if (ax) return authux(req, res, !!ax[1], ax[2], search);
  if (p === '/visual') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(visualPage(u.searchParams.get('regress') === '1')); }
  if (pages[p]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pages[p]); }
  if (p === '/logo.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#06c"/></svg>'); }
  if (p === '/geo/map-sdk.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.FakeMap = (el) => { const i = new Image(); i.alt = 'map'; i.src = '/geo/tiles/1/2/3.png'; el.append(i); };"); }
  if (p.startsWith('/geo/tiles/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cde"/></svg>'); }
  if (p === '/api/users') return json(res, 200, [{ id: 1, username: 'ann' }]); // contract wants "name"
  if (p === '/api/admin') return json(res, 200, { secret: 'admin-panel', users: 3 }); // no auth
  if (p === '/api/slow') return setTimeout(() => json(res, 200, { ok: true }), 1500);
  if (p === '/api/items') return json(res, 200, [{ id: 1, name: 'Blue widget' }, { id: 2, name: 'Red widget' }]);
  if (p === '/api/health') return json(res, 200, { status: 'ok' });
  if (p === '/api/signup' && req.method === 'POST') { req.resume(); return json(res, 200, { ok: true }); } // accepts any email
  res.writeHead(404, { 'content-type': 'text/html' }); res.end(page('Not found', '<h1>Not found</h1>'));
});

if (process.argv[1]?.endsWith('server.mjs'))
  server.listen(Number(process.env.PORT) || 4599, () => console.log('fixture on ' + (process.env.PORT || 4599)));
