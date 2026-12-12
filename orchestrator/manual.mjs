// Manual testing mode: a checklist from the requirement test cases (`qa-nexus requirements add`), one result per case
// (pass / fail / blocked / skip + note + screenshot), written as results/manual.json in the adapter result format:
// each case is a `case` inventory item (coverage counts run vs not run), each result a test whose itemId is the case id
// (the RTM picks it up), each failure a finding (consolidation -> findings.json -> gate).
import { existsSync, copyFileSync, mkdirSync, statSync, readdirSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { readJson, writeJson } from './state.mjs';
import { redact } from './redact.mjs';
import { loadCases } from './requirements/index.mjs';

const RESULT = { pass: 'PASSED', fail: 'FAILED', blocked: 'BLOCKED', skip: 'SKIPPED' };
const SEV = { P0: 'S1', P1: 'S2', P2: 'S3', P3: 'S4' };
const IMG = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const sessionFile = (runDir) => join(runDir, 'manual', 'session.json');
export const loadSession = (runDir) => readJson(sessionFile(runDir), null);

/** Checklist for this run from the stored cases; filter matches case id, requirement id, type or priority. Keeps earlier results. */
export function startSession(target, runDir, { filter } = {}) {
  const cases = loadCases(target).filter((c) => !filter || [c.id, c.reqId, c.type, c.priority].some((v) => String(v).toLowerCase() === String(filter).toLowerCase() || String(v).startsWith(filter)));
  if (!cases.length) throw new Error(filter ? `no test cases match "${filter}"` : 'no test cases: qa-nexus requirements add <file|url> first');
  const old = loadSession(runDir), prev = new Map((old?.cases ?? []).map((c) => [c.id, c]));
  const s = { startedAt: old?.startedAt ?? new Date().toISOString(), updatedAt: new Date().toISOString(), filter: filter ?? null,
    cases: cases.map((c) => ({ ...c, result: prev.get(c.id)?.result ?? (c.status === 'BLOCKED' ? 'blocked' : null), note: prev.get(c.id)?.note ?? (c.status === 'BLOCKED' ? c.blocker ?? '' : ''), evidence: prev.get(c.id)?.evidence ?? [], severity: prev.get(c.id)?.severity ?? null, at: prev.get(c.id)?.at ?? null })) };
  writeJson(sessionFile(runDir), s);
  writeResults(runDir, s);
  return s;
}

/** Record one case. fail and blocked need a note; a screenshot is copied into evidence/manual/. */
export function recordResult(runDir, caseId, result, { note = '', screenshot, severity } = {}) {
  const s = loadSession(runDir);
  if (!s) throw new Error('no manual session in this run: qa-nexus manual start');
  const c = s.cases.find((x) => x.id === caseId);
  if (!c) throw new Error(`unknown case ${caseId} (qa-nexus manual status lists them)`);
  if (!RESULT[result]) throw new Error(`result must be one of ${Object.keys(RESULT).join('|')}`);
  if (['fail', 'blocked'].includes(result) && !String(note).trim()) throw new Error(`${result} needs --note: what happened (fail) or what stops the test (blocked)`);
  if (severity && !/^S[0-4]$/.test(severity)) throw new Error('severity must be S0..S4');
  if (screenshot) {
    const src = resolve(screenshot), ext = extname(src).toLowerCase();
    if (!existsSync(src)) throw new Error(`screenshot not found: ${screenshot}`);
    if (!IMG.has(ext)) throw new Error(`screenshot must be ${[...IMG].join(' ')}`);
    if (statSync(src).size > 10 << 20) throw new Error('screenshot larger than 10 MB');
    const dir = join(runDir, 'evidence', 'manual'); mkdirSync(dir, { recursive: true });
    const name = `${caseId}-${readdirSync(dir).filter((f) => f.startsWith(caseId + '-')).length + 1}${ext}`;
    copyFileSync(src, join(dir, name));
    c.evidence = [...c.evidence, `evidence/manual/${name}`];
  }
  Object.assign(c, { result, note: redact(String(note)), severity: severity ?? c.severity, at: new Date().toISOString() });
  s.updatedAt = c.at;
  writeJson(sessionFile(runDir), s);
  writeResults(runDir, s);
  return c;
}

export const progress = (s) => s.cases.reduce((a, c) => ({ ...a, [c.result ?? 'not run']: (a[c.result ?? 'not run'] ?? 0) + 1 }), { total: s.cases.length });

function writeResults(runDir, s) {
  const tests = s.cases.map((c) => ({ id: `manual.${c.id}`, itemId: c.id, category: 'manual', status: c.result ? RESULT[c.result] : 'NOT_TESTED', durationMs: 0, interaction: !!c.result && ['pass', 'fail'].includes(c.result), message: c.result ? c.note || c.result : 'not run yet', evidence: c.evidence }));
  const findings = s.cases.filter((c) => c.result === 'fail').map((c) => ({
    id: null, title: `Manual test failed: ${c.title}`.slice(0, 200), description: `${c.reqId}: ${c.expected}`, category: 'functional', classification: 'CONFIRMED_DEFECT',
    severity: c.severity ?? SEV[c.priority] ?? 'S3', priority: c.priority ?? 'P2', confidence: 0.8, verification: 'UNVERIFIED', route: null, feature: c.reqId, platform: 'web', role: null,
    preconditions: c.preconditions, steps: c.steps, expected: c.expected, actual: c.note, evidence: c.evidence, sourceFiles: [], rootCause: null, impact: null, remediation: null,
    reportedBy: 'manual', verifiedBy: null, duplicates: [], status: 'OPEN',
  }));
  const p = progress(s);
  writeJson(join(runDir, 'results', 'manual.json'), {
    adapter: 'manual', tool: 'qa-nexus manual', toolVersion: null, status: findings.length ? 'FAILED' : p['not run'] ? 'SKIPPED' : 'PASSED', blocker: p['not run'] ? `${p['not run']} of ${p.total} case(s) not run yet` : null,
    startedAt: s.startedAt, durationMs: 0, tests, findings,
    meta: { inventory: s.cases.map((c) => ({ id: c.id, type: 'case', name: c.title, source: c.reqId, meta: { type: c.type, priority: c.priority } })), progress: p },
  });
}

const USAGE = 'usage: qa-nexus manual start [--filter REQ|TC|type|priority] | status | record <case-id> pass|fail|blocked|skip [--note TEXT] [--screenshot FILE] [--severity S0-S4] | next';

export default function manualCommands({ target, opt, rest, out, die, currentRun }) {
  return {
    async manual() {
      const sub = rest[0], dir = currentRun();
      try {
        if (sub === 'start') { const s = startSession(target, dir, { filter: opt.filter }); return out(`${s.cases.length} case(s) in the checklist (${JSON.stringify(progress(s))}). Next: qa-nexus manual next`, s); }
        const s = loadSession(dir);
        if (!s) die('no manual session in this run: qa-nexus manual start');
        if (sub === 'status') return out(s.cases.map((c) => `${(c.result ?? '-').padEnd(8)} ${c.id.padEnd(16)} ${c.priority} ${c.type.padEnd(9)} ${c.title.slice(0, 80)}${c.note ? `  (${c.note.slice(0, 60)})` : ''}`).concat(JSON.stringify(progress(s))).join('\n'), { progress: progress(s), cases: s.cases });
        if (sub === 'next') {
          const c = s.cases.find((x) => !x.result);
          if (!c) return out(`all ${s.cases.length} case(s) recorded: ${JSON.stringify(progress(s))}. Run qa-nexus resume to update findings, coverage and the gate.`, null);
          return out([`${c.id} (${c.reqId}, ${c.type}, ${c.priority}): ${c.title}`, `Preconditions: ${c.preconditions}`, ...c.steps.map((x, i) => `  ${i + 1}. ${x}`), `Test data: ${c.data}`, `Expected: ${c.expected}`,
            `Record: qa-nexus manual record ${c.id} pass|fail|blocked|skip [--note "..."] [--screenshot file.png]`].join('\n'), c);
        }
        if (sub === 'record') {
          if (!rest[1] || !rest[2]) die(USAGE);
          const c = recordResult(dir, rest[1], rest[2], { note: opt.note, screenshot: opt.screenshot, severity: opt.severity });
          return out(`${c.id}: ${c.result}${c.evidence.length ? ` (${c.evidence.at(-1)})` : ''}. ${JSON.stringify(progress(loadSession(dir)))}`, c);
        }
      } catch (e) { die(e.message); }
      die(USAGE);
    },
  };
}
