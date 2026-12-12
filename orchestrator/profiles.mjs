// Profiles as data. router.mjs turns a resolved profile into a task graph; schemas/profile.schema.json documents the shape.
// adapters: '*' = every adapter | list.  agents: 'derived' (agents whose adapters are all in the profile) | 'all' | 'none' | list.
// optionalAgents: qa-31..38 run 'always' (deep/enterprise), 'capability' (only when the repo has what they need) or 'never'.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { openApiFiles } from './openapi.mjs';
import { findLocaleDirs } from './locales.mjs';

const SAFE = { mutations: false, loadTest: false, activeSecurity: false };
const prof = (p) => ({ agents: 'derived', optionalAgents: 'capability', timeLimitMin: 15, concurrency: 4, coverage: { minItemsPct: null }, tokenBudget: 150_000, ...p, safety: { ...SAFE, ...p.safety } });

export const ALIASES = { ui: 'visual', full: 'deep' };

export const BUILTIN = {
  smoke: prof({ description: 'Is it alive? Crawl and static security only, no agents.', adapters: ['web.crawl', 'security.static'], agents: 'none', optionalAgents: 'never', timeLimitMin: 5, concurrency: 2, tokenBudget: 0 }),
  quick: prof({ description: 'Fast triage: crawl, API contract, static security.', adapters: ['web.crawl', 'api.contract', 'security.static'], timeLimitMin: 10 }),
  standard: prof({ description: 'Day-to-day PR check: quick plus spelling, Lighthouse and OTP/auth UX.', adapters: ['web.crawl', 'content.spell', 'web.authux', 'api.contract', 'security.static', 'performance.lighthouse', 'api.schemathesis', 'content.i18n'], timeLimitMin: 30, coverage: { minItemsPct: 40 }, tokenBudget: 250_000 }),
  deep: prof({ description: 'Everything the target supports.', adapters: '*', agents: 'all', optionalAgents: 'always', timeLimitMin: 90, coverage: { minItemsPct: 60 }, tokenBudget: 600_000 }),
  enterprise: prof({ description: 'Release audit: deep with a stricter gate and budget.', adapters: '*', agents: 'all', optionalAgents: 'always', timeLimitMin: 180, coverage: { minItemsPct: 80 }, tokenBudget: 1_500_000,
    gate: { maxOpenS0: 0, maxOpenS1Security: 0, maxOpenS1CriticalFlow: 0, requireBuild: true, requireApiContracts: true, minDiscoveryConfidence: 0.8 } }),
  diff: prof({ description: 'Only what the git diff affects (needs --base; uses intel/impact).', adapters: ['web.crawl', 'api.contract', 'security.static'], timeLimitMin: 15, diff: true }),
  security: prof({ description: 'Defensive security: dependencies, secrets, sinks, headers.', adapters: ['security.static', 'api.schemathesis'], timeLimitMin: 15 }),
  visual: prof({ description: 'UI review: crawl, spelling, visual baselines, responsive/browser matrix, form friction, location/maps, empty/loading/error states.', adapters: ['web.crawl', 'content.spell', 'web.visual', 'web.matrix', 'ux.friction', 'web.location', 'web.states'], timeLimitMin: 30 }),
  mobile: prof({ description: 'Android/iOS via Maestro flows.', adapters: ['mobile.maestro'], timeLimitMin: 30 }),
  api: prof({ description: 'API contract only.', adapters: ['api.contract'], timeLimitMin: 10 }),
  // loadTest here only lifts the profile ceiling; config.allowLoadTest and a local host are still required.
  perf: prof({ description: 'Lighthouse and (local, opted-in) k6.', adapters: ['performance.lighthouse', 'performance.k6'], timeLimitMin: 30, safety: { loadTest: true } }),
};

/** name -> {name, canonical, def, custom}. Custom profiles come from config.profiles.<name> and may `extends` a built-in. */
export function resolveProfile(name, config = {}) {
  const custom = config.profiles?.[name];
  if (custom) {
    const base = custom.extends ? resolveProfile(custom.extends, { ...config, profiles: {} }).def : prof({ adapters: [] });
    const def = { ...base, ...custom, coverage: { ...base.coverage, ...custom.coverage }, safety: { ...base.safety, ...custom.safety } };
    const errs = validateProfile(def);
    if (errs.length) throw new Error(`config.profiles.${name} invalid: ${errs.join('; ')}`);
    return { name, canonical: name, def, custom: true };
  }
  const canonical = ALIASES[name] ?? name;
  const def = BUILTIN[canonical];
  if (!def) throw new Error(`unknown profile "${name}" (have: ${profileNames(config).join(', ')})`);
  return { name, canonical, def, custom: false };
}

export const profileNames = (config = {}) => [...Object.keys(BUILTIN), ...Object.keys(ALIASES), ...Object.keys(config.profiles ?? {})];

