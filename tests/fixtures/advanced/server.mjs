// Tiny app for advanced-* tests. /: button renamed id (#b gone, text "Click" remains) -> healable. /hidden: #s exists but hidden -> real defect.
// /flaky: first hit 500, then 200. /ok: fine.
import { createServer } from 'node:http';
const page = (body) => `<!doctype html><html><body>${body}</body></html>`;
export function start() {
  let flakyHits = 0;
  const srv = createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u === '/flaky' && flakyHits++ === 0) { res.writeHead(500); return res.end('boom'); }
    const body = { '/': '<button id="go">Click</button>', '/hidden': '<button id="s" style="display:none">Secret</button>', '/flaky': '<p>ok</p>', '/ok': '<p>fine</p>' }[u];
    if (body == null) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(body));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close(), hits: () => flakyHits })));
}
