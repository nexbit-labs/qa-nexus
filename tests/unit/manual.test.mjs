import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { consolidate } from '../../orchestrator/defects.mjs';
import { computeCoverage } from '../../orchestrator/coverage.mjs';
import { evaluateGate } from '../../orchestrator/gate.mjs';
import { traceability } from '../../orchestrator/intel/traceability.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

test('manual mode: checklist from cases, pass/fail/blocked with note + screenshot; failures -> findings; coverage, gate and RTM see the results', (t) => {
  const target = mkdtempSync(join(tmpdir(), 'qa-manual-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  const cli = (...a) => spawnSync(process.execPath, [join(ROOT, 'bin/qa-nexus.mjs'), ...a, '--target', target], { encoding: 'utf8', env: { ...process.env, CI: '1' } });
  assert.equal(cli('init').status, 0);
  assert.equal(cli('plan', '--profile', 'smoke').status, 0);
  const runDir = join(target, '.qa-nexus', 'runs', readdirSync(join(target, '.qa-nexus', 'runs')).sort().at(-1));
  assert.match(cli('manual', 'start').stderr, /no test cases: qa-nexus requirements add/);
  assert.equal(cli('requirements', 'add', join(ROOT, 'examples/requirements/fixture-shop-prd.pdf')).status, 0);

  const start = cli('manual', 'start', '--filter', 'FR-1');
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /^2 case\(s\)/);
  assert.equal(cli('manual', 'start').status, 0); // widen to all cases, keeps results
  assert.match(cli('manual', 'next').stdout, /^TC-FR-1-01 .*\n.*Preconditions/);

  const shot = join(target, 'shot.png'); writeFileSync(shot, PNG);
  assert.equal(cli('manual', 'record', 'TC-FR-1-01', 'pass').status, 0);
  const fail = cli('manual', 'record', 'TC-FR-2-03', 'fail', '--note', 'Server accepted "not-an-email"; token=abcd1234secret', '--screenshot', shot, '--severity', 'S2');
  assert.equal(fail.status, 0, fail.stderr);
  assert.match(cli('manual', 'record', 'TC-FR-4-01', 'blocked').stderr, /blocked needs --note/);
  assert.equal(cli('manual', 'record', 'TC-FR-4-01', 'blocked', '--note', 'About page down on staging').status, 0);
  assert.match(cli('manual', 'record', 'TC-NOPE', 'pass').stderr, /unknown case/);
  assert.match(cli('manual', 'record', 'TC-FR-1-02', 'pass', '--screenshot', join(target, 'x.txt')).stderr, /screenshot not found/);
  assert.deepEqual(JSON.parse(cli('manual', 'status', '--json').stdout).progress, { total: 15, pass: 1, fail: 1, blocked: 2, 'not run': 11 }); // NFR-1's clarify case starts blocked

  assert.ok(existsSync(join(runDir, 'evidence', 'manual', 'TC-FR-2-03-1.png')));
  const res = JSON.parse(readFileSync(join(runDir, 'results', 'manual.json'), 'utf8'));
  assert.equal(res.status, 'FAILED');
  assert.ok(!JSON.stringify(res).includes('abcd1234secret'), 'note redacted');

  const findings = consolidate(runDir);
  const f = findings.find((x) => x.reportedBy === 'manual');
  assert.deepEqual([f.severity, f.classification, f.feature, f.evidence[0]], ['S2', 'CONFIRMED_DEFECT', 'FR-2', 'evidence/manual/TC-FR-2-03-1.png']);
  assert.ok(f.steps.length >= 2 && /Rejected/.test(f.expected));

  const cov = computeCoverage(runDir);
  assert.equal(cov.byType.case.total, 15);
  assert.deepEqual([cov.byType.case.tested, cov.byType.case.passed, cov.byType.case.failed], [2, 1, 1]);
  assert.equal(cov.byCategory.manual.NOT_TESTED, 11);

  const gate = evaluateGate(runDir, { gate: { maxOpenS0: 0, minCoveragePct: 50 } });
  assert.ok(gate.checks.some((c) => c.name === 'item coverage %' && !c.pass), 'unrun manual cases hold coverage down');
  assert.notEqual(gate.status, 'READY');

  const by = Object.fromEntries(traceability({ target, runDir, write: false }).requirements.map((r) => [r.id, r]));
  assert.equal(by['FR-1'].cases.find((c) => c.id === 'TC-FR-1-01').result, 'PASSED');
  assert.equal(by['FR-2'].cases.find((c) => c.id === 'TC-FR-2-03').result, 'FAILED');
  assert.equal(by['FR-2'].rtm, 'partial');
});
