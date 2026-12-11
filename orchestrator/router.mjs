// Profile -> task graph. Adapter id `<area>.<name>` runs `node adapters/<area>/<name>.mjs` and writes results/<id>.json.
// A missing adapter file is recorded BLOCKED at run time, never faked.
import { BUILTIN, ALIASES, OPTIONAL_AGENTS, resolveProfile } from './profiles.mjs';

const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return null; } };

// when(ctx) -> null to run, or a SKIPPED reason.
const ADAPTERS = {
  'web.auth': { platforms: ['web'], needsUrl: true, when: (c) => (c.config.roles?.length ? null : 'no roles configured (config.roles)') },
  'web.crawl': { platforms: ['web'], needsUrl: true },
  'content.spell': { platforms: ['web'], deps: ['web.crawl'] },
  'web.visual': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.matrix': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.interact': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'ux.friction': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.forms': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.location': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.authux': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.states': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.rbac': { platforms: ['web'], needsUrl: true, deps: ['web.auth'], when: (c) => (c.config.roles?.length && c.config.rbac ? null : 'needs config.roles and config.rbac') },
  'web.gen-regression': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.run-regression': { platforms: ['web'], needsUrl: true, deps: ['web.gen-regression'] },
  'api.contract': { platforms: ['api', 'web'] },
  'security.static': {},
  'performance.lighthouse': { platforms: ['web'], needsUrl: true },
  'performance.k6': { needsUrl: true, when: (c) => (c.config.allowLoadTest && LOCAL.has(hostOf(c.baseUrl)) ? null : 'load test needs config.allowLoadTest, a profile that allows it (perf) and a local host') },
  // Capability-routed (adapters/<area>/<name>.mjs from main): SKIPPED with a reason when the target lacks the input.
  'api.schemathesis': { platforms: ['api', 'web'], needsUrl: true, when: (c) => (c.caps.has('openapi') || c.config.schemathesis?.spec || c.config.openapi || c.config.apiUrl ? null : 'no OpenAPI spec found (openapi.json/yaml, swagger.json or config.schemathesis.spec)') },
  'ai.promptfoo': { when: (c) => (c.caps.has('promptfoo') || c.caps.has('llm') || c.config.ai?.config ? null : 'no promptfooconfig and no LLM SDK dependency detected') },
  'content.i18n': { when: (c) => (c.caps.has('i18n') ? null : 'no locale files or i18n library detected') },
  'data.faker': {},
  'mobile.maestro': { platforms: ['android', 'ios'] },
};

// Profiles live in profiles.mjs (data). PROFILES = name -> adapter ids, kept for callers that list profiles.
export const PROFILES = Object.fromEntries(Object.keys({ ...BUILTIN, ...ALIASES }).map((n) => { const a = resolveProfile(n).def.adapters; return [n, a === '*' ? Object.keys(ADAPTERS) : a]; }));

// Claude agents (agents/<name>.md). They read adapter results; deps list the adapters they build on.
// Engine never runs them: the director drives them and records status via `qa-nexus task <id> <STATUS>`.
const AGENTS = {
  'qa-01-functional-tester': ['web.crawl'],
  'qa-02-feature-completeness-analyst': [],
  'qa-03-business-logic-analyst': [],
  'qa-04-e2e-journey-tester': ['web.crawl'],
  'qa-05-exploratory-edge-tester': ['web.crawl'],
  'qa-06-product-competitiveness-analyst': [],
  'qa-07-ui-design-auditor': ['web.crawl', 'web.visual', 'web.states'],
  'qa-08-ux-usability-reviewer': ['web.crawl', 'ux.friction'],
  'qa-09-accessibility-auditor': ['web.crawl'],
  'qa-10-responsive-tester': ['web.crawl'],
  'qa-11-visual-regression-tester': ['web.visual'],
  'qa-12-content-grammar-reviewer': ['content.spell'],
  'qa-13-design-consistency-auditor': ['web.crawl'],
  'qa-14-api-tester': ['api.contract'],
  'qa-15-database-integrity-tester': [],
  'qa-16-security-tester': ['security.static'],
  'qa-17-auth-rbac-tester': ['web.rbac', 'web.authux'],
  'qa-18-integration-tester': [],
  'qa-19-code-quality-reviewer': ['security.static'],
  'qa-20-android-tester': ['mobile.maestro'],
  'qa-21-ios-tester': ['mobile.maestro'],
  'qa-22-cross-browser-tester': ['web.matrix'],
  'qa-23-device-compatibility-tester': ['web.matrix', 'web.location'],
  'qa-24-performance-tester': ['performance.lighthouse'],
  'qa-25-load-stress-tester': ['performance.k6'],
  'qa-26-network-offline-tester': ['web.matrix'],
  'qa-27-reliability-recovery-tester': [],
  'qa-28-regression-tester': ['web.gen-regression'],
  'qa-29-build-deploy-validator': [],
};
const ALL_AGENTS = { ...AGENTS, ...Object.fromEntries(Object.entries(OPTIONAL_AGENTS).map(([n, [d]]) => [n, d])) };
const AGENT_PLATFORM = { 'qa-20-android-tester': 'android', 'qa-21-ios-tester': 'ios' };

export const isEngineTask = (t) => t.kind !== 'agent';

const task = (id, kind, deps = [], extra = {}) => ({
  id, kind, deps, agent: null, status: 'PENDING', attempts: 0, startedAt: null, finishedAt: null,
  durationMs: null, blocker: null, output: null, tokens: null, ...extra,
});

