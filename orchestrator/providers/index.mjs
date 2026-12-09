// Provider registry + the agent-task runner. Core is provider-neutral: any {id, available, runAgent} object works.
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeCode, codex, gemini, cursor } from './cli.mjs';
import { ollama, openaiCompatible, anthropic, geminiApi } from './http.mjs';
import { buildPrompt, parseAgentOutput } from './prompt.mjs';
import { loadExtensions, builtinAgentFile, skillContext, normalizeResult, isProvider } from '../extensions.mjs';
import { loadState, writeJson } from '../state.mjs';
import { runTasks } from '../engine.mjs';

/**
 * @typedef {{ok: boolean, reason: string}} Availability
 * @typedef {{status: 'DONE'|'FAILED'|'BLOCKED', tokens: number, output: string, blocker?: string}} AgentRun
 * @typedef {object} Provider
 * @property {string} id
 * @property {() => Promise<Availability>} available
 * @property {(o: {agentFile: string, task: object, runDir: string, budget?: {maxTokens?: number|null}, model?: string|null, prompt?: string, skills?: string, signal?: AbortSignal}) => Promise<AgentRun>} runAgent
 */

const registry = new Map([claudeCode, codex, gemini, cursor, ollama, openaiCompatible, anthropic, geminiApi].map((p) => [p.id, p]));
// "auto" only ever picks local providers (installed CLIs on your plan, then a running Ollama), never a pay-per-token API. Paid HTTP APIs must be named explicitly.
const AUTO = ['claude-code', 'codex', 'gemini', 'cursor', 'ollama'];

/** Add or replace a provider. @param {Provider} p */
export function registerProvider(p) {
  if (!isProvider(p)) throw new Error('provider must be {id: kebab-string, available(): Promise, runAgent(): Promise}');
  registry.set(p.id, p);
  return p;
}

/** @returns {Promise<({id: string} & Availability)[]>} availability of every registered provider */
export const listProviders = () => Promise.all([...registry.values()].map(async (p) => ({ id: p.id, auto: AUTO.includes(p.id), ...(await p.available().catch((e) => ({ ok: false, reason: e.message }))) })));

/**
 * Pick the provider: explicit id/object, else config.ai.provider, else "auto".
 * @param {string|Provider|undefined} requested
 * @param {{provider?: string}} [ai] config.ai
 * @returns {Promise<{provider?: Provider, error?: string}>}
 */
export async function resolveProvider(requested, ai = {}) {
  const want = requested ?? ai.provider ?? 'auto';
  if (typeof want === 'object') return isProvider(want) ? { provider: want } : { error: 'custom provider has the wrong shape' };
  if (want === 'auto') {
    for (const id of AUTO) if ((await registry.get(id).available()).ok) return { provider: registry.get(id) };
    return { error: `no local provider found for "auto" (tried ${AUTO.join(', ')}). Install one or set ai.provider explicitly (paid APIs are never auto-selected).` };
  }
  return registry.has(want) ? { provider: registry.get(want) } : { error: `unknown provider "${want}" (have: ${[...registry.keys()].join(', ')})` };
}

// qa-11's intended-vs-regression call is an AI-only judgement of images: SUSPECTED_DEFECT, confidence <= 0.6, until qa-30 verifies it.
const aiOnlyCap = (task, f) => (String(task.agent).startsWith('qa-11')
  ? { classification: f.classification === 'CONFIRMED_DEFECT' ? 'SUSPECTED_DEFECT' : f.classification, confidence: Math.min(Number(f.confidence) || 0, 0.6) } : {});

/**
 * Run the PENDING (and previously FAILED/BLOCKED) agent tasks of a run through a provider, writing results/agent.<name>.json.
 * Concurrency = config.concurrency.maxAgents; token budget enforced by the engine via budget.mjs; unavailable provider => tasks BLOCKED with the reason.
 * @param {string} dir run dir
 * @param {object} cfg merged config (uses ai, concurrency, budgets, timeouts, retries, extensions)
 * @param {{provider?: string|Provider, max?: number, target?: string, extensions?: object}} [o]
 * @returns {Promise<{state: object, provider: string|null, ran: string[], error?: string}>}
 */
export async function runAgents(dir, cfg, { provider: requested, max, target, extensions } = {}) {
  const state = loadState(dir);
  target ??= state.target;
  const ext = extensions ?? await loadExtensions(target, cfg);
  for (const p of ext.providers) registerProvider(p);
  const ai = cfg.ai ?? {};
  const { provider, error } = await resolveProvider(requested, ai);
  const avail = provider ? await provider.available() : { ok: false, reason: error };
  const ready = (t) => t.kind === 'agent' && ['PENDING', 'FAILED', 'BLOCKED'].includes(t.status);
  const picked = new Set(state.tasks.filter(ready).slice(0, max > 0 ? max : undefined).map((t) => t.id));
  const skills = skillContext(ext);
  const exec = async (task, signal) => {
    if (!avail.ok) return { status: 'BLOCKED', blocker: `provider ${provider?.id ?? requested ?? 'auto'} unavailable: ${avail.reason}` };
    const agentFile = builtinAgentFile(task.agent) ?? ext.agents.find((a) => a.name === task.agent)?.file;
    if (!agentFile) return { status: 'BLOCKED', blocker: `agent file for "${task.agent}" not found` };
    const t0 = Date.now(), startedAt = new Date().toISOString();
    const prompt = buildPrompt({ agentFile, task, runDir: dir, skills, target });
    const r = await provider.runAgent({ agentFile, task, runDir: dir, budget: { maxTokens: cfg.budgets?.perAgentTokens ?? null }, model: ai.model ?? null, prompt, skills, signal, config: cfg, target, data: ['prompt'] });
    if (r.status === 'BLOCKED') return { status: 'BLOCKED', blocker: r.blocker, tokens: r.tokens };
    if (r.status !== 'DONE') throw new Error(r.blocker ?? 'provider failed'); // engine retries
    const parsed = parseAgentOutput(r.output);
    if (!parsed.ok) throw new Error(`${provider.id}: ${parsed.error}`);
    const res = normalizeResult(`agent.${task.agent}`, { ...parsed.value, tool: provider.id, toolVersion: ai.model ?? null, ...(parsed.rejected?.length ? { meta: { rejectedFields: parsed.rejected } } : {}) },
      { startedAt, durationMs: Date.now() - t0, tag: (f) => ({ ...f, ...aiOnlyCap(task, f), verification: 'UNVERIFIED', verifiedBy: null, id: null }) });
    writeJson(join(dir, 'results', `agent.${task.agent}.json`), res);
    return { output: `results/agent.${task.agent}.json`, tokens: r.tokens };
  };
  await runTasks(dir, state, exec, {
    concurrency: cfg.concurrency?.maxAgents ?? 4, retries: Math.min(cfg.retries?.max ?? 2, 1), timeoutMs: cfg.timeouts?.agentMs ?? 900_000,
    budgets: cfg.budgets, runnable: (t) => picked.has(t.id),
  });
  return { state, provider: provider?.id ?? null, ran: [...picked], ...(error ? { error } : {}) };
}
