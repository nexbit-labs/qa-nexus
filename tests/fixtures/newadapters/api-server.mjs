// Tiny OpenAPI server with a planted schema violation: GET /items/{id} omits required "name".
import { createServer } from 'node:http';

export const spec = (url) => ({
  openapi: '3.0.3', info: { title: 'fx', version: '1' }, servers: [{ url }],
  paths: {
    '/ok': { get: { responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean' } } } } } } } } },
    '/items/{id}': { get: {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1, maximum: 100 } }],
      responses: { 200: { description: 'item', content: { 'application/json': { schema: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'integer' }, name: { type: 'string' } } } } } } } } },
  },
});

export const start = (port = 0) => new Promise((res) => {
  const s = createServer((req, rsp) => {
    const send = (c, o) => { rsp.writeHead(c, { 'content-type': 'application/json' }); rsp.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x');
    if (req.method !== 'GET') return send(405, {});
    if (u.pathname === '/openapi.json') return send(200, spec(`http://127.0.0.1:${s.address().port}`));
    if (u.pathname === '/ok') return send(200, { ok: true });
    const m = u.pathname.match(/^\/items\/(\d+)$/);
    if (m) return send(200, { id: Number(m[1]) }); // BUG: name missing
    send(404, {});
  }).listen(port, '127.0.0.1', () => res({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
});
