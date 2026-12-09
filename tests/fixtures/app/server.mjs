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
};
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };

export const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (pages[p]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pages[p]); }
  if (p === '/logo.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#06c"/></svg>'); }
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
