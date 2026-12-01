// Quality history: <target>/.qa-nexus/history/{runs.json, ledger.json}. Local JSON only.
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readJson, writeJson } from '../state.mjs';
import { readResults, consolidate, isOpen } from '../defects.mjs';

const EXEC = new Set(['PASSED', 'FAILED']);
const SEV = ['S0', 'S1', 'S2', 'S3', 'S4'];
export const historyDir = (target) => join(resolve(target), '.qa-nexus', 'history');
export const readRuns = (target) => readJson(join(historyDir(target), 'runs.json'), []);
export const readLedger = (target) => readJson(join(historyDir(target), 'ledger.json'), {});

const git = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
const targetOfRun = (runDir) => resolve(runDir, '..', '..', '..'); // <target>/.qa-nexus/runs/<id>

// Numeric perf metrics: result.meta.metrics {name: n}, plus performance tests whose message starts with a number.
function perfMetrics(results) {
  const m = {};
  for (const r of results) {
    Object.entries(r.meta?.metrics ?? {}).forEach(([k, v]) => typeof v === 'number' && (m[`${r.adapter}.${k}`] = v));
    for (const t of r.tests ?? []) {
      const n = t.category === 'performance' && parseFloat(t.message);
      if (Number.isFinite(n)) m[t.id] = n;
    }
  }
  return m;
}

const delta = (cur, prev) => Object.fromEntries(Object.keys(cur).filter((k) => k in prev).map((k) => [k, +(cur[k] - prev[k]).toFixed(3)]));

export function summarizeRun(runDir, config = {}) {
  const target = targetOfRun(runDir);
  const state = readJson(join(runDir, 'state.json'), {});
  const results = readResults(runDir);
  const findings = readJson(join(runDir, 'findings.json'), []).filter(isOpen);
  const cov = readJson(join(runDir, 'coverage.json'), null);
  const gate = readJson(join(runDir, 'gate.json'), null);
  const pkg = readJson(join(target, 'package.json'), {});
  const tests = {}, itemTests = {};
  for (const t of results.flatMap((r) => r.tests ?? [])) {
    if (!EXEC.has(t.status)) continue;
    tests[t.id] = t.status === 'PASSED' && (t.retries > 0 || t.attempt > 1 || t.flaky) ? 'PASSED_RETRY' : t.status;
    if (t.itemId) { const c = (itemTests[t.itemId] ??= [0, 0]); c[t.status === 'PASSED' ? 0 : 1]++; }
  }
  const sev = Object.fromEntries(SEV.map((s) => [s, findings.filter((f) => f.severity === s).length]));
  const runCfg = readJson(join(runDir, 'config.json'), config);
  return {
    runId: state.runId ?? runDir.split('/').at(-1), recordedAt: new Date().toISOString(), createdAt: state.createdAt ?? null, profile: state.profile ?? null,
    app: { version: pkg.version ?? null, commit: git(target, 'rev-parse', 'HEAD'), dirty: !!git(target, 'status', '--porcelain') },
    gate: gate ? { status: gate.status, pass: gate.pass } : null,
    coverage: cov ? { pct: cov.items.pct, tested: cov.items.tested, total: cov.items.total } : null,
    severity: sev, openFindings: findings.length, perf: perfMetrics(results), tests, itemTests,
    // Baselines this run was judged against: the perf budgets in force + any baseline info adapters reported.
    baselines: { performance: runCfg.performance ?? null, run: runCfg.baselineRun ?? null, adapters: Object.fromEntries(results.filter((r) => r.meta?.baseline || r.meta?.baselines).map((r) => [r.adapter, r.meta.baseline ?? r.meta.baselines])) },
  };
}

const regFp = (fp) => createHash('sha1').update(`regression|${fp}`).digest('hex');

