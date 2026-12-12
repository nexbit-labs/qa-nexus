import test from 'node:test';
import assert from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeJson } from '../../orchestrator/state.mjs';
import { consolidate, isOpen } from '../../orchestrator/defects.mjs';

test('verifier DUPLICATE applies regardless of file order; bad enums downgraded', () => {
  const d = mkdtempSync(join(tmpdir(), 'rc-'));
  const orig = { title: 'Signup accepts junk', category: 'api', route: '/api/signup', severity: 'S2', classification: 'CONFIRMED_DEFECT', fingerprint: 'fpA' };
  writeJson(join(d, 'results', 'agent.qa-30.json'), { adapter: 'agent.qa-30', findings: [{ ...orig, classification: 'DUPLICATE', duplicates: ['fpB'] }] });
  writeJson(join(d, 'results', 'z.json'), { adapter: 'z', findings: [orig, { title: 'x', category: 'ui', severity: 'S9', classification: 'wrong output' }] });
  const out = consolidate(d);
  const a = out.find((f) => f.fingerprint === 'fpA');
  assert.equal(a.classification, 'DUPLICATE');
  assert.deepEqual(a.duplicates, ['fpB']);
  assert.equal(isOpen(a), false);
  const x = out.find((f) => f.title === 'x');
  assert.equal(x.classification, 'SUSPECTED_DEFECT');
  assert.equal(x.severity, 'S3');
  assert.equal(consolidate(d).find((f) => f.fingerprint === 'fpA').classification, 'DUPLICATE'); // stable on rerun
});

test('verifier verdict wins: severity can go down, verification and classification land, category stays, evidence merges', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qan-verdict-'));
  const base = { category: 'accessibility', route: '/', title: 'axe: label', severity: 'S1', confidence: 0.9, evidence: ['e/a.png'], classification: 'SUSPECTED_DEFECT' };
  writeJson(join(dir, 'results/web.crawl.json'), { adapter: 'web.crawl', tests: [], findings: [base] });
  const first = consolidate(dir); // findings.json now holds UNVERIFIED: an earlier decision must not mask the verdict
  assert.equal(first[0].verification, 'UNVERIFIED');
  const fp = first[0].fingerprint;
  writeJson(join(dir, 'results/agent.qa-30-defect-verifier.json'), { adapter: 'agent.qa-30', tests: [], findings: [
    { ...base, category: 'regression', fingerprint: fp, severity: 'S2', classification: 'CONFIRMED_DEFECT', verification: 'VERIFIED', verifiedBy: 'qa-30', evidence: ['e/repro.json'] },
    { category: 'security', route: '/api/x', title: 'new thing', severity: 'S2', verification: 'VERIFIED' }] });
  const out = consolidate(dir), f = out.find((x) => x.fingerprint === fp);
  assert.deepEqual([f.severity, f.classification, f.verification, f.verifiedBy, f.category, f.id], ['S2', 'CONFIRMED_DEFECT', 'VERIFIED', 'qa-30', 'accessibility', first[0].id]);
  assert.deepEqual(f.evidence, ['e/a.png', 'e/repro.json']);
  assert.ok(out.some((x) => x.title === 'new thing' && x.reportedBy === 'agent.qa-30'));
  assert.equal(consolidate(dir).find((x) => x.fingerprint === fp).verification, 'VERIFIED', 'stable on re-consolidation');
});

