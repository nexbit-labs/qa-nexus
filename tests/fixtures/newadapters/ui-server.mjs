// Page with a fixed-width, clipped label: fine at 1x, overflows when text grows 1.4x. /ok wraps freely and has an sr-only skip link (hidden on purpose, not overflow).
import { createServer } from 'node:http';
export const start = () => new Promise((res) => {
  const s = createServer((req, r) => {
    r.writeHead(200, { 'content-type': 'text/html' });
    r.end(req.url === '/ok' ? '<!doctype html><title>ok</title><a href=#m style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap">Skip to content</a><p id=m>Welcome to the shop, browse freely</p>' : '<!doctype html><title>x</title><button id=b style="width:150px;overflow:hidden;white-space:nowrap;display:block">Proceed to checkout</button>');
  }).listen(0, '127.0.0.1', () => res({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
});
