import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync, existsSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { withCache, cacheKey, configSlice } from '../../orchestrator/cache.mjs';
import { dedupeEvidence, retainEvidence } from '../../orchestrator/evidence.mjs';
import { evaluateGate } from '../../orchestrator/gate.mjs';
import { recordRun } from '../../orchestrator/history/index.mjs';
import { postGate, deltaSection } from '../../orchestrator/history/post.mjs';
import { consolidate } from '../../orchestrator/defects.mjs';

const mk = () => { const t = mkdtempSync(join(tmpdir(), 'adv-')); spawnSync('git', ['init', '-q'], { cwd: t }); writeFileSync(join(t, 'a.js'), '1'); return t; };
const mkRun = (t, id) => { const d = join(t, '.qa-nexus', 'runs', id); mkdirSync(join(d, 'results'), { recursive: true }); writeFileSync(join(d, 'state.json'), JSON.stringify({ runId: id, createdAt: new Date().toISOString(), tasks: [] })); writeFileSync(join(d, 'inventory.json'), '{"items":[]}'); return d; };
const result = (adapter, status, extra = {}) => ({ adapter, tool: 't', status, blocker: null, startedAt: new Date().toISOString(), durationMs: 1, tests: [{ id: `${adapter}.1`, itemId: null, category: 'security', status: status === 'PASSED' ? 'PASSED' : 'FAILED', durationMs: 1, message: '' }], findings: [], ...extra });

test('cache: static hit marks cached:true; code change, FAILED/BLOCKED and --no-cache miss; web needs ttl', async () => {
  const t = mk(); let calls = 0, status = 'PASSED';
  const runs = [mkRun(t, 'r1'), mkRun(t, 'r2'), mkRun(t, 'r3'), mkRun(t, 'r4')];
  const exec = (dir) => async (task) => { calls++; writeFileSync(join(dir, 'results', `${task.id}.json`), JSON.stringify(result(task.id, status))); return { output: 'x', status: 'DONE' }; };
  const wrap = (i, o = {}) => withCache(exec(runs[i]), { dir: runs[i], target: t, cfg: { baseUrl: 'http://x' }, toolVersion: () => 'v1', ...o });
  const task = { id: 'security.static', kind: 'adapter' };
  await wrap(0)(task); assert.equal(calls, 1);
  const hit = await wrap(1)(task); assert.equal(calls, 1); assert.ok(hit.cached);
  assert.ok(JSON.parse(readFileSync(join(runs[1], 'results', 'security.static.json'))).tests.every((x) => x.cached === true));
  await wrap(2, { noCache: true })(task); assert.equal(calls, 2);
  writeFileSync(join(t, 'a.js'), '2'); await wrap(3)(task); assert.equal(calls, 3, 'tree change misses');
  assert.notEqual(cacheKey({ adapter: 'a', toolVersion: 'v1', config: {}, target: t }), null === 1);
  // never cache FAILED
  status = 'FAILED'; writeFileSync(join(t, 'a.js'), '3'); await wrap(0)(task); await wrap(1)(task); assert.equal(calls, 5);
  // web adapters: no ttl -> never reused; with ttl -> reused
  status = 'PASSED'; const web = { id: 'web.crawl', kind: 'adapter' };
  await wrap(0)(web); await wrap(1)(web); assert.equal(calls, 7);
  await wrap(0, { cfg: { baseUrl: 'http://x', cacheTtlMs: 60000 } })(web); const h = await wrap(1, { cfg: { baseUrl: 'http://x', cacheTtlMs: 60000 } })(web); assert.equal(calls, 7, 'earlier entry still fresh'); assert.ok(h.cached);
  assert.equal(configSlice({ budgets: 1, a: 2 }), '{"a":2}');
  rmSync(t, { recursive: true, force: true });
});