/**
 * Build a run's tasks. Adapters not applicable to the stack/config become SKIPPED with a reason.
 * Agent tasks: PENDING only with `agents: true` (a Claude session will drive them), else SKIPPED (headless).
 * Full profile includes every agent; other profiles include agents whose adapters are all in the profile.
 */
export function planTasks(profile, { platforms = [], baseUrl = null, config = {}, agents = false, extensions = null, capabilities = null, impact = null } = {}) {
  const { canonical, def } = resolveProfile(profile, config);
  const caps = new Set([...(capabilities ?? []), ...platforms, ...(def.diff ? ['diff'] : []), ...(config.roles?.length ? ['roles'] : [])]);
  const everything = def.adapters === '*';
  // Extension adapters (orchestrator/extensions.mjs) join every-adapter profiles and any profile they list; `requires` = {platforms, needsUrl, deps}.
  const custom = (extensions?.adapters ?? []).filter((x) => everything || x.profiles.includes(profile) || x.profiles.includes(canonical));
  const A = { ...ADAPTERS, ...Object.fromEntries(custom.map((x) => [x.id, x.requires])) };
  let base = everything ? Object.keys(ADAPTERS) : def.adapters;
  // diff: adapters ranked by impact analysis (orchestrator/intel/impact.mjs), each restricted to the affected items.
  const scope = new Map();
  if (def.diff && impact) {
    base = (impact.order ?? []).map((o) => o.task).filter((t) => ADAPTERS[t]);
    for (const o of impact.order ?? []) if (o.items?.length) scope.set(o.task, o.items);
    if (!base.includes('security.static')) base.push('security.static');
    for (const id of [...base]) for (const d of ADAPTERS[id].deps ?? []) if (!base.includes(d)) base.unshift(d);
  }
  if (config.testData && !base.includes('data.faker')) base = [...base, 'data.faker']; // test data on request, any profile
  for (const id of base) if (!A[id]) throw new Error(`profile ${profile}: unknown adapter "${id}" (have: ${Object.keys(A).join(', ')})`);
  const ids = [...base, ...custom.map((x) => x.id)];
  const ctx = { platforms, baseUrl, config, caps };
  const useAuth = ids.includes('web.auth') && !A['web.auth'].when(ctx);
  const tasks = [task('discover', 'engine')];

  for (const id of ids) {
    const a = A[id];
    const deps = ['discover', ...(a.deps ?? []).filter((d) => ids.includes(d))];
    if (useAuth && id.startsWith('web.') && id !== 'web.auth' && !deps.includes('web.auth')) deps.push('web.auth');
    let skip = null;
    if (a.platforms && platforms.length && !a.platforms.some((p) => platforms.includes(p))) skip = `not applicable: stack has no ${a.platforms.join('/')}`;
    else if (a.needsUrl && !baseUrl) skip = 'no baseUrl configured (pass --base-url)';
    else skip = a.when?.(ctx) ?? null;
    tasks.push(task(id, 'adapter', deps, skip ? { status: 'SKIPPED', blocker: skip } : { output: `results/${id}.json`, ...(scope.has(id) ? { items: scope.get(id) } : {}) }));
  }

  for (const p of extensions?.problems ?? []) tasks.push(task(p.taskId, 'engine', [], { status: 'BLOCKED', blocker: p.reason }));
  // Custom agents (extensions) appear in every profile; like built-ins they are SKIPPED unless `agents` is set.
  const derived = ([, d]) => d.length && d.every((x) => ids.includes(x));
  const core = def.agents === 'all' ? Object.entries(AGENTS) : def.agents === 'none' ? [] : Array.isArray(def.agents) ? def.agents.filter((n) => ALL_AGENTS[n]).map((n) => [n, ALL_AGENTS[n]]) : Object.entries(AGENTS).filter(derived);
  // qa-31..38: deep/enterprise always; elsewhere only with their capability (i18n locale files, LLM SDK deps, git history).
  const optional = def.optionalAgents === 'never' ? [] : Object.entries(OPTIONAL_AGENTS).filter(([, [, cap]]) => def.optionalAgents === 'always' || (cap && caps.has(cap))).map(([n, [d]]) => [n, d]);
  const picked = [...core, ...optional, ...(extensions?.agents ?? []).map((a) => [a.name, a.adapters])];
  if (!picked.length) return tasks;
  const agentTask = (name, deps, platformSkip) => task(`agent.${name}`, 'agent', deps, {
    agent: name,
    ...(platformSkip ? { status: 'SKIPPED', blocker: platformSkip }
      : agents ? {} : { status: 'SKIPPED', blocker: 'agent tasks need Claude (run via /qa-nexus commands or --agents)' }),
  });
  const skipped = new Map(tasks.filter((t) => t.status === 'SKIPPED').map((t) => [t.id, t.blocker]));
  for (const [name, d] of picked) {
    const p = AGENT_PLATFORM[name];
    const deps = d.filter((x) => ids.includes(x));
    const why = p && platforms.length && !platforms.includes(p) ? `not applicable: stack has no ${p}`
      : deps.length && deps.every((x) => skipped.has(x)) ? `its adapters were skipped (${deps.map((x) => `${x}: ${skipped.get(x)}`).join('; ')})` : null;
    tasks.push(agentTask(name, ['discover', ...deps], why));
  }
  const agentIds = tasks.filter((t) => t.kind === 'agent').map((t) => t.id);
  tasks.push(agentTask('qa-30-defect-verifier', agentIds), agentTask('qa-director', [...agentIds, 'agent.qa-30-defect-verifier']));
  return tasks;
}