export function validateProfile(d) {
  const e = [];
  const strList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  if (d.adapters !== '*' && !strList(d.adapters)) e.push('adapters must be "*" or a list of adapter ids');
  if (!['derived', 'all', 'none'].includes(d.agents) && !strList(d.agents)) e.push('agents must be derived|all|none or a list of agent names');
  if (!['always', 'capability', 'never'].includes(d.optionalAgents)) e.push('optionalAgents must be always|capability|never');
  for (const k of ['timeLimitMin', 'concurrency']) if (!(Number.isInteger(d[k]) && d[k] > 0)) e.push(`${k} must be a positive integer`);
  if (!(Number.isInteger(d.tokenBudget) && d.tokenBudget >= 0)) e.push('tokenBudget must be an integer >= 0');
  const pct = d.coverage?.minItemsPct;
  if (pct != null && !(pct >= 0 && pct <= 100)) e.push('coverage.minItemsPct must be 0-100 or null');
  for (const k of ['mutations', 'loadTest', 'activeSecurity']) if (typeof d.safety?.[k] !== 'boolean') e.push(`safety.${k} must be boolean`);
  return e;
}

// qa-31..38: name -> [adapter deps, capability needed (null = only deep/enterprise)]; capabilities follow each agent's description.
// Pseudo-capabilities added by planTasks: 'diff' (diff profile), 'roles' (config.roles).
export const OPTIONAL_AGENTS = {
  'qa-31-test-intelligence-engineer': [[], 'tests'],
  'qa-32-change-impact-analyst': [[], 'diff'],
  'qa-33-requirements-analyst': [[], 'specs'],
  'qa-34-test-data-engineer': [[], 'roles'],
  'qa-35-root-cause-analyst': [[], null],
  'qa-36-ai-llm-qa-engineer': [[], 'llm'],
  'qa-37-localization-qa-engineer': [[], 'i18n'],
  'qa-38-flaky-test-analyst': [[], 'history'],
};
export const AGENT_CAPABILITY = { 'qa-20-android-tester': 'android', 'qa-21-ios-tester': 'ios' };

const LLM_DEP = /["'\s](openai|@anthropic-ai\/sdk|anthropic|@google\/generative-ai|langchain|@langchain\/[\w-]+|llamaindex|ollama|cohere|ai)["'=<>~^\s:]/;
const I18N_DEP = /["'\s](i18next|react-i18next|next-intl|react-intl|vue-i18n|@formatjs\/[\w-]+|babel|flask-babel|gettext)["'=<>~^\s:]/;
const I18N_DIRS = ['locales', 'locale', 'i18n', 'messages', 'translations', 'lang', 'public/locales', 'src/locales', 'src/i18n', 'app/i18n'];
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };

/** Capabilities of a target, from the inventory (stack.platforms) plus a shallow file look. Pure and cheap. */
export function detectCapabilities(target, inv = { stack: { platforms: [] }, items: [] }) {
  const caps = new Set(inv.stack?.platforms ?? []);
  const manifests = ['package.json', 'requirements.txt', 'pyproject.toml'].map((f) => read(join(target, f))).join('\n');
  if (LLM_DEP.test(manifests) || (inv.items ?? []).some((i) => i.type === 'integration' && /^(openai|@anthropic-ai\/sdk)$/.test(i.name))) caps.add('llm');
  const hasLocales = I18N_DIRS.some((d) => { try { return readdirSync(join(target, d)).length > 0; } catch { return false; } }) || findLocaleDirs(target).length > 0;
  if (hasLocales || I18N_DEP.test(manifests)) caps.add('i18n');
  const has = (...fs) => fs.some((f) => existsSync(join(target, f)));
  if (has('promptfooconfig.yaml', 'promptfooconfig.yml', 'promptfooconfig.json')) { caps.add('promptfoo'); caps.add('llm'); }
  if (has('openapi.yaml', 'openapi.yml') || openApiFiles(target).length) { caps.add('openapi'); caps.add('specs'); }
  if (has('specs', 'prd', 'requirements', 'docs/specs', 'docs/prd')) caps.add('specs');
  if (has('tests', 'test', '__tests__', 'e2e', 'cypress', 'playwright.config.ts', 'playwright.config.js')) caps.add('tests');
  try { if (readdirSync(join(target, '.qa-nexus', 'runs')).length >= 3) caps.add('history'); } catch { /* no runs yet */ }
  if (existsSync(join(target, '.git')) && spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: target, stdio: 'ignore' }).status === 0) caps.add('git');
  return [...caps].sort();
}

/** Effective config for a run: profile limits tighten (never loosen) what the user's config says; safety can only turn things off. */
export function applyProfile(def, cfg) {
  const min = (a, b) => (a == null ? b : Math.min(a, b));
  const gate = { ...cfg.gate, ...def.gate };
  if (def.coverage?.minItemsPct != null) gate.minCoveragePct = def.coverage.minItemsPct;
  return {
    ...cfg, gate, safety: def.safety,
    allowLoadTest: !!cfg.allowLoadTest && def.safety.loadTest,
    concurrency: { ...cfg.concurrency, maxAdapters: min(cfg.concurrency?.maxAdapters, def.concurrency) },
    timeouts: { ...cfg.timeouts, adapterMs: min(cfg.timeouts?.adapterMs, def.timeLimitMin * 60_000) },
    budgets: { ...cfg.budgets, maxRunTokens: cfg.budgets?.maxRunTokens ?? (def.tokenBudget || null) },
  };
}
