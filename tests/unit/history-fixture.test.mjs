// Shared helper (not a test): builds a temp git target with fake runs.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { writeJson } from '../../orchestrator/state.mjs';
import { fingerprint } from '../../orchestrator/defects.mjs';

export const sh = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t.io', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t.io' } });
export function tmpRepo(files = {}) {
  const t = mkdtempSync(join(tmpdir(), 'qan-int-'));
  sh(t, 'init', '-q', '-b', 'main');
  writeFile(t, { 'package.json': '{"name":"app","version":"1.2.3"}', ...files });
  sh(t, 'add', '-A'); sh(t, 'commit', '-q', '-m', 'init');
  return t;
}
export function writeFile(t, files) { for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(t, f)), { recursive: true }); writeFileSync(join(t, f), c); } }
export const commit = (t, msg = 'c') => { sh(t, 'add', '-A'); sh(t, 'commit', '-q', '-m', msg); };

/** fakeRun(target, id, {tests, findings, adapter}) -> runDir with state, results, findings (fingerprinted, DEF ids), coverage, gate. */
export function fakeRun(target, id, { tests = [], findings = [], adapter = 'api.contract', status = 'FAILED', gate = 'NOT READY', inventory, config } = {}) {
  const dir = join(target, '.qa-nexus', 'runs', id);
  writeJson(join(dir, 'state.json'), { runId: id, target, createdAt: new Date().toISOString(), profile: 'quick', tasks: [] });
  writeJson(join(dir, 'results', `${adapter}.json`), { adapter, status, tests, findings });
  writeJson(join(dir, 'inventory.json'), inventory ?? { items: [] });
  if (config) writeJson(join(dir, 'config.json'), config);
  const fs = findings.map((f, i) => ({ id: `DEF-000${i + 1}`, status: 'OPEN', reportedBy: adapter, evidence: [], sourceFiles: [], ...f, fingerprint: f.fingerprint ?? fingerprint(f) }));
  writeJson(join(dir, 'findings.json'), fs);
  writeJson(join(dir, 'coverage.json'), { items: { total: 4, tested: tests.length, pct: tests.length * 25 } });
  writeJson(join(dir, 'gate.json'), { pass: false, status: gate });
  return dir;
}
