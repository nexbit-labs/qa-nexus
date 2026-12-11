// Requirements -> inventory items -> test cases -> results -> findings (the RTM).
// Requirements: config.requirements (strings or {id,title,items,keywords}), else the store written by `qa-nexus requirements add`
// (.qa-nexus/requirements/requirements.json), else headings of docs/requirements*.md.
// Items: static inventory plus the pages web.crawl reached, grouped by page so a requirement links to a screen and its elements.
// Matching is keyword-based (explicit `items`/ids win); it is a lead, not proof.
// rtm: covered | partial | not implemented | unspecified. A test whose itemId is a test-case id (manual results, item 3) counts for that case.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readJson, writeJson } from '../state.mjs';
import { readResults, isOpen } from '../defects.mjs';
import { loadStore, loadCases, vagueTerms } from '../requirements/index.mjs';

const STOP = new Set(('the and for with that this from when user users should must shall able can into have has are will all any not its per via page screen ' +
  'want need using also only which there their they them then visitor visitors would could after before').split(' '));
const words = (s) => [...new Set(String(s).toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? [])].filter((w) => !STOP.has(w));

export function loadRequirements(target, config = {}) {
  if (config.requirements?.length) return config.requirements.map((r, i) => (typeof r === 'string' ? { id: `REQ-${String(i + 1).padStart(3, '0')}`, title: r } : { id: r.id ?? `REQ-${String(i + 1).padStart(3, '0')}`, ...r }));
  const stored = loadStore(target);
  if (stored.length) return stored.map((r) => ({ id: r.id, title: r.text, source: `${r.source}${r.loc ? ` (${r.loc})` : ''}`, priority: r.priority, vague: r.vague }));
  const dir = join(resolve(target), 'docs');
  let files = []; try { files = readdirSync(dir).filter((f) => /^requirements.*\.md$/i.test(f)).sort(); } catch { /* none */ }
  const reqs = [];
  for (const f of files) for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^#{2,6}\s+(.+?)\s*#*$/gm)) {
    const title = m[1].trim(), id = /^([A-Z]{2,5}-\d+)\b/.exec(title)?.[1];
    reqs.push({ id: id ?? `REQ-${String(reqs.length + 1).padStart(3, '0')}`, title, source: `docs/${f}` });
  }
  return reqs;
}

const hay = (i) => `${i.name} ${i.source} ${i.meta?.text ?? ''} ${i.meta?.label ?? ''} ${i.meta?.title ?? ''}`.toLowerCase();

export function traceability({ target, runDir, config = {}, write = true }) {
  const reqs = loadRequirements(target, config);
  const inv = readJson(join(runDir, 'inventory.json'), { items: [] });
  const crawled = (readJson(join(runDir, 'results', 'web.crawl.json'), {})?.meta?.inventory ?? []).filter((i) => i.type !== 'page' || i.meta?.status < 400);
  const pages = crawled.filter((i) => i.type === 'page').map((p) => ({ p, els: crawled.filter((e) => e.source === p.name) }));
  const tests = readResults(runDir).flatMap((r) => r.tests ?? []);
  const findings = readJson(join(runDir, 'findings.json'), []).filter(isOpen);
  const cases = loadCases(target);
  const rows = reqs.map((r) => {
    const kw = words(r.title + ' ' + (r.keywords ?? []).join(' ')), need = Math.max(1, Math.ceil(kw.length / 3));
    const items = new Map();
    for (const i of inv.items) if (r.items?.includes(i.id) || hay(i).includes(r.id.toLowerCase()) || (kw.length && kw.filter((w) => hay(i).includes(w)).length >= need)) items.set(i.id, i);
    for (const { p, els } of pages) { // a screen: its path or title names the feature, or enough keywords appear on it
      const segs = p.name.toLowerCase().split(/[/_-]+/).filter(Boolean), title = String(p.meta?.title ?? '').toLowerCase().split(/\W+/);
      const strong = kw.some((w) => segs.some((s) => s === w || (w.length >= 4 && s.startsWith(w))) || title.includes(w));
      const hits = kw.filter((w) => [p, ...els].some((e) => hay(e).includes(w))).length;
      if (r.items?.includes(p.id) || strong || (kw.length && hits >= need)) { items.set(p.id, p); for (const e of els) if (kw.some((w) => hay(e).includes(w))) items.set(e.id, e); }
    }
    const ids = new Set(items.keys()), names = new Set([...items.values()].map((i) => i.name));
    const rc = cases.filter((c) => c.reqId === r.id), caseIds = new Set(rc.map((c) => c.id));
    const ts = tests.filter((t) => ids.has(t.itemId) || caseIds.has(t.itemId) || String(t.message ?? '').includes(r.id));
    const fs = findings.filter((f) => names.has(f.route) || String(f.title + (f.description ?? '')).includes(r.id));
    const executed = ts.filter((t) => ['PASSED', 'FAILED'].includes(t.status));
    const status = !items.size && !executed.length ? 'NO_IMPLEMENTATION_FOUND' : !executed.length ? 'UNTESTED' : executed.some((t) => t.status === 'FAILED') || fs.length ? 'AT_RISK' : 'COVERED';
    const vague = r.vague ?? vagueTerms(r.title);
    const rtm = vague.length ? 'unspecified' : status === 'NO_IMPLEMENTATION_FOUND' ? 'not implemented' : status === 'COVERED' ? 'covered' : 'partial';
    const caseResults = rc.map((c) => ({ id: c.id, result: tests.filter((t) => t.itemId === c.id).at(-1)?.status ?? (c.status === 'BLOCKED' ? 'BLOCKED' : 'NOT_RUN') }));
    return { id: r.id, title: r.title, source: r.source ?? null, priority: r.priority ?? null, status, rtm, ...(vague.length ? { vague } : {}), items: [...ids], cases: caseResults, tests: ts.map((t) => t.id), findings: fs.map((f) => f.id) };
  });
  const tally = (k) => rows.reduce((a, r) => ({ ...a, [r[k]]: (a[r[k]] ?? 0) + 1 }), {});
  const out = { requirements: rows, summary: tally('status'), rtm: tally('rtm') };
  if (write) writeJson(join(runDir, 'traceability.json'), out);
  return out;
}
