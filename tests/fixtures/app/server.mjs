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
// Visual-regression fixture (not linked from /): fixed 800x400 canvas so page height never changes. ?regress=1 plants defects 50-52.
const visualPage = (r) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Visual</title><style>body{margin:0;font:16px sans-serif}
#c{position:relative;width:800px;height:400px;background:#fff}#c>*{position:absolute;margin:0;border:0}
#buy{top:80px;left:${r ? 400 : 20}px;width:100px;height:36px;background:#06c;color:#fff}
#ship{top:160px;left:20px;width:300px;height:40px;line-height:40px;background:${r ? '#c22' : '#2a2'};color:#fff}
#help{top:240px;left:20px;width:120px;height:30px;line-height:30px;background:#eee}</style></head>
<body><div id="c"><h1 style="top:10px;left:20px">Visual fixture</h1><button id="buy">Buy now</button><div id="ship">Free shipping</div>${r ? '' : '<div id="help">Help</div>'}</div></body></html>`;
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };

export const server = createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  if (p === '/visual') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(visualPage(u.searchParams.get('regress') === '1')); }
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
