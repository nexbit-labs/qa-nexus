// Static file server with SPA fallback (any unknown path serves index.html). No build step, no deps. Port from PORT (default 4603).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"status":"ok"}'); }
  const file = p.includes('.') ? p : '/index.html'; // DEFECT 5 (soft 404): unknown paths return 200 index.html
  try {
    const body = await readFile(join(ROOT, file.replace(/\.\./g, '')));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(Number(process.env.PORT) || 4603, () => console.log('static-spa on ' + (process.env.PORT || 4603)));
