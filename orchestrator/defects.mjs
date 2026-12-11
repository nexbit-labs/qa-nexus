import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readJson, writeJson } from './state.mjs';
import { redact } from './redact.mjs';

const SEV = ['S0', 'S1', 'S2', 'S3', 'S4'];
const CLASSES = ['CONFIRMED_DEFECT', 'SUSPECTED_DEFECT', 'PRODUCT_IMPROVEMENT', 'MISSING_FEATURE', 'DESIGN_RECOMMENDATION', 'TECH_DEBT', 'FALSE_POSITIVE', 'DUPLICATE', 'BLOCKED_VERIFICATION', 'REGRESSION'];
const RECLASS = ['DUPLICATE', 'FALSE_POSITIVE'];
const VERIF = ['UNVERIFIED', 'VERIFIED', 'NOT_REPRODUCED'];
// The independent verifier (qa-30). Its verdict on a finding it re-files under the same fingerprint wins over the adapter
// copy and over findings.json: severity may go down, not only up. Category and title stay the original's; evidence is merged.
const isVerifier = (adapter) => /^agent\.qa-30\b/.test(adapter);
const VERDICT = ['verification', 'verifiedBy', 'severity', 'priority', 'confidence', 'classification'];
const sevRank = (s) => (SEV.includes(s) ? SEV.indexOf(s) : SEV.length);
const norm = (s = '') => String(s).toLowerCase().replace(/\d+/g, 'N').replace(/[^a-z0-9N]+/g, ' ').trim();

export const fingerprint = (f) => createHash('sha1').update(`${f.category}|${f.route ?? ''}|${norm(f.title)}`).digest('hex');

export function readResults(runDir) {
  let files = [];
  try { files = readdirSync(join(runDir, 'results')).filter((f) => f.endsWith('.json')).sort(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return files.map((f) => normalizeResult(readJson(join(runDir, 'results', f)), f)).filter(Boolean);
}

/** Agent/LLM-written results are untrusted: default the arrays, adapter name and test ids so consumers never crash. */
export function normalizeResult(r, file = '') {
  if (!r || typeof r !== 'object') return null;
  const adapter = typeof r.adapter === 'string' && r.adapter ? r.adapter : file.replace(/\.json$/, '');
  const tests = (Array.isArray(r.tests) ? r.tests : []).filter((t) => t && typeof t === 'object')
    .map((t, i) => ({ ...t, id: typeof t.id === 'string' && t.id ? t.id : `${adapter}.${i + 1}`, status: t.status ?? 'NOT_TESTED' }));
  const findings = (Array.isArray(r.findings) ? r.findings : []).filter((x) => x && typeof x === 'object');
  return { ...r, adapter, tests, findings };
}

/**
 * Merge every results/<adapter>.json finding into findings.json: fingerprint, dedupe (keep the most severe /
 * most confident, merge evidence + reporters), keep DEF ids stable across re-runs, redact all text.
 */
export function consolidate(runDir) {
  const prev = readJson(join(runDir, 'findings.json'), []);
  const idByFp = new Map(prev.map((f) => [f.fingerprint, f.id]));
  const statusByFp = new Map(prev.map((f) => [f.fingerprint, f]));
  let next = Math.max(0, ...prev.map((f) => Number(f.id?.slice(4)) || 0));

  const byFp = new Map();
  const reclass = new Map(); // verifier decisions: fingerprint -> DUPLICATE / FALSE_POSITIVE, applied last
  const verdicts = new Map(); // verifier re-filings: fingerprint -> the verifier's copy
  for (const r of readResults(runDir)) {
    for (const raw of r.findings ?? []) {
      const f = { reportedBy: r.adapter, evidence: [], steps: [], sourceFiles: [], duplicates: [], status: 'OPEN', verification: 'UNVERIFIED', ...raw };
      // Untrusted (agent-written) enums: anything unknown is downgraded, never trusted.
      if (!CLASSES.includes(f.classification)) f.classification = 'SUSPECTED_DEFECT';
      if (!SEV.includes(f.severity)) f.severity = 'S3';
      if (!VERIF.includes(f.verification)) f.verification = 'UNVERIFIED';
      // qa-11's intended-vs-regression call is an AI-only judgement of images (provider run or subagent alike): always capped here;
      // qa-30's later verification/classification in findings.json is restored below, so only qa-30 lifts it.
      if (String(r.adapter).startsWith('agent.qa-11')) {
        Object.assign(f, { verification: 'UNVERIFIED', confidence: Math.min(Number(f.confidence) || 0, 0.6) });
        if (f.classification === 'CONFIRMED_DEFECT') f.classification = 'SUSPECTED_DEFECT';
      }
      f.fingerprint ||= fingerprint(f);
      if (RECLASS.includes(f.classification)) { // order-independent: results files sort alphabetically

        reclass.set(f.fingerprint, { classification: f.classification, duplicates: f.duplicates, verifiedBy: f.verifiedBy ?? r.adapter });
        continue;
      }
      if (isVerifier(r.adapter)) { verdicts.set(f.fingerprint, { ...f, verifiedBy: f.verifiedBy ?? r.adapter }); continue; }
      const cur = byFp.get(f.fingerprint);
      if (!cur) { byFp.set(f.fingerprint, f); continue; }
      const [keep, drop] = sevRank(f.severity) < sevRank(cur.severity) || (f.severity === cur.severity && (f.confidence ?? 0) > (cur.confidence ?? 0)) ? [f, cur] : [cur, f];
      keep.evidence = [...new Set([...keep.evidence, ...drop.evidence])];
      keep.sourceFiles = [...new Set([...keep.sourceFiles, ...drop.sourceFiles])];
      const reporters = new Set([keep.reportedBy, drop.reportedBy].join(',').split(','));
      keep.reportedBy = [...reporters].filter(Boolean).join(',');
      byFp.set(f.fingerprint, keep);
    }
  }

  for (const [fp, v] of verdicts) if (!byFp.has(fp)) byFp.set(fp, v); // something only the verifier saw: a finding of its own

  // Previous human/agent decisions (status, verification, classification) survive re-consolidation.
  const out = [...byFp.values()]
    .sort((a, b) => sevRank(a.severity) - sevRank(b.severity) || a.fingerprint.localeCompare(b.fingerprint))
    .map((f) => {
      const old = statusByFp.get(f.fingerprint);
      if (old) Object.assign(f, { status: old.status, verification: old.verification, verifiedBy: old.verifiedBy, classification: CLASSES.includes(old.classification) ? old.classification : f.classification, duplicates: old.duplicates?.length ? old.duplicates : f.duplicates });
      const v = verdicts.get(f.fingerprint);
      if (v && v !== f) { for (const k of VERDICT) if (v[k] != null) f[k] = v[k]; f.evidence = [...new Set([...(f.evidence ?? []), ...(v.evidence ?? [])])]; }
      const rc = reclass.get(f.fingerprint);
      if (rc) Object.assign(f, { classification: rc.classification, duplicates: [...new Set([...(f.duplicates ?? []), ...(rc.duplicates ?? [])])], verifiedBy: rc.verifiedBy });
      f.id = idByFp.get(f.fingerprint) ?? `DEF-${String(++next).padStart(4, '0')}`;
      return redact(f);
    });
  writeJson(join(runDir, 'findings.json'), out);
  return out;
}

// Findings that count toward gates / open totals.
export const isOpen = (f) => f.status === 'OPEN' && !['FALSE_POSITIVE', 'DUPLICATE'].includes(f.classification);
