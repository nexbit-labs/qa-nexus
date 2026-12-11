import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planTasks, PROFILES } from '../../orchestrator/router.mjs';
import { BUILTIN, resolveProfile, detectCapabilities, applyProfile, validateProfile } from '../../orchestrator/profiles.mjs';
import { evaluateGate } from '../../orchestrator/gate.mjs';

const WEB = { platforms: ['web', 'api'], baseUrl: 'http://localhost:3000' };
const ids = (t, kind) => t.filter((x) => x.kind === kind).map((x) => x.id.replace('agent.', ''));
const live = (t) => t.filter((x) => x.status !== 'SKIPPED').map((x) => x.id);
const OPT = ['qa-31-test-intelligence-engineer', 'qa-32-change-impact-analyst', 'qa-33-requirements-analyst', 'qa-34-test-data-engineer', 'qa-35-root-cause-analyst', 'qa-36-ai-llm-qa-engineer', 'qa-37-localization-qa-engineer', 'qa-38-flaky-test-analyst'];

test('smoke: crawl + static security, no agents', () => {
  const t = planTasks('smoke', { ...WEB, capabilities: ['llm', 'git', 'i18n'] });
  assert.deepEqual(ids(t, 'adapter'), ['web.crawl', 'security.static']);
  assert.deepEqual(ids(t, 'agent'), []);
});
test('quick: old adapter set, derived agents, no optional agents without capability', () => {
  const t = planTasks('quick', WEB);
  assert.deepEqual(ids(t, 'adapter'), ['web.crawl', 'api.contract', 'security.static']);
  assert.ok(ids(t, 'agent').includes('qa-14-api-tester'));
  assert.ok(!ids(t, 'agent').some((a) => OPT.includes(a)));
});
test('standard adds spelling + lighthouse + auth UX', () => {
  const t = planTasks('standard', WEB);
  assert.deepEqual(ids(t, 'adapter'), ['web.crawl', 'content.spell', 'web.authux', 'api.contract', 'security.static', 'performance.lighthouse', 'api.schemathesis', 'content.i18n']);
  assert.ok(ids(t, 'agent').includes('qa-24-performance-tester') && ids(t, 'agent').includes('qa-12-content-grammar-reviewer'));
});
test('standard: capability-gated agents appear only with their capability (per agent descriptions)', () => {
  const none = ids(planTasks('standard', WEB), 'agent');
  for (const a of OPT) assert.ok(!none.includes(a), a);
  const want = { tests: 'qa-31-test-intelligence-engineer', specs: 'qa-33-requirements-analyst', llm: 'qa-36-ai-llm-qa-engineer', i18n: 'qa-37-localization-qa-engineer', history: 'qa-38-flaky-test-analyst' };
  for (const [cap, agent] of Object.entries(want)) assert.ok(ids(planTasks('standard', { ...WEB, capabilities: [cap] }), 'agent').includes(agent), cap);
  assert.ok(ids(planTasks('standard', { ...WEB, config: { roles: ['admin'] } }), 'agent').includes('qa-34-test-data-engineer'));
  const git = ids(planTasks('standard', { ...WEB, capabilities: ['git'] }), 'agent');
  assert.ok(!git.includes('qa-32-change-impact-analyst'), 'qa-32 is for diff only');
  assert.ok(ids(planTasks('diff', WEB), 'agent').includes('qa-32-change-impact-analyst'));
  assert.ok(!ids(planTasks('standard', { ...WEB, capabilities: ['llm', 'i18n', 'history'] }), 'agent').includes('qa-35-root-cause-analyst'));
});
test('api.schemathesis: needs an OpenAPI spec (standard, security, deep)', () => {
  for (const p of ['standard', 'security', 'deep']) {
    assert.equal(planTasks(p, WEB).find((x) => x.id === 'api.schemathesis').status, 'SKIPPED', p);
    assert.equal(planTasks(p, { ...WEB, capabilities: ['openapi'] }).find((x) => x.id === 'api.schemathesis').status, 'PENDING', p);
  }
  assert.match(planTasks('deep', WEB).find((x) => x.id === 'api.schemathesis').blocker, /OpenAPI/);
  assert.equal(planTasks('deep', { ...WEB, config: { schemathesis: { spec: 'x.json' } } }).find((x) => x.id === 'api.schemathesis').status, 'PENDING');
  assert.ok(!ids(planTasks('quick', { ...WEB, capabilities: ['openapi'] }), 'adapter').includes('api.schemathesis'));
});
test('ai.promptfoo: deep/enterprise only, with promptfooconfig or LLM deps', () => {
  assert.equal(planTasks('deep', WEB).find((x) => x.id === 'ai.promptfoo').status, 'SKIPPED');
  for (const c of ['promptfoo', 'llm']) assert.equal(planTasks('enterprise', { ...WEB, capabilities: [c] }).find((x) => x.id === 'ai.promptfoo').status, 'PENDING', c);
  assert.ok(!ids(planTasks('standard', { ...WEB, capabilities: ['llm'] }), 'adapter').includes('ai.promptfoo'));
});
test('content.i18n: standard and above, with locale files', () => {
  assert.equal(planTasks('standard', WEB).find((x) => x.id === 'content.i18n').status, 'SKIPPED');
  for (const p of ['standard', 'deep', 'enterprise']) assert.equal(planTasks(p, { ...WEB, capabilities: ['i18n'] }).find((x) => x.id === 'content.i18n').status, 'PENDING', p);
  assert.ok(!ids(planTasks('quick', { ...WEB, capabilities: ['i18n'] }), 'adapter').includes('content.i18n'));
});
test('data.faker: deep/enterprise, or any profile with config.testData', () => {
  for (const p of ['deep', 'enterprise']) assert.equal(planTasks(p, WEB).find((x) => x.id === 'data.faker').status, 'PENDING', p);
  assert.ok(!ids(planTasks('quick', WEB), 'adapter').includes('data.faker'));
  assert.ok(ids(planTasks('quick', { ...WEB, config: { testData: {} } }), 'adapter').includes('data.faker'));
});
test('deep: every adapter and all 8 optional agents; load test off by profile', () => {
  const t = planTasks('deep', { ...WEB, config: { allowLoadTest: true } });
  assert.equal(ids(t, 'adapter').length, PROFILES.deep.length);
  for (const a of OPT) assert.ok(ids(t, 'agent').includes(a), a);
  assert.equal(applyProfile(BUILTIN.deep, { allowLoadTest: true }).allowLoadTest, false);
});
test('full is an alias of deep, ui of visual', () => {
  assert.deepEqual(planTasks('full', WEB).map((x) => x.id), planTasks('deep', WEB).map((x) => x.id));
  assert.deepEqual(planTasks('ui', WEB).map((x) => x.id), planTasks('visual', WEB).map((x) => x.id));
});
test('enterprise: deep tasks, stricter gate and coverage', () => {
  const t = planTasks('enterprise', WEB);
  assert.deepEqual(t.map((x) => x.id), planTasks('deep', WEB).map((x) => x.id));
  const cfg = applyProfile(BUILTIN.enterprise, { gate: { maxOpenS0: 5 }, budgets: {} });
  assert.equal(cfg.gate.maxOpenS0, 0);
  assert.equal(cfg.gate.minCoveragePct, 80);
  assert.equal(cfg.budgets.maxRunTokens, 1_500_000);
});
test('diff: only impacted adapters, scoped to affected items; security.static always', () => {
  const impact = { order: [{ task: 'api.contract', priority: 70, items: ['API-001'] }] };
  const t = planTasks('diff', { ...WEB, impact });
  assert.deepEqual(ids(t, 'adapter'), ['api.contract', 'security.static']);
  assert.deepEqual(t.find((x) => x.id === 'api.contract').items, ['API-001']);
  // web item pulls its crawl dependency in
  const w = planTasks('diff', { ...WEB, impact: { order: [{ task: 'web.visual', priority: 50, items: ['R1'] }] } });
  assert.deepEqual(ids(w, 'adapter'), ['web.crawl', 'web.visual', 'security.static']);
});
test('security: static only, derived agents (qa-16, qa-19)', () => {
  const t = planTasks('security', WEB);
  assert.deepEqual(ids(t, 'adapter'), ['security.static', 'api.schemathesis']);
  assert.deepEqual(ids(t, 'agent').filter((a) => /^qa-\d\d/.test(a) && a < 'qa-30'), ['qa-16-security-tester', 'qa-19-code-quality-reviewer']);
});
test('visual: ui adapters', () => {
  assert.deepEqual(ids(planTasks('visual', WEB), 'adapter'), ['web.crawl', 'content.spell', 'web.visual', 'web.matrix', 'ux.friction', 'web.location', 'web.states']);
});
test('mobile: maestro; android agent only when android detected', () => {
  const a = planTasks('mobile', { platforms: ['android'], agents: true });
  assert.deepEqual(ids(a, 'adapter'), ['mobile.maestro']);
  assert.ok(live(a).includes('agent.qa-20-android-tester'));
  assert.ok(!live(planTasks('mobile', { platforms: ['ios'], agents: true })).includes('agent.qa-20-android-tester'));
});
test('perf: k6 needs config AND local host; profile safety lifts the ceiling', () => {
  const cfg = applyProfile(BUILTIN.perf, { allowLoadTest: true });
  assert.equal(cfg.allowLoadTest, true);
  assert.equal(planTasks('perf', { ...WEB, config: cfg }).find((x) => x.id === 'performance.k6').status, 'PENDING');
  assert.equal(planTasks('perf', { ...WEB, config: { allowLoadTest: false } }).find((x) => x.id === 'performance.k6').status, 'SKIPPED');
});
test('custom profile from config.profiles, extends built-in; invalid is rejected', () => {
  const config = { profiles: { nightly: { extends: 'quick', adapters: ['web.crawl', 'content.spell'], agents: 'none', safety: { mutations: false }, coverage: { minItemsPct: 25 } } } };
  const t = planTasks('nightly', { ...WEB, config });
  assert.deepEqual(ids(t, 'adapter'), ['web.crawl', 'content.spell']);
  assert.equal(resolveProfile('nightly', config).def.coverage.minItemsPct, 25);
  assert.throws(() => planTasks('bad', { config: { profiles: { bad: { adapters: 'web.crawl' } } } }), /invalid/);
  assert.throws(() => planTasks('bad2', { config: { profiles: { bad2: { adapters: ['nope.x'] } } } }), /unknown adapter/);
  assert.throws(() => planTasks('nope', {}), /unknown profile/);
});
test('safety defaults are all false except perf.loadTest; every builtin validates', () => {
  for (const [n, d] of Object.entries(BUILTIN)) {
    assert.deepEqual(validateProfile(d), [], n);
    assert.equal(d.safety.mutations, false); assert.equal(d.safety.activeSecurity, false);
    assert.equal(d.safety.loadTest, n === 'perf');
  }
});
test('detectCapabilities: llm deps, locale files, git', () => {
  const d = mkdtempSync(join(tmpdir(), 'qan-cap-'));
  assert.deepEqual(detectCapabilities(d), []);
  writeFileSync(join(d, 'package.json'), '{"dependencies":{"openai":"4"}}');
  mkdirSync(join(d, 'locales')); writeFileSync(join(d, 'locales/en.json'), '{}');
  assert.deepEqual(detectCapabilities(d), ['i18n', 'llm']);
  writeFileSync(join(d, 'openapi.json'), '{}'); writeFileSync(join(d, 'promptfooconfig.yaml'), '');
  assert.deepEqual(detectCapabilities(d), ['i18n', 'llm', 'openapi', 'promptfoo', 'specs']);
});
test('gate: minCoveragePct fails below the profile expectation', () => {
  const d = mkdtempSync(join(tmpdir(), 'qan-gate-'));
  writeFileSync(join(d, 'inventory.json'), JSON.stringify({ items: [{ id: 'R1', type: 'route' }, { id: 'R2', type: 'route' }], confidence: 1 }));
  const g = evaluateGate(d, { gate: { minCoveragePct: 50 } });
  assert.equal(g.checks.find((c) => c.name === 'item coverage %').pass, false);
});
