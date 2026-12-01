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
  const executedItems = new Set(tests.filter((t) => EXECUTED.has(t.status) && t.itemId).map((t) => t.itemId));

  const byType = {};
  for (const it of inv.items) {
    const b = (byType[it.type] ??= { total: 0, tested: 0 });
    b.total++;
    if (executedItems.has(it.id)) b.tested++;
  }
  const byCategory = {};
  for (const t of tests) {
    const b = (byCategory[t.category ?? 'uncategorized'] ??= {});
    b[t.status] = (b[t.status] ?? 0) + 1;
  }
  const tested = inv.items.filter((i) => executedItems.has(i.id)).length;
  const cov = {
    items: { total: inv.items.length, tested, pct: inv.items.length ? Math.round((tested / inv.items.length) * 100) : 0 },
    byType,
    byCategory,
    tests: tests.reduce((a, t) => ({ ...a, [t.status]: (a[t.status] ?? 0) + 1 }), {}),
    untested: inv.items.filter((i) => !executedItems.has(i.id)).map((i) => i.id),
    blockedAdapters: results.filter((r) => r.status === 'BLOCKED').map((r) => ({ adapter: r.adapter, blocker: r.blocker })),
  };
  writeJson(join(runDir, 'coverage.json'), cov);
  return cov;
}
