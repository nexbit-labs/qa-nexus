import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTasks } from '../../orchestrator/engine.mjs';
import { loadState, newRunId, listRuns, latestRun, runDir, writeJson } from '../../orchestrator/state.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = (id, deps = []) => ({ id, kind: 'engine', deps, status: 'PENDING', attempts: 0 });
const st = (tasks) => ({ runId: 'r', tasks, budget: { maxTokens: null, usedTokens: 0 } });

test('pool caps concurrency, deps run last', async () => {
  let live = 0, peak = 0; const order = [];
  const s = st([...'abcdef'].map((id) => T(id)).concat(T('z', ['a', 'f'])));
  await runTasks(null, s, async (t) => { live++; peak = Math.max(peak, live); await sleep(10); live--; order.push(t.id); }, { concurrency: 4 });
  assert.equal(peak, 4);
  assert.equal(order.at(-1), 'z');
  assert.ok(s.tasks.every((t) => t.status === 'DONE' && t.durationMs >= 0));
});

test('retry, timeout, BLOCKED result, dependent blocked', async () => {
  let n = 0;
  const s = st([T('flaky'), T('slow'), T('after', ['slow']), T('after2', ['after']), T('tool')]);
  await runTasks(null, s, async (t) => {
    if (t.id === 'flaky' && ++n < 3) throw new Error('boom');
    if (t.id === 'slow') await sleep(200);
    if (t.id === 'tool') return { status: 'BLOCKED', blocker: 'tool X not installed' };
    return { output: `results/${t.id}.json`, tokens: 5 };
  }, { retries: 2, timeoutMs: 30 });
  const by = Object.fromEntries(s.tasks.map((t) => [t.id, t]));
  assert.deepEqual([by.flaky.status, by.flaky.attempts, by.flaky.output], ['DONE', 3, 'results/flaky.json']);
  assert.match(by.slow.blocker, /timeout/);
  assert.equal(by.slow.attempts, 1, 'a timed-out task is not retried');
  assert.equal(by.after2.status, 'BLOCKED');
  assert.equal(by.tool.blocker, 'tool X not installed');
  assert.equal(s.budget.usedTokens, 5);
});

test('resume reruns only non-DONE; state persisted', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qan-'));
  const ran = [];
  const s = st([T('a'), T('b')]);
  await runTasks(dir, s, async (t) => { ran.push(t.id); if (t.id === 'b') throw new Error('x'); }, { retries: 0 });
  const saved = loadState(dir);
  assert.equal(saved.tasks[1].status, 'FAILED');
  ran.length = 0;
  await runTasks(dir, saved, async (t) => { ran.push(t.id); }, { retries: 0 });
  assert.deepEqual(ran, ['b']);
  assert.equal(loadState(dir).tasks[1].status, 'DONE');
});

test('hard token budget blocks remaining; cycle; unknown dep', async () => {
  const s = st([T('a'), T('b', ['a'])]);
  s.budget.maxTokens = 10;
  await runTasks(null, s, async () => ({ tokens: 10 }), { budgets: { hardLimit: true } });
  assert.match(s.tasks[1].blocker, /budget/);
  const c = st([T('x', ['y']), T('y', ['x'])]);
  await runTasks(null, c, async () => {});
  assert.equal(c.tasks[0].blocker, 'dependency cycle');
  await assert.rejects(runTasks(null, st([T('x', ['nope'])]), async () => {}), /unknown dep/);
});

test('run ids sort by time; latestRun', () => {
  const target = mkdtempSync(join(tmpdir(), 'qan-t-'));
  assert.equal(latestRun(target), null);
  const a = newRunId();
  writeJson(join(runDir(target, a), 'state.json'), {});
  writeJson(join(runDir(target, 'zzz'), 'state.json'), {});
  assert.deepEqual(listRuns(target), [a, 'zzz']);
  assert.equal(latestRun(target), runDir(target, 'zzz'));
  assert.match(a, /^\d{8}T\d{6}Z-[0-9a-f]{4}$/);
});
