import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpRepo, fakeRun, commit, writeFile } from './history-fixture.test.mjs';
import { rootCause } from '../../orchestrator/intel/rootcause.mjs';
import { dedupeTests } from '../../orchestrator/intel/dedupe-tests.mjs';
import { traceability } from '../../orchestrator/intel/traceability.mjs';

test('rootcause: stack trace + inventory source + git log; evidence escaping run dir ignored', { skip: process.platform === 'win32' && 'Windows 8.3 temp paths (RUNNER~1) are not matched by the stack-frame regex' }, () => {
  const t = tmpRepo({ 'src/cart.js': 'x', 'src/checkout/page.js': 'y', 'secret/other.js': 'z' });
  writeFile(t, { 'src/cart.js': 'x2' }); commit(t, 'fix cart rounding');
  const dir = fakeRun(t, 'r1', {
    inventory: { items: [{ id: 'ROUTE-001', type: 'route', name: '/checkout', source: 'src/checkout/page.js:3' }] },
    findings: [{ title: 'checkout 500', category: 'functional', severity: 'S1', route: '/checkout', evidence: ['evidence/err.log', '../../../package.json'], actual: `boom at total (${t}/src/cart.js:12:5)` }, { title: 'nothing known', category: 'ui', severity: 'S3' }],
  });
  mkdirSync(join(dir, 'evidence')); writeFileSync(join(dir, 'evidence/err.log'), 'Error\n    at render (webpack-internal:///./src/cart.js:40:9)\n    at node_modules/react/index.js:1:1');
  const r = rootCause({ target: t, runDir: dir });
  const c = r[0].candidates;
  assert.equal(c[0].file, 'src/cart.js');
  assert.deepEqual(c[0].signals, ['stack-trace']);
  assert.equal(c[0].commits[0].subject, 'fix cart rounding');
  assert.ok(c.some((x) => x.file === 'src/checkout/page.js' && x.signals.includes('inventory-route')));
  assert.ok(!c.some((x) => x.file.includes('node_modules')));
  assert.equal(r[1].confidence, 0);
});

test('dedupe-tests: exact and near duplicates', () => {
  const t = tmpRepo();
  const d = join(t, '.qa-nexus/regression'); mkdirSync(d, { recursive: true });
  const body = (url, extra = '') => `import { test, expect } from 'playwright/test';\n// c\ntest('loads', async ({ page }) => {\n  await page.goto('${url}');\n  await expect(page.locator('h1')).toBeVisible();${extra}\n});\n`;
  writeFileSync(join(d, 'a.spec.mjs'), body('/a'));
  writeFileSync(join(d, 'b.spec.mjs'), body('/a').replace('// c', '/* different comment */'));
  writeFileSync(join(d, 'c.spec.mjs'), body('/a', "\n  await expect(page).toHaveTitle('x');").replace(/'\/a'/, "'/c'"));
  writeFileSync(join(d, 'd.spec.mjs'), "test('other', async () => { expect(sum(1,2)).toBe(3); });\n");
  const r = dedupeTests({ target: t, threshold: 0.6 });
  assert.equal(r.scanned, 4);
  assert.equal(r.exact.length, 1);
  assert.deepEqual(r.exact[0].map((x) => x.file), ['a.spec.mjs', 'b.spec.mjs']);
  assert.ok(r.near.some((n) => n.a.file === 'a.spec.mjs' && n.b.file === 'c.spec.mjs'));
  assert.equal(r.removable, 1);
});

test('traceability: config + docs requirements link items, tests, findings', () => {
  const t = tmpRepo({ 'docs/requirements.md': '# Reqs\n## Users can login with email\n## REQ-9 Export invoices as PDF\n' });
  const dir = fakeRun(t, 'r1', {
    inventory: { items: [{ id: 'ROUTE-001', type: 'route', name: '/login', source: 'src/login.js:1', meta: {} }, { id: 'API-001', type: 'api', name: 'GET /invoices/export', source: 'src/inv.js:1', meta: { note: 'REQ-9' } }] },
    tests: [{ id: 't1', itemId: 'ROUTE-001', category: 'functional', status: 'PASSED' }],
    findings: [{ title: 'login slow', category: 'performance', severity: 'S3', route: '/login' }],
  });
  const r = traceability({ target: t, runDir: dir });
  const by = Object.fromEntries(r.requirements.map((x) => [x.id, x]));
  assert.equal(by['REQ-001'].title, 'Users can login with email');
  assert.deepEqual(by['REQ-001'].items, ['ROUTE-001']);
  assert.equal(by['REQ-001'].status, 'AT_RISK'); // open finding on the linked route
  assert.equal(by['REQ-9'].status, 'UNTESTED');
  const c = traceability({ target: t, runDir: dir, config: { requirements: ['Teleport users'] }, write: false });
  assert.equal(c.requirements[0].status, 'NO_IMPLEMENTATION_FOUND');
});
