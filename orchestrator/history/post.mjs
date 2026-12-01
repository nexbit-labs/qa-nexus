// Post-gate hooks for `qa-nexus run/resume`, plus the report section. Kept out of bin/ and report/ so those stay untouched.
import { join } from 'node:path';
import { readJson } from '../state.mjs';
import { readResults, consolidate } from '../defects.mjs';
import { evaluateGate } from '../gate.mjs';
import { recordRun } from './index.mjs';
import { dedupeEvidence, retainEvidence } from '../evidence.mjs';

/** After the gate: dedupe evidence, record history, apply evidence retention. Re-evaluates the gate if history found regressions. Returns the (possibly new) gate. */
export function postGate(dir, cfg, gate) {
  try { return postGateUnsafe(dir, cfg, gate); } catch (e) { console.error(`qa-nexus: history/evidence post-processing skipped: ${e.message}`); return gate; }
}
function postGateUnsafe(dir, cfg, gate) {
  const runId = readJson(join(dir, 'state.json'), {}).runId;
  const target = join(dir, '..', '..', '..');
  dedupeEvidence(dir);
  const rec = recordRun(dir, cfg);
  retainEvidence(target, cfg.evidence, { keep: [runId], baselineRun: cfg.baselineRun });
  if (!rec.regressions.length) return gate;
  consolidate(dir); // ponytail: history.runs keeps the pre-regression gate status; run `history record` again to refresh if it matters
  return evaluateGate(dir, cfg);
}

/** Markdown section for the report writer: `const md = deltaSection(runDir)` and append. Empty string when there is nothing to say. */
export function deltaSection(runDir) {
  const runId = readJson(join(runDir, 'state.json'), {}).runId;
  const rec = readJson(join(runDir, '..', '..', 'history', 'runs.json'), []).find((r) => r.runId === runId);
  const results = readResults(runDir), tests = results.flatMap((r) => r.tests ?? []);
  const ev = readJson(join(runDir, 'evidence-stats.json'), null);
  const L = [], d = rec?.delta;
  const sign = (n) => (n > 0 ? `+${n}` : String(n));
  if (d) {
    L.push(`- vs run ${d.previousRunId}: coverage ${d.coveragePct == null ? 'n/a' : `${sign(d.coveragePct)} pts`}, open findings ${sign(d.openFindings)}${d.gateChanged ? ', gate status changed' : ''}`);
    for (const [k, v] of Object.entries(d.perf ?? {})) L.push(`- perf ${k}: ${sign(v)}`);
  }
  if (rec?.regressions?.length) L.push(`- recurring (fixed then reappeared): ${rec.regressions.join(', ')}`);
  const n = (f) => tests.filter(f).length;
  if (n((t) => t.flaky)) L.push(`- flaky tests: ${n((t) => t.flaky)}`);
  if (n((t) => t.healed)) L.push(`- healed selectors: ${n((t) => t.healed)} (review the TECH_DEBT findings)`);
  if (n((t) => t.cached)) L.push(`- cached results reused: ${n((t) => t.cached)} test(s)`);
  if (ev?.duplicates) L.push(`- evidence dedup: ${ev.duplicates} duplicate file(s), ${ev.savedBytes} bytes saved`);
  return L.length ? `## Trends and efficiency\n\n${L.join('\n')}\n` : '';
}