test('evidence: dedup hardlinks identical files and reports saved bytes; retention spares current run and baselines', () => {
  const t = mk(), a = mkRun(t, 'old1'), b = mkRun(t, 'old2'), c = mkRun(t, 'cur');
  mkdirSync(join(a, 'evidence', 'x'), { recursive: true });
  writeFileSync(join(a, 'evidence', 'x', '1.png'), 'SAMEBYTES'); writeFileSync(join(a, 'evidence', 'x', '2.png'), 'SAMEBYTES'); writeFileSync(join(a, 'evidence', 'x', '3.png'), 'other');
  const s = dedupeEvidence(a);
  assert.deepEqual([s.files, s.duplicates, s.savedBytes], [3, 1, 9]);
  assert.equal(statSync(join(a, 'evidence', 'x', '1.png')).ino, statSync(join(a, 'evidence', 'x', '2.png')).ino);
  assert.equal(readFileSync(join(a, 'evidence', 'x', '2.png'), 'utf8'), 'SAMEBYTES');
  assert.equal(dedupeEvidence(a).savedBytes, 0, 'idempotent');
  for (const [d, age] of [[a, 40], [b, 50], [c, 0]]) { mkdirSync(join(d, 'evidence'), { recursive: true }); const when = new Date(Date.now() - age * 864e5); utimesSync(join(d, 'evidence'), when, when); }
  mkdirSync(join(t, '.qa-nexus', 'baselines'), { recursive: true }); writeFileSync(join(t, '.qa-nexus', 'baselines', 'p.png'), 'base');
  const pruned = retainEvidence(t, { maxAgeDays: 30 }, { keep: ['cur'], baselineRun: 'old2' });
  assert.deepEqual(pruned, ['old1']);
  assert.ok(existsSync(join(b, 'evidence')) && existsSync(join(c, 'evidence')) && existsSync(join(t, '.qa-nexus', 'baselines', 'p.png')) && existsSync(join(a, 'state.json')));
  assert.deepEqual(retainEvidence(t, { maxRuns: 1 }, { keep: ['cur'], baselineRun: 'old2' }), [], 'count: newest kept, rest protected');
  rmSync(t, { recursive: true, force: true });
});

test('history wiring: postGate records, recurring S0 fails the gate, report section lists deltas', () => {
  const t = mk(), cfg = { gate: {}, history: {} };
  const F = { fingerprint: 'fp1', title: 'XSS', category: 'security', classification: 'CONFIRMED_DEFECT', severity: 'S0', reportedBy: 'security.static', status: 'OPEN', evidence: [], steps: [] };
  const exec = (id, withF) => { const d = mkRun(t, id); writeFileSync(join(d, 'results', 'security.static.json'), JSON.stringify(result('security.static', withF ? 'FAILED' : 'PASSED', { findings: withF ? [F] : [] }))); consolidate(d); writeFileSync(join(d, 'coverage.json'), '{"items":{"pct":50}}'); return d; };
  let d = exec('r1', true); let g = postGate(d, cfg, evaluateGate(d, cfg)); assert.equal(g.checks.some((c) => c.name.startsWith('recurring')), false, 'no history yet');
  d = exec('r2', false); g = postGate(d, cfg, evaluateGate(d, cfg)); // fixed
  assert.equal(g.checks.find((c) => c.name.startsWith('recurring')).pass, true);
  d = exec('r3', true); g = postGate(d, { gate: {}, history: {} }, evaluateGate(d, { gate: {} }));
  assert.equal(g.checks.find((c) => c.name.startsWith('recurring')).pass, false, 'recurring S0 blocks');
  assert.equal(g.pass, false);
  assert.match(deltaSection(d), /recurring.*fixed then reappeared/);
  assert.match(deltaSection(d), /vs run r2/);
  assert.equal(JSON.parse(readFileSync(join(t, '.qa-nexus', 'history', 'runs.json'))).length, 3);
  rmSync(t, { recursive: true, force: true });
});
