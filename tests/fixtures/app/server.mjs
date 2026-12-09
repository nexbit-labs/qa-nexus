// Fixture app with intentional defects. See KNOWN_DEFECTS.md. Port from PORT env, default 4599.
import { createServer } from 'node:http';

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:sans-serif;margin:16px}.wide{width:1200px;background:#ddd;height:40px}.b1{margin-right:4px}.b2{margin-right:23px}.b3{margin-right:9px}</style></head><body>${body}</body></html>`;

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
<nav><a href="/about">About</a> <a href="/signup">Sign up</a> <a href="/missing">Old pricing</a></nav>
<p>Recieve our newsletter and manage your acount settings.</p>
<div class="wide">Wide banner</div>
<div><button class="b1">Save</button><button class="b2">Cancel</button><button class="b3">Reset</button></div>
<img src="/logo.svg">
<input type="text" name="q" placeholder="">
<script>console.error('fixture: intentional console error');</script>`),
  '/about': page('About', `<h1>About us</h1><p>We sell widgets.</p><a href="/">Home</a>`),
  '/signup': page('Sign up', `<h1>Create account</h1><form method="post" action="/api/signup"><label for="e">Email</label><input id="e" name="email" type="text"><button>Join</button></form><a href="/">Home</a>`),
  // Location/maps (KNOWN_DEFECTS 20-24): /geo/stores is broken, /geo/stores-ok is the same page done right.
  '/geo/stores': page('Stores', geo(false)),
  '/geo/stores-ok': page('Stores', geo(true)),
};
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };

export const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (pages[p]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pages[p]); }
  if (p === '/logo.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#06c"/></svg>'); }
  if (p === '/geo/map-sdk.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.FakeMap = (el) => { const i = new Image(); i.alt = 'map'; i.src = '/geo/tiles/1/2/3.png'; el.append(i); };"); }
  if (p.startsWith('/geo/tiles/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cde"/></svg>'); }
  if (p === '/api/users') return json(res, 200, [{ id: 1, username: 'ann' }]); // contract wants "name"
  if (p === '/api/admin') return json(res, 200, { secret: 'admin-panel', users: 3 }); // no auth
  if (p === '/api/slow') return setTimeout(() => json(res, 200, { ok: true }), 1500);
  if (p === '/api/health') return json(res, 200, { status: 'ok' });
  if (p === '/api/signup' && req.method === 'POST') { req.resume(); return json(res, 200, { ok: true }); } // accepts any email
  res.writeHead(404, { 'content-type': 'text/html' }); res.end(page('Not found', '<h1>Not found</h1>'));
});

if (process.argv[1]?.endsWith('server.mjs'))
  server.listen(Number(process.env.PORT) || 4599, () => console.log('fixture on ' + (process.env.PORT || 4599)));
