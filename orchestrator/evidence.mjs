// Evidence hygiene: content-hash dedup (hardlinks) within a run, and retention by age/count. Never touches baselines.
import { existsSync, linkSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

function* walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) yield* walk(p); else if (e.isFile()) yield p;
  }
}

/** Replace byte-identical files under <runDir>/evidence with hardlinks to the first copy. Paths stay valid. */
export function dedupeEvidence(runDir) {
  const root = join(runDir, 'evidence'), seen = new Map(), stats = { files: 0, duplicates: 0, savedBytes: 0 };
  if (!existsSync(root)) return stats;
  for (const f of [...walk(root)].sort()) {
    const s = statSync(f); stats.files++;
    const key = `${s.size}:${createHash('sha1').update(readFileSync(f)).digest('hex')}`;
    const first = seen.get(key);
    if (!first) { seen.set(key, { f, ino: s.ino }); continue; }
    if (first.ino === s.ino) continue; // already linked
    const tmp = `${f}.dedupe-tmp`;
    try { linkSync(first.f, tmp); renameSync(tmp, f); stats.duplicates++; stats.savedBytes += s.size; } catch { try { unlinkSync(tmp); } catch { /* ignore */ } }
  }
  writeFileSync(join(runDir, 'evidence-stats.json'), JSON.stringify(stats));
  return stats;
}

/**
 * Delete evidence/ of old runs: older than config.evidence.maxAgeDays, or beyond the newest config.evidence.maxRuns runs.
 * Skipped: the current run, any run named by baselineRun, and everything outside runs/<id>/evidence (baselines, results, findings).
 */
export function retainEvidence(target, { maxAgeDays, maxRuns } = {}, { keep = [], now = Date.now(), baselineRun } = {}) {
  const runs = join(resolve(target), '.qa-nexus', 'runs');
  if (!existsSync(runs) || (maxAgeDays == null && maxRuns == null)) return [];
  const protectedIds = new Set([...keep, baselineRun].filter(Boolean));
  const ids = readdirSync(runs).filter((id) => existsSync(join(runs, id, 'evidence')))
    .map((id) => ({ id, t: statSync(join(runs, id, 'evidence')).mtimeMs })).sort((a, b) => b.t - a.t);
  const pruned = [];
  ids.forEach(({ id, t }, i) => {
    if (protectedIds.has(id)) return;
    if ((maxRuns != null && i >= maxRuns) || (maxAgeDays != null && now - t > maxAgeDays * 864e5)) { rmSync(join(runs, id, 'evidence'), { recursive: true, force: true }); pruned.push(id); }
  });
  return pruned;
}
