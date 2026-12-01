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
