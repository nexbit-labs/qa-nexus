import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpRepo, fakeRun, commit, writeFile } from './history-fixture.test.mjs';
import { recordRun, readRuns, readLedger, detectFlaky, readinessHistory, pruneEvidence } from '../../orchestrator/history/index.mjs';
import { readJson, writeJson } from '../../orchestrator/state.mjs';

const F = { title: 'GET /ping returns 500', category: 'api', severity: 'S1', route: '/ping', classification: 'CONFIRMED_DEFECT' };
const T = (status, id = 't1', extra = {}) => ({ id, itemId: 'API-001', category: 'api', status, ...extra });

test('recordRun summary, deltas, ledger lifecycle, REGRESSION on reappearance', () => {
  const t = tmpRepo();
  const r1 = fakeRun(t, 'r1', { tests: [T('FAILED'), { id: 'perf.lh.lcp', category: 'performance', status: 'PASSED', message: '2000ms (budget 2500ms)' }], findings: [F] });
  const a = recordRun(r1);
  assert.equal(a.summary.app.version, '1.2.3');
  assert.match(a.summary.app.commit, /^[0-9a-f]{40}$/);
  assert.equal(a.summary.severity.S1, 1);
  assert.equal(a.summary.perf['perf.lh.lcp'], 2000);
  assert.equal(a.summary.delta, null);
  const fp = readRuns(t)[0] && Object.keys(readLedger(t))[0];
  assert.equal(readLedger(t)[fp].status, 'open');
  assert.equal(readLedger(t)[fp].firstSeen.runId, 'r1');

  // r2: adapter ran, defect absent -> fixed; perf delta computed
  const r2 = fakeRun(t, 'r2', { tests: [T('PASSED'), { id: 'perf.lh.lcp', category: 'performance', status: 'PASSED', message: '2300ms' }], findings: [], status: 'PASSED' });
  const b = recordRun(r2);
  assert.equal(readLedger(t)[fp].status, 'fixed');
  assert.equal(readLedger(t)[fp].fixedIn, 'r2');
  assert.equal(b.summary.delta.perf['perf.lh.lcp'], 300);
  assert.equal(b.summary.delta.openFindings, -1);
  assert.equal(b.summary.delta.previousRunId, 'r1');

  // r3: a run where that adapter did NOT run must not mark/unmark anything
  // r4: reappears -> REGRESSION
  const r4 = fakeRun(t, 'r4', { tests: [T('FAILED')], findings: [F] });
  const c = recordRun(r4);
  assert.equal(c.regressions.length, 1);
  assert.equal(readLedger(t)[fp].recurrences, 1);
  const fs = readJson(join(r4, 'findings.json'));
  const reg = fs.find((f) => f.category === 'regression');
  assert.ok(reg && reg.title.startsWith('Regression:') && reg.status === 'OPEN');
  // idempotent re-record does not double-count
  recordRun(r4);
  assert.equal(readRuns(t).length, 3);
  assert.equal(readJson(join(r4, 'findings.json')).filter((f) => f.category === 'regression').length, 1);
  assert.deepEqual(readinessHistory(t).map((r) => r.runId), ['r1', 'r2', 'r4']);
});

test('absent finding is not "fixed" when its adapter did not run', () => {
  const t = tmpRepo();
  recordRun(fakeRun(t, 'a1', { tests: [T('FAILED')], findings: [F], adapter: 'api.contract' }));
  recordRun(fakeRun(t, 'a2', { tests: [{ ...T('PASSED'), id: 'x' }], findings: [], adapter: 'security.static', status: 'PASSED' }));
  assert.equal(Object.values(readLedger(t))[0].status, 'open');
});

test('flaky: flips at same commit; ignores other commits; passed-on-retry', () => {
  const t = tmpRepo();
  recordRun(fakeRun(t, 'f1', { tests: [T('PASSED'), T('PASSED', 'stable')] }));
  recordRun(fakeRun(t, 'f2', { tests: [T('FAILED'), T('PASSED', 'stable')] }));
  recordRun(fakeRun(t, 'f3', { tests: [T('PASSED'), T('PASSED', 'stable'), T('PASSED', 'retried', { retries: 1 })] }));
  const fl = detectFlaky(t);
  assert.deepEqual(fl.map((x) => x.id).sort(), ['retried', 't1']);
  assert.equal(fl.find((x) => x.id === 't1').flips, 2);
  // new commit: window resets, so a fail there is not "flaky"
  writeFile(t, { 'a.txt': 'x' }); commit(t);
  recordRun(fakeRun(t, 'f4', { tests: [T('FAILED')] }));
  assert.deepEqual(detectFlaky(t), []);
});

test('retention: retainRuns trims summaries; evidence pruned by age; baselines + baseline runs kept', () => {
  const t = tmpRepo();
  const mk = (id, daysOld, extra = {}) => {
    const d = fakeRun(t, id, { tests: [T('PASSED')], ...extra });
    mkdirSync(join(d, 'evidence'), { recursive: true }); writeFileSync(join(d, 'evidence/x.png'), 'x');
    writeJson(join(d, 'state.json'), { runId: id, createdAt: new Date(Date.now() - daysOld * 864e5).toISOString() });
    return d;
  };
  mkdirSync(join(t, '.qa-nexus/baselines'), { recursive: true }); writeFileSync(join(t, '.qa-nexus/baselines/home.png'), 'b');
  const old = mk('old', 90), base = mk('base', 90, { config: { baselineRun: 'base' } }), recent = mk('recent', 1);
  const cfg = { history: { retainRuns: 2, evidenceMaxAgeDays: 30 } };
  recordRun(old, cfg); recordRun(base, cfg);
  const res = recordRun(recent, cfg);
  assert.equal(readRuns(t).length, 2);
  assert.equal(res.pruned, 1);
  assert.ok(!existsSync(join(old, 'evidence')), 'old evidence pruned');
  assert.ok(existsSync(join(base, 'evidence')), 'baseline run evidence kept');
  assert.ok(existsSync(join(recent, 'evidence')));
  assert.ok(existsSync(join(t, '.qa-nexus/baselines/home.png')));
  assert.deepEqual(pruneEvidence(t, readRuns(t), { evidenceMaxAgeDays: 30 }), []);
});
