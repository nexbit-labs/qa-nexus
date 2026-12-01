// QA Nexus public SDK. Stable surface for custom adapters, agents, providers and programmatic runs.
// Everything here is provider-neutral; nothing imports Claude-specific code.
import { CATEGORIES, CLASSIFICATIONS, findingSchema, resultSchema, validate } from './schemas.mjs';
import { isProvider, normalizeResult } from '../orchestrator/extensions.mjs';

export { findingSchema, resultSchema, validate, CATEGORIES, CLASSIFICATIONS };
export { runProfile } from './run.mjs';
export { discover } from '../orchestrator/discover.mjs';
export { consolidate } from '../orchestrator/defects.mjs';
export { computeCoverage } from '../orchestrator/coverage.mjs';
export { evaluateGate } from '../orchestrator/gate.mjs';
export { writeReports } from '../orchestrator/report/index.mjs';
export { registerProvider, listProviders } from '../orchestrator/providers/index.mjs';
export { loadExtensions } from '../orchestrator/extensions.mjs';

/**
 * @typedef {{platforms?: string[], needsUrl?: boolean, deps?: string[], tools?: string[]}} AdapterRequires
 * @typedef {{runDir: string, baseUrl: string|null, target: string, config: object}} AdapterContext
 * @typedef {{status?: 'PASSED'|'FAILED'|'BLOCKED'|'SKIPPED', blocker?: string|null, tool?: string, toolVersion?: string, tests?: object[], findings?: object[], meta?: object}} AdapterResult
 * @typedef {{id: string, area: string, requires: AdapterRequires, profiles: string[], run: (ctx: AdapterContext) => Promise<AdapterResult>}} Adapter
 */

/**
 * Declare an adapter. Export the result from a module listed in `config.extensions.adapters` (or an npm package named qa-nexus-adapter-*).
 * `run` may return a partial result: the engine fills defaults, validates findings against {@link findingSchema} and writes results/<id>.json.
 * @param {{id: string, area: string, requires?: AdapterRequires, profiles?: string[], run: (ctx: AdapterContext) => Promise<AdapterResult>}} spec id is `<area>.<name>`; it also joins the listed profiles (always `full`)
 * @returns {Adapter}
 */
export function defineAdapter(spec) {
  if (!/^[a-z0-9-]+\.[a-z0-9][a-z0-9.-]*$/.test(spec?.id ?? '')) throw new Error('defineAdapter: id must look like <area>.<name>');
  if (!spec.area || typeof spec.run !== 'function') throw new Error('defineAdapter: area and run() are required');
  return Object.freeze({ requires: {}, profiles: [], ...spec });
}

/**
 * Declare an agent. Returns the spec plus `markdown`, the file to save as `<target>/.qa-nexus/agents/<name>.md`.
 * @param {{name: string, description: string, prompt: string, model?: string, tools?: string, adapters?: string[]}} spec adapters = result files the agent builds on (task deps)
 * @returns {{name: string, description: string, markdown: string}}
 */
export function defineAgent(spec) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(spec?.name ?? '')) throw new Error('defineAgent: name must be kebab-case');
  if (!spec.description || !spec.prompt?.trim()) throw new Error('defineAgent: description and prompt are required');
  const fm = [`name: ${spec.name}`, `description: ${spec.description}`, `tools: ${spec.tools ?? 'Read, Grep, Glob'}`, `model: ${spec.model ?? 'sonnet'}`, ...(spec.adapters?.length ? [`adapters: ${spec.adapters.join(', ')}`] : [])];
  return { ...spec, markdown: `---\n${fm.join('\n')}\n---\n\n${spec.prompt.trim()}\n` };
}

/**
 * Declare a provider: any backend that can run an agent prompt.
 * `runAgent` receives {agentFile, task, runDir, budget, model, prompt, skills, signal} (`prompt` is ready to send) and returns {status: 'DONE'|'FAILED'|'BLOCKED', tokens, output} where output is the model's reply (a findings JSON object, see docs/SDK.md). Use `blocker` for a reason.
 * @param {import('../orchestrator/providers/index.mjs').Provider} p
 * @returns {import('../orchestrator/providers/index.mjs').Provider}
 */
export function defineProvider(p) {
  if (!isProvider(p)) throw new Error('defineProvider: need {id (kebab-case), available(), runAgent()}');
  return Object.freeze({ ...p });
}

/** Coerce a raw adapter/agent result into the results contract (invalid findings are dropped into meta.dropped). */
export const toResult = normalizeResult;
