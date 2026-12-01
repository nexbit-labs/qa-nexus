// Tiny fixture for web-gaps tests. Login: any non-empty password; username becomes the role ("admin" or "alice").
import { createServer } from 'node:http';

const page = (body, head = '') => `<!doctype html><meta charset=utf-8><title>fx</title>${head}<main>${body}</main>`;
export let tick = 0; // bump to change the unmasked area on demand
export function start() {
  const state = { shade: '#fff', clock: 1 };
  const srv = createServer((req, res) => {
    const role = /(?:^|; )role=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    const send = (code, html, h = {}) => { res.writeHead(code, { 'content-type': 'text/html', ...h }); res.end(html); };
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/__shade') { state.shade = u.searchParams.get('c'); return send(200, 'ok'); }
    if (req.method === 'POST' && u.pathname === '/login') {
      let b = ''; req.on('data', (c) => (b += c)).on('end', () => {
        const f = new URLSearchParams(b); const user = f.get('user');
        if (!user || !f.get('pass')) return send(401, page('<h1>Login</h1><p>bad credentials</p>'));
        send(302, '', { location: '/dash', 'set-cookie': `role=${user}; Path=/; HttpOnly` });
      }); return;
    }
    switch (u.pathname) {
      case '/': return send(200, page(`<h1>Home</h1><a href="/about">About</a><p>Time <span id="clock">${state.clock++}</span></p><div style="background:${state.shade};height:100px">box</div>`));
      case '/about': return send(200, page('<h1>About</h1><button id="b">Click</button>'));
      case '/login': return send(200, page('<h1>Login</h1><form method=post action=/login><input id=user name=user><input id=pass name=pass type=password><button id=go>Go</button></form>'));
      case '/dash': return role ? send(200, page(`<h1>Dash</h1><p>hi ${role}</p>`)) : send(302, '', { location: '/login' });
      case '/admin': return role === 'admin' ? send(200, page('<h1>Admin</h1>')) : send(403, page('<h1>Forbidden</h1>'));
      case '/open-admin': return send(200, page('<h1>Everyone sees this</h1>')); // for a deliberate deny-mismatch
      case '/bad': return send(200, page('<h1>Bad</h1><div style="width:3000px">wide</div><script>console.error("boom")</script>'));
      default: return send(404, page('<h1>Not found</h1>'));
    }
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() })));
}
