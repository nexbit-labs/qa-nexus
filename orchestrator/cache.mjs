// Adapter result cache: <target>/.qa-nexus/cache/<key>.json (+ evidence copy). Local only.
// key = sha1(adapter id | tool version | config slice | input hash).
//  static adapters (security.static, content.spell): input = git tree hash of the target incl. uncommitted changes; no TTL.
//  everything else: input = baseUrl, and an entry is only reused within config.cacheTtlMs (0/unset = never reuse).
// Only PASSED results are cached: FAILED/BLOCKED/SKIPPED are always re-run.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

export const STATIC_ADAPTERS = new Set(['security.static', 'content.spell']);
const VOLATILE = ['budgets', 'concurrency', 'timeouts', 'retries', 'history', 'evidence', 'cacheTtlMs', 'gate', 'mode'];
const sha = (s) => createHash('sha1').update(s).digest('hex');
const sh = (cwd, args, input) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', input }); return r.status === 0 ? r.stdout.trim() : null; };

/** Config slice that can change an adapter's output: everything except run-control keys. */
export const configSlice = (cfg = {}) => JSON.stringify(Object.fromEntries(Object.entries(cfg).filter(([k]) => !VOLATILE.includes(k)).sort(([a], [b]) => (a < b ? -1 : 1))));

/** Git hash of the working tree (tracked + untracked, honoring .gitignore), or null if not a git repo. */
export function treeHash(target) {
  const ls = sh(target, ['ls-files', '-co', '--exclude-standard']);
  if (ls == null) return null;
  const h = createHash('sha1');
  for (const f of ls.split('\n').filter((x) => x && !x.startsWith('.qa-nexus/')).sort()) // our own workspace must not invalidate the key
    { try { h.update(f).update(readFileSync(join(target, f))); } catch { /* deleted file */ } }
  return h.digest('hex');
}

export function cacheKey({ adapter, toolVersion, config, target, baseUrl }) {
  const input = STATIC_ADAPTERS.has(adapter) ? treeHash(target) : baseUrl ?? null;
  if (input == null) return null; // nothing to key on (not a git repo / no URL): do not cache
  return sha([adapter, toolVersion, configSlice(config), input].join('\0'));
}

const file = (target, key) => join(resolve(target), '.qa-nexus', 'cache', `${key}.json`);

export function cacheGet(target, key, { adapter, ttlMs = 0, now = Date.now() } = {}) {
  if (!key) return null;
  let e; try { e = JSON.parse(readFileSync(file(target, key), 'utf8')); } catch { return null; }
  if (!STATIC_ADAPTERS.has(adapter) && !(ttlMs > 0 && now - e.at < ttlMs)) return null;
  return e;
}

export function cachePut(target, key, runDir, result, now = Date.now()) {
  if (!key || result?.status !== 'PASSED') return false;
  mkdirSync(join(resolve(target), '.qa-nexus', 'cache'), { recursive: true });
  const ev = join(runDir, 'evidence', result.adapter), keep = join(resolve(target), '.qa-nexus', 'cache', key);
  if (existsSync(ev)) cpSync(ev, keep, { recursive: true });
  writeFileSync(file(target, key), JSON.stringify({ at: now, result }));
  return true;
}

/** Materialize a hit into runDir: results file with every test marked cached:true, evidence restored. */
export function applyHit(target, key, runDir, entry) {
  const r = { ...entry.result, tests: (entry.result.tests ?? []).map((t) => ({ ...t, cached: true })), cached: true, cachedAt: new Date(entry.at).toISOString() };
  mkdirSync(join(runDir, 'results'), { recursive: true });
  writeFileSync(join(runDir, 'results', `${r.adapter}.json`), JSON.stringify(r, null, 2));
  const keep = join(resolve(target), '.qa-nexus', 'cache', key);
  if (existsSync(keep)) cpSync(keep, join(runDir, 'evidence', r.adapter), { recursive: true });
  return r;
}

/**
 * Wrap an engine exec function (task, signal) -> result. Adapter tasks only; `noCache` or config.cache===false disables.
 * toolVersion(task) identifies the adapter code (e.g. plugin version + adapter file hash).
 */
export function withCache(exec, { dir, target, cfg, noCache = false, toolVersion = () => '0' }) {
  if (noCache || cfg.cache === false) return exec;
  return async (task, signal) => {
    if (task.kind !== 'adapter') return exec(task, signal);
    const key = cacheKey({ adapter: task.id, toolVersion: toolVersion(task), config: cfg, target, baseUrl: cfg.baseUrl });
    const hit = cacheGet(target, key, { adapter: task.id, ttlMs: cfg.cacheTtlMs });
    if (hit) { applyHit(target, key, dir, hit); return { output: `results/${task.id}.json`, status: 'DONE', blocker: null, cached: true }; }
    const res = await exec(task, signal);
    if (res?.status === 'DONE' || res?.status === undefined) {
      try { const r = JSON.parse(readFileSync(join(dir, 'results', `${task.id}.json`), 'utf8')); cachePut(target, key, dir, r); } catch { /* not cacheable */ }
    }
    return res;
  };
}

export const clearCache = (target) => rmSync(join(resolve(target), '.qa-nexus', 'cache'), { recursive: true, force: true });

/** Tool-version resolver: plugin version + content hash of the adapter file (ponytail: shared helpers like auth.mjs are covered by the plugin version only). */
export function adapterVersion(root, adaptersDir) {
  let v = '0'; try { v = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version; } catch { /* keep 0 */ }
  return (task) => { const [area, ...n] = task.id.split('.'); let h = ''; try { h = sha(readFileSync(join(adaptersDir, area, `${n.join('.')}.mjs`), 'utf8')); } catch { /* missing adapter: BLOCKED anyway */ } return `${v}:${h}`; };
}
