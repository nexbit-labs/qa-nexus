import { join, resolve } from 'node:path';
import { readJson, writeJson } from './state.mjs';
import { readResults, isOpen } from './defects.mjs';
import { computeCoverage } from './coverage.mjs';

/**
 * Release gate from config.gate. No evidence = not passed: a required check with no results fails with a reason,
 * it is never assumed green. Vacuous checks (nothing to check) pass with a note.
 */
export function evaluateGate(runDir, config) {
  const g = config.gate ?? {};
  const findings = readJson(join(runDir, 'findings.json'), []).filter(isOpen);
  const inv = readJson(join(runDir, 'inventory.json'), { items: [], confidence: 0 });
  const tests = readResults(runDir).flatMap((r) => r.tests ?? []);
  const journeys = config.criticalJourneys ?? [];
  const checks = [];
  const check = (name, pass, actual, limit, note = '') => checks.push({ name, pass, actual, limit, note });
  const count = (fn) => findings.filter(fn).length;
  const inJourney = (f) => journeys.some((j) => [f.feature, f.route].includes(typeof j === 'string' ? j : j.name ?? j.route));

  if (g.maxOpenS0 != null) check('open S0 findings', count((f) => f.severity === 'S0') <= g.maxOpenS0, count((f) => f.severity === 'S0'), g.maxOpenS0);
  if (g.maxOpenS1Security != null) {
    const n = count((f) => f.severity === 'S1' && ['security', 'auth'].includes(f.category));
    check('open S1 security/auth findings', n <= g.maxOpenS1Security, n, g.maxOpenS1Security);
  }
  if (g.maxOpenS1CriticalFlow != null) {
    const n = count((f) => f.severity === 'S1' && inJourney(f));
    check('open S1 findings on critical journeys', n <= g.maxOpenS1CriticalFlow, n, g.maxOpenS1CriticalFlow, journeys.length ? '' : 'no critical journeys configured');
  }
  if (g.maxCriticalVulns != null) {
    const n = count((f) => f.category === 'security' && f.severity === 'S0');
    check('critical vulnerabilities', n <= g.maxCriticalVulns, n, g.maxCriticalVulns);
  }
  if (g.requireCriticalJourneys) {
    const missing = journeys.map((j) => (typeof j === 'string' ? j : j.name)).filter((name) =>
      !tests.some((t) => t.category === 'journey' && t.status === 'PASSED' && (t.itemId === name || t.id.includes(name))));
    check('critical journeys passed', missing.length === 0, missing.length ? `missing/failed: ${missing.join(', ')}` : 'all passed', 'all', journeys.length ? '' : 'no critical journeys configured');
  }
  if (g.requireBuild) {
    const b = tests.filter((t) => t.category === 'build' && (t.status === 'PASSED' || t.status === 'FAILED')); // NOT_TESTED/SKIPPED are not evidence either way
    check('build passes', b.length > 0 && b.every((t) => t.status === 'PASSED'), b.length ? b.map((t) => t.status).join(',') : 'no build result', 'PASSED', b.length ? '' : 'not verified');
  }
  if (g.requireApiContracts) {
    const hasApi = inv.items.some((i) => i.type === 'api');
    const a = tests.filter((t) => t.category === 'api');
    const failed = a.filter((t) => t.status === 'FAILED').length;
    check('API contracts', !hasApi || (a.length > 0 && failed === 0), hasApi ? (a.length ? `${failed} failed of ${a.length}` : 'no api results') : 'no APIs discovered', '0 failed', hasApi && !a.length ? 'not verified' : '');
  }
  if (g.minCoveragePct != null) {
    const pct = computeCoverage(runDir).items.pct;
    check('item coverage %', pct >= g.minCoveragePct, pct, g.minCoveragePct);
  }
  // Recurring S0/S1: an open S0/S1 whose fingerprint the history ledger saw fixed and reappear (or a REGRESSION finding). On by default once history exists.
  const ledger = readJson(join(resolve(runDir, '..', '..'), 'history', 'ledger.json'), null);
  if (g.noRecurringS0S1 !== false && ledger) {
    const n = count((f) => ['S0', 'S1'].includes(f.severity) && (f.category === 'regression' || ledger[f.fingerprint]?.recurrences > 0));
    check('recurring S0/S1 findings', n === 0, n, 0);
  }
  if (g.minDiscoveryConfidence != null) check('discovery confidence', (inv.confidence ?? 0) >= g.minDiscoveryConfidence, inv.confidence ?? 0, g.minDiscoveryConfidence);

  // READY / CONDITIONALLY READY / NOT READY / INSUFFICIENT EVIDENCE. A real failure beats missing evidence.
  const failed = checks.filter((c) => !c.pass);
  const real = failed.filter((c) => c.note !== 'not verified' && c.name !== 'discovery confidence');
  const executed = tests.some((t) => t.status === 'PASSED' || t.status === 'FAILED');
  const blocked = readResults(runDir).filter((r) => r.status === 'BLOCKED');
  const openS2 = findings.some((f) => f.severity === 'S2');
  let status;
  if (real.length) status = 'NOT READY';
  else if (failed.length || !executed) status = 'INSUFFICIENT EVIDENCE';
  else if (blocked.length || openS2) status = 'CONDITIONALLY READY';
  else status = 'READY';
  const reasons = failed.map((c) => `${c.name}: ${c.actual} (limit ${c.limit})${c.note ? ' - ' + c.note : ''}`);
  if (!executed) reasons.push('no tests executed');
  if (status === 'CONDITIONALLY READY') reasons.push(...blocked.map((r) => `blocked: ${r.adapter} (${r.blocker})`), ...(openS2 ? ['open S2 finding(s)'] : []));
  if (status === 'READY') reasons.push('all gate checks passed');
  const gate = { pass: status === 'READY' || status === 'CONDITIONALLY READY', status, reasons, evaluatedAt: new Date().toISOString(), checks };
  writeJson(join(runDir, 'gate.json'), gate);
  return gate;
}
