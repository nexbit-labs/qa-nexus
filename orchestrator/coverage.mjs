import { join } from 'node:path';
import { readJson, writeJson } from './state.mjs';
import { readResults } from './defects.mjs';

const EXECUTED = new Set(['PASSED', 'FAILED']);

/** coverage.json: which inventory items were actually exercised (PASSED/FAILED), per type and per category. */
export function computeCoverage(runDir) {
  const inv = readJson(join(runDir, 'inventory.json'), { items: [] });
  const results = readResults(runDir);
  // Runtime discovery (web.crawl meta.inventory) widens the denominator; static items win on id clash.
  const ids = new Set(inv.items.map((i) => i.id));
  for (const it of results.flatMap((r) => r.meta?.inventory ?? [])) if (it?.id && !ids.has(it.id)) { ids.add(it.id); inv.items.push(it); }
  const tests = results.flatMap((r) => r.tests ?? []);
  const staticIds = new Set(); // ids present in inventory.json before runtime merge
  for (const it of readJson(join(runDir, 'inventory.json'), { items: [] }).items) staticIds.add(it.id);
  const executedItems = new Set(tests.filter((t) => EXECUTED.has(t.status) && t.itemId).map((t) => t.itemId));
  const by = new Map(); // itemId -> tests
  for (const t of tests) if (t.itemId) (by.get(t.itemId) ?? by.set(t.itemId, []).get(t.itemId)).push(t);

  // Per item: executed = any PASSED/FAILED test; interacted = such a test flagged `interaction` (element exercised, not just scanned).
  const byType = {}, gaps = [];
  for (const it of inv.items) {
    const ts = by.get(it.id) ?? [], ex = ts.filter((t) => EXECUTED.has(t.status)), inter = ex.filter((t) => t.interaction);
    const b = (byType[it.type] ??= { total: 0, tested: 0, discovered: 0, interacted: 0, passed: 0, failed: 0, not_tested: 0, reasons: {} });
    b.total++; b.discovered++;
    if (ex.length) b.tested++;
    if (inter.length) b.interacted++;
    if (ex.length && !ex.some((t) => t.status === 'FAILED')) b.passed++;
    if (ex.some((t) => t.status === 'FAILED')) b.failed++;
    if (!inter.length) {
      b.not_tested++;
      const reason = ts.find((t) => !EXECUTED.has(t.status) && t.message)?.message || (ts.length ? 'no interaction test executed' : 'no test targeted this item');
      b.reasons[reason] = (b.reasons[reason] ?? 0) + 1;
      gaps.push({ id: it.id, type: it.type, name: String(it.name).slice(0, 80), reason });
    }
  }
  for (const b of Object.values(byType)) b.interactionPct = b.total ? Math.round((b.interacted / b.total) * 100) : 0;
  const byCategory = {};
  for (const t of tests) {
    const b = (byCategory[t.category ?? 'uncategorized'] ??= {});
    b[t.status] = (b[t.status] ?? 0) + 1;
  }
  const tested = inv.items.filter((i) => executedItems.has(i.id)).length;
  const interacted = Object.values(byType).reduce((n, b) => n + b.interacted, 0);
  const cov = {
    // items.tested/pct: any executed test (incl. discovery-time checks). interaction: element actually exercised (focus/hover/click/fill/spell).
    items: { total: inv.items.length, tested, pct: inv.items.length ? Math.round((tested / inv.items.length) * 100) : 0 },
    discovery: { discovered: inv.items.length, static: inv.items.filter((i) => staticIds.has(i.id)).length, runtime: inv.items.filter((i) => !staticIds.has(i.id)).length },
    interaction: { interacted, discovered: inv.items.length, pct: inv.items.length ? Math.round((interacted / inv.items.length) * 100) : 0 },
    gaps,
    byType,
    byCategory,
    tests: tests.reduce((a, t) => ({ ...a, [t.status]: (a[t.status] ?? 0) + 1 }), {}),
    untested: inv.items.filter((i) => !executedItems.has(i.id)).map((i) => i.id),
    blockedAdapters: results.filter((r) => r.status === 'BLOCKED').map((r) => ({ adapter: r.adapter, blocker: r.blocker })),
  };
  writeJson(join(runDir, 'coverage.json'), cov);
  return cov;
}