/** Update the defect ledger from this run. Returns the REGRESSION findings (reappeared after being fixed). */
export function updateLedger(ledger, runDir, runId, at) {
  const results = readResults(runDir);
  const ran = new Set(results.filter((r) => EXEC.has(r.status) || r.tests?.some((t) => EXEC.has(t.status))).map((r) => r.adapter));
  const all = readJson(join(runDir, 'findings.json'), []).filter((f) => !String(f.reportedBy).includes('history.regression'));
  const seen = new Set(), regressions = [];
  for (const f of all) {
    const e = ledger[f.fingerprint];
    if (f.status === 'FIXED') continue; // handled below as fixed
    if (!isOpen(f)) continue;
    seen.add(f.fingerprint);
    const base = { id: f.id, title: f.title, severity: f.severity, category: f.category, route: f.route ?? null, sourceFiles: f.sourceFiles ?? [], reportedBy: f.reportedBy };
    if (!e) ledger[f.fingerprint] = { ...base, status: 'open', firstSeen: { runId, at }, lastSeen: { runId, at }, fixedIn: null, recurrences: 0, runsSeen: 1 };
    else {
      if (e.status === 'fixed') { e.recurrences++; e.reopenedIn = runId; e.status = 'open'; regressions.push({ fingerprint: f.fingerprint, ...base, fixedIn: e.fixedIn, recurrences: e.recurrences }); }
      Object.assign(e, base, { lastSeen: { runId, at }, runsSeen: e.runsSeen + 1 });
    }
  }
  const explicitFixed = new Set(all.filter((f) => f.status === 'FIXED').map((f) => f.fingerprint));
  for (const [fp, e] of Object.entries(ledger)) {
    if (e.status !== 'open' || seen.has(fp)) continue;
    // Absent counts as fixed only if every adapter that reported it actually ran this time (a quick run is not evidence).
    const reporters = String(e.reportedBy ?? '').split(',').filter(Boolean);
    if (explicitFixed.has(fp) || (reporters.length && reporters.every((a) => ran.has(a)))) Object.assign(e, { status: 'fixed', fixedIn: runId, fixedAt: at });
  }
  return regressions;
}

// Regressions become a contract-conformant result file, so consolidate() keeps them (stable DEF ids) on re-runs.
function writeRegressions(runDir, regs) {
  const findings = regs.map((r) => ({
    fingerprint: regFp(r.fingerprint), title: `Regression: ${r.title}`, category: 'regression', classification: 'CONFIRMED_DEFECT', severity: r.severity, priority: SEV.indexOf(r.severity) <= 1 ? 'P0' : 'P1',
    confidence: 0.9, verification: 'VERIFIED', route: r.route, sourceFiles: r.sourceFiles, verifiedBy: 'history',
    description: `${r.id ?? 'defect'} was fixed in run ${r.fixedIn} and has reappeared (recurrence #${r.recurrences}).`,
    expected: 'fixed defect stays fixed', actual: 'defect reproduced again', reportedBy: 'history.regression',
  }));
  writeJson(join(runDir, 'results', 'history.regression.json'), { adapter: 'history.regression', tool: 'qa-nexus-history', status: 'FAILED', blocker: null, startedAt: new Date().toISOString(), durationMs: 0, tests: [], findings });
  consolidate(runDir);
}

