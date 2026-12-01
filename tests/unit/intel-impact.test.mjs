import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpRepo, fakeRun, commit, writeFile, sh } from './history-fixture.test.mjs';
import { analyzeImpact } from '../../orchestrator/intel/impact.mjs';
import { buildDepMap } from '../../orchestrator/intel/depmap.mjs';
import { recordRun } from '../../orchestrator/history/index.mjs';

function repo() {
  const t = tmpRepo({
    'src/lib/price.ts': 'export const p = 1;',
    'src/lib/util.ts': "import { p } from './price';\nexport const u = p;",
    'src/app/cart/page.tsx': "import { u } from '../../lib/util';\nexport default () => u;",
    'src/app/home/page.tsx': 'export default () => 1;',
    'src/api/orders.ts': "import { p } from '@/lib/price';\napp.get('/orders', h)",
  });
  const inventory = { items: [
    { id: 'ROUTE-001', type: 'route', name: '/cart', source: 'src/app/cart/page.tsx:1' },
    { id: 'ROUTE-002', type: 'route', name: '/home', source: 'src/app/home/page.tsx:1' },
    { id: 'API-001', type: 'api', name: 'GET /orders', source: 'src/api/orders.ts:2' },
    { id: 'ROUTE-003', type: 'route', name: '/x', source: 'runtime' } ] };
  return { t, inventory };
}

test('impact: direct + 1-hop importers, risk ordering, history raises risk, diff task order', () => {
  const { t, inventory } = repo();
  sh(t, 'checkout', '-q', '-b', 'feat');
  writeFile(t, { 'src/lib/price.ts': 'export const p = 2;', 'README.md': 'x' }); commit(t, 'change price');
  // history: API-001 failed before with an S1 on /orders
  const F = { title: 'orders 500', category: 'api', severity: 'S1', route: 'GET /orders', classification: 'CONFIRMED_DEFECT' };
  recordRun(fakeRun(t, 'h1', { inventory, tests: [{ id: 'a', itemId: 'API-001', category: 'api', status: 'FAILED' }, { id: 'b', itemId: 'ROUTE-001', category: 'x', status: 'PASSED' }], findings: [F] }));
  const r = analyzeImpact({ target: t, base: 'main', head: 'feat', runDir: t + '/.qa-nexus/runs/h1' });
  assert.deepEqual(r.changedFiles.sort(), ['README.md', 'src/lib/price.ts']);
  const ids = r.affected.map((a) => a.id);
  // price.ts is imported by util.ts and orders.ts (1 hop); cart page is 2 hops away -> not affected
  assert.deepEqual(ids, ['API-001']);
  assert.equal(r.affected[0].via, 'importer');
  assert.equal(r.affected[0].viaFile, 'src/lib/price.ts');
  assert.ok(r.affected[0].risk > 40, `risk ${r.affected[0].risk}`);
  assert.deepEqual(r.unmapped, ['README.md']); // price.ts is accounted for via its importer
  assert.equal(r.order[0].task, 'api.contract');
  assert.ok(r.order.some((o) => o.task === 'security.static'));

  // direct change to a page: scores higher than the same page changed via importer
  const d = analyzeImpact({ target: t, files: ['src/app/home/page.tsx', 'src/lib/util.ts'], runDir: t + '/.qa-nexus/runs/h1' });
  assert.deepEqual(d.affected.map((a) => [a.id, a.via]).sort(), [['ROUTE-001', 'importer'], ['ROUTE-002', 'direct']]);
});

test('impact: bad ref throws; depmap groups modules and renders mermaid', () => {
  const { t } = repo();
  assert.throws(() => analyzeImpact({ target: t, base: 'nope' }), /git diff/);
  const m = buildDepMap(t);
  assert.deepEqual(m.edges.map((e) => `${e.from}->${e.to}`), ['src/api->src/lib', 'src/app->src/lib']);
  assert.match(m.mermaid, /^graph LR/);
  assert.match(m.mermaid, /src_api -->\|1\| src_lib/);
});
