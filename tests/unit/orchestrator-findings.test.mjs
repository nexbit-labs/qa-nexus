import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeJson, readJson } from '../../orchestrator/state.mjs';
import { consolidate } from '../../orchestrator/defects.mjs';
import { computeCoverage } from '../../orchestrator/coverage.mjs';
import { evaluateGate } from '../../orchestrator/gate.mjs';

const F = (o) => ({ category: 'accessibility', route: '/login', title: 'Button has no name (3 elements)', severity: 'S2', confidence: 0.9, evidence: [], ...o });

function run() {
  const dir = mkdtempSync(join(tmpdir(), 'qan-f-'));
  writeJson(join(dir, 'inventory.json'), { confidence: 0.8, items: [
    { id: 'ROUTE-001', type: 'route', name: '/login' }, { id: 'API-001', type: 'api', name: 'GET /x' }, { id: 'ROUTE-002', type: 'route', name: '/never' } ] });
  writeJson(join(dir, 'results/web.a11y.json'), { adapter: 'web.a11y', status: 'FAILED', tests: [
    { id: 'a', itemId: 'ROUTE-001', category: 'accessibility', status: 'FAILED' }, { id: 'b', itemId: 'API-001', category: 'api', status: 'PASSED' },
    { id: 'c', itemId: 'ROUTE-002', category: 'accessibility', status: 'BLOCKED' } ],
    findings: [F({ evidence: ['e/1.png'] }), F({ title: 'Button has no name (5 elements)', severity: 'S1', evidence: ['e/2.png'], description: 'token=abcdef123 seen' })] });
  writeJson(join(dir, 'results/web.crawl.json'), { adapter: 'web.crawl', status: 'PASSED', tests: [],
    findings: [F({ severity: 'S3', evidence: ['e/3.png'] }), F({ category: 'security', title: 'SQLi', severity: 'S0' })] });
  writeJson(join(dir, 'results/security.trivy.json'), { adapter: 'security.trivy', status: 'BLOCKED', blocker: 'tool trivy not installed', tests: [], findings: [] });
  return dir;
}

test('consolidate dedupes by fingerprint, merges evidence, stable ids, redacts, keeps triage', () => {
  const dir = run();
  const out = consolidate(dir);
  assert.equal(out.length, 2); // counts normalize to the same fingerprint
  const a11y = out.find((f) => f.category === 'accessibility');
  assert.equal(a11y.severity, 'S1');
  assert.deepEqual(a11y.evidence.sort(), ['e/1.png', 'e/2.png', 'e/3.png']);
  assert.equal(a11y.reportedBy, 'web.a11y,web.crawl');
  assert.ok(!a11y.description.includes('abcdef123'));
  assert.equal(out[0].id, 'DEF-0001'); // S0 sorts first
  // triage decision survives re-consolidation, ids stable
  const saved = readJson(join(dir, 'findings.json'));
  saved[0].classification = 'FALSE_POSITIVE';
  writeJson(join(dir, 'findings.json'), saved);
  const again = consolidate(dir);
  assert.deepEqual(again.map((f) => f.id), out.map((f) => f.id));
  assert.equal(again[0].classification, 'FALSE_POSITIVE');
});

test('coverage counts only executed tests', () => {
  const cov = computeCoverage(run());
  assert.deepEqual(cov.items, { total: 3, tested: 2, pct: 67 });
  assert.deepEqual(cov.untested, ['ROUTE-002']);
  assert.deepEqual(cov.blockedAdapters, [{ adapter: 'security.trivy', blocker: 'tool trivy not installed' }]);
  assert.equal(cov.byCategory.accessibility.FAILED, 1);
});

test('gate fails on S0 and missing build evidence; passes when clean', () => {
  const dir = run();
  consolidate(dir);
  const gate = evaluateGate(dir, { gate: { maxOpenS0: 0, maxOpenS1Security: 0, maxCriticalVulns: 0, requireBuild: true, requireApiContracts: true, minDiscoveryConfidence: 0.6, requireCriticalJourneys: true }, criticalJourneys: [] });
  const by = Object.fromEntries(gate.checks.map((c) => [c.name, c]));
  assert.equal(gate.pass, false);
  assert.equal(by['open S0 findings'].actual, 1);
  assert.equal(by['build passes'].note, 'not verified');
  assert.equal(by['API contracts'].pass, true);
  assert.equal(by['critical journeys passed'].pass, true);
  // mark the S0 false positive + add a build pass -> green
  const f = readJson(join(dir, 'findings.json')); f[0].classification = 'FALSE_POSITIVE'; writeJson(join(dir, 'findings.json'), f);
  writeJson(join(dir, 'results/build.json'), { adapter: 'build', status: 'PASSED', tests: [{ id: 'build', category: 'build', status: 'PASSED' }], findings: [] });
  assert.equal(evaluateGate(dir, { gate: { maxOpenS0: 0, requireBuild: true } }).pass, true);
});