/** Record a finished run (idempotent per runId). Applies retention from config.history. */
export function recordRun(runDir, config = {}) {
  runDir = resolve(runDir);
  const target = targetOfRun(runDir), h = { retainRuns: 50, evidenceMaxAgeDays: 30, ...config.history };
  const summary = summarizeRun(runDir, config);
  const runs = readRuns(target).filter((r) => r.runId !== summary.runId);
  const prev = runs.at(-1);
  summary.delta = prev ? {
    previousRunId: prev.runId,
    coveragePct: summary.coverage && prev.coverage ? summary.coverage.pct - prev.coverage.pct : null,
    openFindings: summary.openFindings - prev.openFindings,
    severity: Object.fromEntries(SEV.map((s) => [s, summary.severity[s] - (prev.severity?.[s] ?? 0)])),
    perf: delta(summary.perf, prev.perf ?? {}), gateChanged: prev.gate?.status !== summary.gate?.status,
  } : null;
  const ledger = readLedger(target);
  const regressions = updateLedger(ledger, runDir, summary.runId, summary.recordedAt);
  if (regressions.length) { writeRegressions(runDir, regressions); summary.regressions = regressions.map((r) => r.id ?? r.fingerprint); summary.openFindings = readJson(join(runDir, 'findings.json'), []).filter(isOpen).length; }
  runs.push(summary);
  writeJson(join(historyDir(target), 'ledger.json'), ledger);
  const kept = runs.slice(-h.retainRuns);
  writeJson(join(historyDir(target), 'runs.json'), kept);
  return { summary, regressions, pruned: runs.length - kept.length, evidencePruned: pruneEvidence(target, kept, h) };
}

/** Delete evidence/ of runs older than evidenceMaxAgeDays. Never touches <qa>/baselines or baseline runs. */
export function pruneEvidence(target, runs = readRuns(target), h = {}, now = Date.now()) {
  const maxAge = (h.evidenceMaxAgeDays ?? 30) * 864e5, qa = join(resolve(target), '.qa-nexus');
  let ids = []; try { ids = readdirSync(join(qa, 'runs')); } catch { /* no runs */ }
  // A run is protected if any recorded run, or any run's own config, names it as the baseline run.
  const protectedRuns = new Set([...runs.map((r) => r.baselines?.run), ...ids.map((id) => readJson(join(qa, 'runs', id, 'config.json'), {}).baselineRun)].filter(Boolean));
  const pruned = [];
  for (const id of ids) {
    const ev = join(qa, 'runs', id, 'evidence');
    if (protectedRuns.has(id) || !existsSync(ev)) continue;
    const t = Date.parse(readJson(join(qa, 'runs', id, 'state.json'), {}).createdAt) || statSync(ev).mtimeMs;
    if (now - t > maxAge) { rmSync(ev, { recursive: true, force: true }); pruned.push(id); }
  }
  return pruned;
}

/** Flaky tests: PASSED and FAILED both seen across the last n runs at the same commit, or passed only on retry. */
export function detectFlaky(target, { n = 10, commit } = {}) {
  const runs = readRuns(target);
  commit ??= runs.at(-1)?.app?.commit;
  const window = runs.filter((r) => !commit || r.app?.commit === commit).slice(-n);
  const seen = {};
  for (const r of window) for (const [id, s] of Object.entries(r.tests ?? {})) (seen[id] ??= []).push(s);
  return Object.entries(seen).flatMap(([id, ss]) => {
    const flips = ss.filter((s, i) => i && (s === 'FAILED') !== (ss[i - 1] === 'FAILED')).length;
    const mixed = ss.includes('FAILED') && ss.some((s) => s.startsWith('PASSED'));
    const retry = ss.includes('PASSED_RETRY');
    return mixed || retry ? [{ id, runs: ss.length, flips, reason: mixed ? 'pass/fail flips at same commit' : 'passed only on retry' }] : [];
  });
}

export const readinessHistory = (target) => readRuns(target).map((r) => ({ runId: r.runId, at: r.createdAt ?? r.recordedAt, status: r.gate?.status ?? 'UNKNOWN', coveragePct: r.coverage?.pct ?? null }));

/** Per-item failure rate over recorded history (for impact risk). */
export function itemFailureRates(target) {
  const t = {};
  for (const r of readRuns(target)) for (const [id, [p, f]] of Object.entries(r.itemTests ?? {})) { const c = (t[id] ??= [0, 0]); c[0] += p; c[1] += f; }
  return Object.fromEntries(Object.entries(t).map(([id, [p, f]]) => [id, f / ((p + f) || 1)]));
}
