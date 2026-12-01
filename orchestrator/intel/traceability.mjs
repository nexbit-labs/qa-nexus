// Requirements -> inventory items -> tests -> findings. Requirements: config.requirements (strings or {id,title,items,keywords})
// or headings of docs/requirements*.md. Matching is keyword-based (explicit `items`/ids win); it is a lead, not proof.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readJson, writeJson } from '../state.mjs';
import { readResults, isOpen } from '../defects.mjs';

const STOP = new Set('the and for with that this from when user users should must able can into have has are will all any not its per via'.split(' '));
const words = (s) => [...new Set(String(s).toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? [])].filter((w) => !STOP.has(w));

export function loadRequirements(target, config = {}) {
  if (config.requirements?.length) return config.requirements.map((r, i) => (typeof r === 'string' ? { id: `REQ-${String(i + 1).padStart(3, '0')}`, title: r } : { id: r.id ?? `REQ-${String(i + 1).padStart(3, '0')}`, ...r }));
  const dir = join(resolve(target), 'docs');
  let files = []; try { files = readdirSync(dir).filter((f) => /^requirements.*\.md$/i.test(f)).sort(); } catch { /* none */ }
  const reqs = [];
  for (const f of files) for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^#{2,6}\s+(.+?)\s*#*$/gm)) {
    const title = m[1].trim(), id = /^([A-Z]{2,5}-\d+)\b/.exec(title)?.[1];
    reqs.push({ id: id ?? `REQ-${String(reqs.length + 1).padStart(3, '0')}`, title, source: `docs/${f}` });
  }
  return reqs;
}

export function traceability({ target, runDir, config = {}, write = true }) {
  const reqs = loadRequirements(target, config);
  const inv = readJson(join(runDir, 'inventory.json'), { items: [] });
  const tests = readResults(runDir).flatMap((r) => r.tests ?? []);
  const findings = readJson(join(runDir, 'findings.json'), []).filter(isOpen);
  const rows = reqs.map((r) => {
    const kw = words(r.title + ' ' + (r.keywords ?? []).join(' ')), need = Math.max(1, Math.ceil(kw.length / 3));
    const hay = (s) => String(s).toLowerCase();
    const items = inv.items.filter((i) => r.items?.includes(i.id) || hay(JSON.stringify(i.meta ?? {})).includes(hay(r.id)) ||
      (kw.length && kw.filter((w) => hay(`${i.name} ${i.source}`).includes(w)).length >= need));
    const ids = new Set(items.map((i) => i.id)), names = new Set(items.map((i) => i.name));
    const ts = tests.filter((t) => ids.has(t.itemId) || String(t.message ?? '').includes(r.id));
    const fs = findings.filter((f) => names.has(f.route) || String(f.title + (f.description ?? '')).includes(r.id));
    const executed = ts.filter((t) => ['PASSED', 'FAILED'].includes(t.status));
    const status = !items.length ? 'NO_IMPLEMENTATION_FOUND' : !executed.length ? 'UNTESTED' : executed.some((t) => t.status === 'FAILED') || fs.length ? 'AT_RISK' : 'COVERED';
    return { id: r.id, title: r.title, status, items: [...ids], tests: ts.map((t) => t.id), findings: fs.map((f) => f.id) };
  });
  const out = { requirements: rows, summary: rows.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {}) };
  if (write) writeJson(join(runDir, 'traceability.json'), out);
  return out;
}
