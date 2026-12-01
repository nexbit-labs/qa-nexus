import test from 'node:test';
import assert from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeJson } from '../../orchestrator/state.mjs';
import { evaluateGate } from '../../orchestrator/gate.mjs';

const run = (tests, findings = [], cfg = { gate: { maxOpenS0: 0 } }) => {
  const d = mkdtempSync(join(tmpdir(), 'gate-'));
  writeJson(join(d, 'results', 'x.json'), { adapter: 'x', status: 'PASSED', tests, findings: [] });
  writeJson(join(d, 'findings.json'), findings);
  return evaluateGate(d, cfg).status;
};
const ok = [{ id: 't', status: 'PASSED' }];

test('gate verdicts', () => {
  assert.equal(run([]), 'INSUFFICIENT EVIDENCE');
  assert.equal(run(ok), 'READY');
  assert.equal(run(ok, [{ severity: 'S2', status: 'OPEN', classification: 'CONFIRMED_DEFECT' }]), 'CONDITIONALLY READY');
  assert.equal(run(ok, [{ severity: 'S0', status: 'OPEN', classification: 'CONFIRMED_DEFECT' }]), 'NOT READY');
  assert.equal(run(ok, [], { gate: { requireBuild: true } }), 'INSUFFICIENT EVIDENCE');
});
