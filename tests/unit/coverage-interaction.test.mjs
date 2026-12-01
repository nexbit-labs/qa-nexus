import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeCoverage } from '../../orchestrator/coverage.mjs';
import { stableId } from '../../adapters/web/dom.mjs';

test('stableId is deterministic and sensitive to route/role/name/selector', () => {
  const a = stableId('button', '/', 'button', 'Save', 'body>button:nth-of-type(1)');
  assert.equal(a, stableId('button', '/', 'button', 'Save', 'body>button:nth-of-type(1)'));
  assert.match(a, /^BUTTON-R[0-9a-f]{8}$/);
  for (const v of [['/x', 'button', 'Save', 's'], ['/', 'link', 'Save', 's'], ['/', 'button', 'Go', 's'], ['/', 'button', 'Save', 't']])
    assert.notEqual(a, stableId('button', ...v).replace(/^BUTTON/, 'BUTTON'), v.join());
});

test('coverage: per-type interacted/passed/failed/not_tested with reasons; interaction != discovery', () => {
  const d = mkdtempSync(join(tmpdir(), 'cov-')); mkdirSync(join(d, 'results'));
  writeFileSync(join(d, 'inventory.json'), JSON.stringify({ items: [{ id: 'PAGE-1', type: 'page', name: '/' }] }));
  const items = ['A', 'B', 'C', 'D'].map((x) => ({ id: 'BUTTON-R' + x, type: 'button', name: x }));
  const t = (id, itemId, status, o = {}) => ({ id, itemId, status, category: 'functional', message: '', ...o });
  writeFileSync(join(d, 'results', 'web.interact.json'), JSON.stringify({ adapter: 'web.interact', status: 'FAILED', meta: { inventory: items }, tests: [
    t('1', 'BUTTON-RA', 'PASSED', { interaction: true }), t('2', 'BUTTON-RB', 'FAILED', { interaction: true }),
    t('3', 'BUTTON-RC', 'NOT_TESTED', { message: 'non-local host' }), t('4', 'BUTTON-RD', 'PASSED'), t('5', 'PAGE-1', 'PASSED') ] }));
  const c = computeCoverage(d), b = c.byType.button;
  assert.deepEqual([b.discovered, b.interacted, b.passed, b.failed, b.not_tested], [4, 2, 2, 1, 2]);
  assert.equal(b.interactionPct, 50);
  assert.deepEqual(b.reasons, { 'non-local host': 1, 'no interaction test executed': 1 });
  assert.equal(c.interaction.interacted, 2); assert.equal(c.items.tested, 4); // D and PAGE-1 discovered/tested but not interacted
  assert.deepEqual(c.discovery, { discovered: 5, static: 1, runtime: 4 });
  assert.equal(c.gaps.find((g) => g.id === 'BUTTON-RC').reason, 'non-local host');
});
