// Example app for QA Nexus validation: Express, server-rendered pages + vanilla JS, REST API, role check.
// Defects are intentional, see README.md. Port from PORT (default 4601).
import express from 'express';

const app = express();
app.use(express.json());

const products = [{ id: 1, title: 'Widget', price: 9.99 }, { id: 2, title: 'Gadget', price: 19.5 }]; // DEFECT 1: "title", contract wants "name"
const users = { alice: { role: 'admin' }, bob: { role: 'customer' } };

const page = (title, body, script = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:sans-serif;margin:16px}.banner{width:1100px;height:30px;background:#eee}</style></head><body>
<nav><a href="/">Home</a> <a href="/products">Products</a> <a href="/login">Login</a> <a href="/admin">Admin</a></nav>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;

const roleOf = (req) => users[(req.headers.cookie ?? '').match(/user=(\w+)/)?.[1]]?.role ?? 'anonymous';
const requireRole = (role) => (req, res, next) => (roleOf(req) === role ? next() : res.status(403).send(page('Forbidden', '<h1>Forbidden</h1>')));

app.get('/', (req, res) => res.send(page('Shop', `<h1>Welcome to the shop</h1><p>Recieve free shiping on orders over 50.</p>
<div class="banner">Promo banner</div><a href="/old-deals">Deals</a>`))); // DEFECT 2: broken link /old-deals; DEFECT 3: typos; DEFECT 4: 1100px overflow on mobile

app.get('/products', (req, res) => res.send(page('Products', `<h1>Products</h1><ul id="list"></ul>
<input id="q" placeholder="search"><img src="/logo.svg">`, `
fetch('/api/products').then(r => r.json()).then(ps => { list.innerHTML = ps.map(p => '<li>' + p.title + ' $' + p.price + '</li>').join(''); });
console.error('products: tracking pixel failed');`))); // DEFECT 5: input without label, img without alt; DEFECT 6: console error

app.get('/login', (req, res) => res.send(page('Login', `<h1>Login</h1><form id="login" method="post" action="/api/login"><label for="u">User</label><input id="u" name="user"><button type="submit">Sign in</button></form>`)));

app.get('/admin', requireRole('admin'), (req, res) => res.send(page('Admin', '<h1>Admin</h1><p>Users: 2</p>')));

app.get('/logo.svg', (req, res) => res.type('image/svg+xml').send('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#06c"/></svg>'));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api/products', (req, res) => res.json(products));
app.post('/api/products', (req, res) => { products.push({ id: products.length + 1, ...req.body }); res.status(201).json(products.at(-1)); }); // DEFECT 7: accepts negative price
app.post('/api/login', (req, res) => { if (!users[req.body?.user]) return res.status(401).json({ error: 'bad credentials' }); res.cookie('user', req.body.user).json({ ok: true }); });
app.get('/api/admin/users', (req, res) => res.json(Object.keys(users))); // DEFECT 8: missing role check (page is protected, API is not)
app.get('/api/reports', (req, res) => setTimeout(() => res.json({ rows: 0 }), 1200)); // DEFECT 9: slow

export default app;
if (process.argv[1]?.endsWith('server.js')) app.listen(Number(process.env.PORT) || 4601, () => console.log('node-express-spa on ' + (process.env.PORT || 4601)));
