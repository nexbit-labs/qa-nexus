// Fixture app with intentional defects. See KNOWN_DEFECTS.md. Port from PORT env, default 4599.
import { createServer } from 'node:http';

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:sans-serif;margin:16px}.wide{width:1200px;background:#ddd;height:40px}.b1{margin-right:4px}.b2{margin-right:23px}.b3{margin-right:9px}</style></head><body>${body}</body></html>`;

const pages = {
  '/': page('Fixture Home', `<h1>Welcome to Fixture Shop</h1>
<nav><a href="/about">About</a> <a href="/signup">Sign up</a> <a href="/missing">Old pricing</a> <a href="/address">Delivery address</a> <a href="/contact">Contact details</a></nav>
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
  if (p === '/api/health') return json(res, 200, { status: 'ok' });
  if (p === '/api/signup' && req.method === 'POST') { req.resume(); return json(res, 200, { ok: true }); } // accepts any email
  res.writeHead(404, { 'content-type': 'text/html' }); res.end(page('Not found', '<h1>Not found</h1>'));
});

if (process.argv[1]?.endsWith('server.mjs'))
  server.listen(Number(process.env.PORT) || 4599, () => console.log('fixture on ' + (process.env.PORT || 4599)));
