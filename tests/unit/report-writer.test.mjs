import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeReports } from '../../orchestrator/report/index.mjs';

export function synth() {
  const dir = mkdtempSync(join(tmpdir(), 'qan-'));
  const w = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  w('state.json', { runId: 'r1', target: '/app', mode: 'AUDIT_ONLY', createdAt: '2026-01-01T00:00:00Z', tasks: [{ id: 'mobile.x', status: 'BLOCKED', blocker: 'no emulator' }] });
  w('inventory.json', { items: [{ id: 'ROUTE-001', name: '/login' }, { id: 'ROUTE-002', name: '/home' }], unreachable: [] });
  // 1x1 png
  writeFileSync(join(dir, 'shot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  w('results/web.json', { adapter: 'web.a11y', status: 'FAILED', tests: [
    { id: 't1', itemId: 'ROUTE-001', category: 'accessibility', status: 'PASSED' },
    { id: 't2', itemId: 'ROUTE-002', category: 'accessibility', status: 'FAILED', message: 'bad <tag> & "q"' },
    { id: 't3', itemId: 'ROUTE-002', category: 'accessibility', status: 'BLOCKED' },
    { id: 't4', itemId: 'ROUTE-002', category: 'accessibility', status: 'NOT_TESTED' }] });
  w('findings.json', [{ id: 'DEF-0001', title: '=cmd() contact bob@example.com', category: 'accessibility', severity: 'S1', classification: 'CONFIRMED_DEFECT', route: '/home', evidence: ['shot.png', '../../etc/passwd', 'evidence/web/capture/home.trace.zip', '../../evil.trace.zip'], description: 'token=abc123supersecret' }]);
  return dir;
}

test('writes all reports, coverage math, junit, redaction', async () => {
  const dir = synth();
  const paths = await writeReports(dir);
  const R = join(dir, 'reports');
  for (const f of ['full-report.md', 'executive-summary.md', 'functional.md', 'ui-ux.md', 'accessibility.md', 'content.md', 'api.md', 'security.md', 'performance.md', 'mobile.md',
    'defect-register.csv', 'defect-register.md', 'traceability.md', 'coverage-matrix.md', 'production-readiness.md', 'report.json', 'junit.xml', 'report.html']) {
    assert.ok(existsSync(join(R, f)), f);
  }
  assert.equal(readdirSync(join(R, 'allure-results')).length, 4);
  assert.ok(paths.length > 20);
  const rep = JSON.parse(readFileSync(join(R, 'report.json'), 'utf8'));
  const a11y = rep.coverage.find((c) => c.area === 'accessibility');
  assert.deepEqual([a11y.discovered, a11y.executed, a11y.coverage, a11y.BLOCKED, a11y.NOT_TESTED], [4, 2, 50, 1, 1]);
  assert.equal(rep.gate.status, 'NOT READY');
  assert.match(readFileSync(join(R, 'mobile.md'), 'utf8'), /NOT RUN/);
  const ju = readFileSync(join(R, 'junit.xml'), 'utf8');
  assert.match(ju, /^<\?xml/); assert.match(ju, /tests="4" failures="1"/); assert.match(ju, /&lt;tag&gt; &amp; &quot;q&quot;/);
  const all = ['defect-register.csv', 'full-report.md', 'report.html', 'report.json'].map((f) => readFileSync(join(R, f), 'utf8')).join('\n');
  assert.ok(!all.includes('bob@example.com')); assert.ok(!all.includes('abc123supersecret'));
  assert.match(readFileSync(join(R, 'report.html'), 'utf8'), /data:image\/png;base64,/);
  assert.ok(!readFileSync(join(R, 'report.html'), 'utf8').includes('etc/passwd'));
  assert.match(readFileSync(join(R, 'report.html'), 'utf8'), /<a href="\.\.\/evidence\/web\/capture\/home\.trace\.zip"/); // failure trace linked
  assert.ok(!readFileSync(join(R, 'report.html'), 'utf8').includes('evil.trace'));
  assert.match(readFileSync(join(R, 'defect-register.csv'), 'utf8'), /'=cmd/);
});

test('empty run is INSUFFICIENT EVIDENCE, never pass', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qan-'));
  await writeReports(dir);
  assert.equal(JSON.parse(readFileSync(join(dir, 'reports/report.json'), 'utf8')).gate.status, 'INSUFFICIENT EVIDENCE');
});
