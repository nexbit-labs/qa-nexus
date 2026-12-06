// QA Nexus dashboard: node:http, 127.0.0.1 only, serves only <target>/.qa-nexus/ plus its own index.html.
import { createServer } from 'node:http';
import { readFileSync, readdirSync, realpathSync, statSync, existsSync } from 'node:fs';
import { join, resolve, extname, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, analyze } from '../orchestrator/report/index.mjs';

const MIME = { '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.md': 'text/plain; charset=utf-8', '.csv': 'text/csv', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.pdf': 'application/pdf', '.webm': 'video/webm', '.zip': 'application/zip' };

export function startDashboard({ target = process.cwd(), port = 4600 } = {}) {
  const base = join(resolve(target), '.qa-nexus');
  const here = dirname(fileURLToPath(import.meta.url));
  const send = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }); res.end(body); };
  const json = (res, o, code = 200) => send(res, code, JSON.stringify(o), 'application/json');
  const runIds = () => { try { return readdirSync(join(base, 'runs')).filter((r) => statSync(join(base, 'runs', r)).isDirectory()).sort(); } catch { return []; } };
  const summary = (id) => {
    const d = load(join(base, 'runs', id)), a = analyze(d);
    return { runId: id, createdAt: d.state.createdAt, gate: a.gate, open: a.open.length, severity: a.sev, executed: a.executed, tests: a.tests.length, itemCoverage: a.itemCov, coverage: a.coverage };
  };
  const server = createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://x'); let p;
      try { p = decodeURIComponent(u.pathname); } catch { return send(res, 400, 'bad path'); }
      if (req.method !== 'GET') return send(res, 405, 'GET only');
      if (p === '/' || p === '/index.html') return send(res, 200, readFileSync(join(here, 'index.html')), MIME['.html']);
      if (p === '/api/overview') return json(res, { target: resolve(target), config: existsSync(join(base, 'config.json')) ? JSON.parse(readFileSync(join(base, 'config.json'), 'utf8')) : null, runs: runIds().map(summary) });
      let m = p.match(/^\/api\/run\/([\w.-]+)$/);
      if (m) {
        if (!runIds().includes(m[1])) return json(res, { error: 'no such run' }, 404);
        const d = load(join(base, 'runs', m[1])), a = analyze(d);
        return json(res, { state: d.state, inventory: { stack: d.inventory.stack, items: (d.inventory.items || []).length }, gate: a.gate, findings: d.findings, coverage: a.coverage, itemCoverage: a.itemCov, severity: a.sev, blocked: a.blocked, tests: a.tests.map(({ id, adapter, area, category, status, message }) => ({ id, adapter, area, category, status, message })) });
      }
      m = p.match(/^\/files\/(.+)$/);
      if (m) {
        const root = realpathSync(base);
        let f; try { f = realpathSync(join(base, m[1])); } catch { return send(res, 404, 'not found'); }
        if (!f.startsWith(root + sep) || !statSync(f).isFile()) return send(res, 403, 'forbidden');
        return send(res, 200, readFileSync(f), MIME[extname(f).toLowerCase()] || 'application/octet-stream');
      }
      send(res, 404, 'not found');
    } catch (e) { send(res, 500, String(e.message)); }
  });
  return new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => ok(server)); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const s = await startDashboard({ target: arg('--target', process.cwd()), port: Number(arg('--port', 4600)) });
  console.log(`QA Nexus dashboard: http://127.0.0.1:${s.address().port}`);
}
