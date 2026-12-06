import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { start } from '../fixtures/advanced/server.mjs';
import { run as gen } from '../../adapters/web/gen-regression.mjs';
import { run as runReg } from '../../adapters/web/run-regression.mjs';
import { classifyFailure, candidates, substitute } from '../../adapters/web/heal.mjs';

let fx, tgt, runDir;
const specOf = (n) => join(tgt, '.qa-nexus', 'regression', `${n}.spec.mjs`);
before(async () => {
  fx = await start();
  tgt = mkdtempSync(join(process.cwd(), 'tests', 'fixtures', 'advanced', 'tgt-')); // under repo so `playwright/test` resolves
  runDir = join(tgt, '.qa-nexus', 'runs', 'r1'); mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'inventory.json'), JSON.stringify({ items: [
    ...['/', '/ok', '/hidden', '/flaky'].map((n, i) => ({ id: `ROUTE-00${i}`, type: 'route', name: n, source: 'x', meta: {} })),
    { id: 'BUTTON-001', type: 'button', name: 'Click', source: 'x', meta: { route: '/', selector: '#b' } },
    { id: 'BUTTON-002', type: 'button', name: 'Secret', source: 'x', meta: { route: '/hidden', selector: '#s' } },
  ] }));
  await gen({ runDir, baseUrl: fx.url, target: tgt, config: {} });
});
after(() => { fx?.close(); rmSync(tgt, { recursive: true, force: true }); });

test('heal unit: assertion failures are not locator failures; substitution touches only the locator', () => {
  const spec = 'a\n  await expect(page.locator("#b").first()).toBeVisible();\n  expect(errors).toEqual([]);\n';
  const nf = { message: 'expect(locator).toBeVisible() failed\nLocator: x\nExpected: visible\nReceived: <element(s) not found>', location: { line: 2 } };
  assert.equal(classifyFailure(nf, spec).kind, 'locator');
  assert.equal(classifyFailure({ message: 'Expected: visible\nReceived: hidden', location: { line: 2 } }, spec).kind, 'assertion');
  assert.equal(classifyFailure({ message: 'Expected: []\nReceived: ["boom"]', location: { line: 3 } }, spec).kind, 'assertion');
  const c = candidates('page.locator("#b").first()', { type: 'button', name: 'Click' }, 4);
  assert.match(c[0], /getByRole\("button"/); assert.equal(c.length, 4);
  assert.equal(candidates('x', { name: 'Click' }, 2).length, 2); // N bound
  const healed = substitute(spec, 2, 'page.locator("#b").first()', c[0]);
  assert.match(healed, /getByRole.*\)\.toBeVisible\(\);/);
  assert.throws(() => substitute(spec, 3, 'x', 'y'), /refusing/);
});

test('run-regression: heals a moved locator without rewriting the spec; real defects and flakes are reported', async () => {
  const before = readFileSync(specOf('index'), 'utf8');
  const r = await runReg({ runDir, baseUrl: fx.url, target: tgt, config: {} });
  assert.notEqual(r.status, 'BLOCKED', r.blocker);
  const by = Object.fromEntries(r.tests.map((t) => [t.id.split('.').pop(), t]));
  assert.equal(by.ok.status, 'PASSED'); assert.ok(!by.ok.flaky);
  assert.equal(by.index.status, 'PASSED'); assert.ok(by.index.healed, 'moved selector healed');
  assert.equal(readFileSync(specOf('index'), 'utf8'), before, 'spec untouched without --accept-heals');
  const heal = r.findings.find((f) => f.title.startsWith('Selector healed'));
  assert.ok(heal && heal.classification === 'TECH_DEBT' && heal.expected.includes('#b') && heal.actual.includes('getByRole'));
  // real defect: element present but hidden -> assertion failure, NOT healed
  assert.equal(by.hidden.status, 'FAILED'); assert.ok(!by.hidden.healed);
  const failed = r.findings.find((f) => f.title.startsWith('Regression test failed') && f.title.includes('/hidden') && /not healed/.test(f.description));
  assert.ok(failed);
  // failure evidence: the runner's trace (retain-on-failure by default) is copied into the run; passing specs keep none
  const tr = failed.evidence.filter((e) => e.endsWith('.trace.zip'));
  assert.ok(tr.length && tr.every((e) => existsSync(join(runDir, e))), JSON.stringify(failed.evidence));
  assert.ok(!by.ok.evidence && !failed.evidence.some((e) => e.endsWith('.webm')));
  assert.ok(!existsSync(join(tgt, '.qa-nexus', 'regression', '.results')), 'runner copies of traces removed from the target');
  // flaky: 500 then 200 -> pass on retry
  assert.equal(by.flaky.status, 'PASSED'); assert.equal(by.flaky.flaky, true);
  assert.ok(r.findings.some((f) => f.title.startsWith('Flaky regression test')));
});

test('--accept-heals rewrites only the locator in the spec', async () => {
  await gen({ runDir, baseUrl: fx.url, target: tgt, config: {} }); // fresh specs
  const orig = readFileSync(specOf('index'), 'utf8');
  await runReg({ runDir, baseUrl: fx.url, target: tgt, config: { regression: { acceptHeals: true } } });
  const now = readFileSync(specOf('index'), 'utf8');
  const [a, b] = [orig.split('\n'), now.split('\n')]; assert.equal(a.length, b.length);
  const diff = a.map((l, i) => i).filter((i) => a[i] !== b[i]);
  assert.equal(diff.length, 1); assert.match(b[diff[0]], /await expect\(page\.getByRole.*\)\.toBeVisible\(\);/);
});
