// Extensions: custom agents, skills, adapters and providers loaded from a target's .qa-nexus/ and config.extensions.
// Bad extensions never throw: they land in `problems` and the router turns them into BLOCKED tasks.
// Extensions are code/prompts you chose to install: adapters and providers run with your privileges (see docs/EXTENDING.md).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { qaDir, writeJson } from './state.mjs';
import { PROFILES } from './router.mjs';
import { findingSchema, RESULT_STATUSES, TEST_STATUSES, validate } from '../sdk/schemas.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = /^[a-z0-9][a-z0-9-]*$/;
const ADAPTER_ID = /^[a-z0-9-]+\.[a-z0-9][a-z0-9.-]*$/;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(-40);
const list = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : []);

/** Split `---` frontmatter (flat `key: value` lines) from the body. @param {string} text @returns {{meta: Record<string,string>, body: string}} */
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const k = /^([\w-]+):\s*(.*)$/.exec(line);
    if (k) meta[k[1]] = k[2].trim().replace(/^["']|["']$/g, '');
  }
  return { meta, body: text.slice(m[0].length) };
}

/** @param {unknown} p @returns {boolean} true when p has the provider shape {id, available(), runAgent()} */
export const isProvider = (p) => !!p && typeof p.id === 'string' && /^[a-z0-9-]+$/.test(p.id) && typeof p.available === 'function' && typeof p.runAgent === 'function';

/** Absolute path of a built-in agent file, or null. @param {string} name */
export const builtinAgentFile = (name) => (NAME.test(name) && existsSync(join(ROOT, 'agents', `${name}.md`)) ? join(ROOT, 'agents', `${name}.md`) : null);

function readAgent(file, source) {
  const { meta, body } = parseFrontmatter(readFileSync(file, 'utf8'));
  if (!NAME.test(meta.name ?? '')) throw new Error('frontmatter "name" missing or not kebab-case');
  if (!meta.description) throw new Error('frontmatter "description" missing');
  if (!body.trim()) throw new Error('agent prompt body is empty');
  if (builtinAgentFile(meta.name)) throw new Error(`name "${meta.name}" clashes with a built-in agent`);
  return { name: meta.name, description: meta.description, model: meta.model || null, tools: meta.tools || '', adapters: list(meta.adapters), file, source };
}

function readSkill(file) {
  const { meta, body } = parseFrontmatter(readFileSync(file, 'utf8'));
  const name = meta.name || basename(dirname(file));
  if (!NAME.test(name)) throw new Error('skill name must be kebab-case');
  if (!meta.description) throw new Error('frontmatter "description" missing');
  return { name, description: meta.description, file, body: body.trim().slice(0, 8000) };
}

function checkAdapter(x) {
  if (!x || typeof x !== 'object') throw new Error('adapter must be an object {id, area, requires, run}');
  if (!ADAPTER_ID.test(x.id ?? '')) throw new Error(`adapter id "${x.id}" must look like <area>.<name>`);
  if (typeof x.area !== 'string' || !x.area) throw new Error('adapter "area" must be a non-empty string');
  if (typeof x.run !== 'function') throw new Error('adapter "run" must be an async function');
  const r = x.requires ?? {};
  if (typeof r !== 'object' || ['platforms', 'deps', 'tools'].some((k) => r[k] !== undefined && !(Array.isArray(r[k]) && r[k].every((s) => typeof s === 'string')))) throw new Error('adapter "requires" must be {platforms?: string[], deps?: string[], tools?: string[], needsUrl?: boolean}');
  if (PROFILES.full.includes(x.id)) throw new Error(`adapter id "${x.id}" clashes with a built-in adapter`);
  return { id: x.id, area: x.area, requires: r, profiles: Array.isArray(x.profiles) ? x.profiles : [], run: x.run };
}

async function importModule(spec, target) {
  if (/^(\.|\/)/.test(spec) || existsSync(resolve(target, spec))) return import(pathToFileURL(resolve(target, spec)).href);
  if (!/^(@[\w.-]+\/)?qa-nexus-adapter-[\w.-]+$/.test(spec)) throw new Error(`"${spec}" is neither a path nor an npm package named qa-nexus-adapter-*`);
  let file;
  try { file = createRequire(join(target, 'package.json')).resolve(spec); } catch { file = createRequire(import.meta.url).resolve(spec); }
  return import(pathToFileURL(file).href);
}

/**
 * Load all extensions for a target.
 * @param {string} target target repo path
 * @param {{extensions?: {agents?: string[], adapters?: string[], providers?: string[]}}} [config]
 * @returns {Promise<{agents: object[], skills: object[], adapters: object[], providers: object[], problems: {kind: string, source: string, reason: string, taskId: string}[]}>}
 */
export async function loadExtensions(target, config = {}) {
  const ext = { agents: [], skills: [], adapters: [], providers: [], problems: [] };
  const cfg = config.extensions ?? {};
  const bad = (kind, source, e) => ext.problems.push({ kind, source, reason: `invalid ${kind} extension ${source}: ${String(e?.message ?? e).split('\n')[0]}`, taskId: `extension.${kind}-${slug(basename(source))}` });
  const dir = qaDir(target);
  const ls = (d, ok) => { try { return readdirSync(d).filter(ok).sort().map((f) => join(d, f)); } catch { return []; } };
  const asArray = (k) => (Array.isArray(cfg[k]) ? cfg[k] : cfg[k] == null ? [] : (bad(k, `config.extensions.${k}`, 'must be an array'), []));

  const agentFiles = [...ls(join(dir, 'agents'), (f) => f.endsWith('.md')), ...asArray('agents').map((p) => resolve(target, String(p)))];
  for (const f of agentFiles) {
    try {
      const a = readAgent(f, f.startsWith(dir) ? 'workspace' : 'config');
      if (ext.agents.some((x) => x.name === a.name)) throw new Error(`duplicate agent name "${a.name}"`);
      ext.agents.push(a);
    } catch (e) { bad('agent', f, e); }
  }
  for (const d of ls(join(dir, 'skills'), (f) => existsSync(join(dir, 'skills', f, 'SKILL.md')))) {
    try { ext.skills.push(readSkill(join(d, 'SKILL.md'))); } catch (e) { bad('skill', d, e); }
  }
  for (const spec of asArray('adapters')) {
    try {
      const mod = await importModule(String(spec), target);
      const found = [].concat(mod.default && typeof mod.default === 'object' ? mod.default : mod.adapters ?? mod);
      for (const x of found) {
        const a = checkAdapter(x);
        if (ext.adapters.some((y) => y.id === a.id)) throw new Error(`duplicate adapter id "${a.id}"`);
        ext.adapters.push({ ...a, source: String(spec) });
      }
    } catch (e) { bad('adapter', String(spec), e); }
  }
  for (const spec of asArray('providers')) {
    try {
      const mod = await importModule(String(spec), target);
      const p = mod.default ?? mod.provider ?? mod;
      if (!isProvider(p)) throw new Error('provider must export {id, available(), runAgent()}');
      ext.providers.push(p);
    } catch (e) { bad('provider', String(spec), e); }
  }
  return ext;
}

/** Skills as extra prompt context. @param {{skills?: {name: string, description: string, body: string}[]}} ext */
export const skillContext = (ext) => (ext?.skills ?? []).map((s) => `### Skill: ${s.name}\n${s.description}\n\n${s.body}`).join('\n\n');

const isoNow = () => new Date().toISOString();

/**
 * Coerce whatever an adapter/agent produced into the results contract. Invalid findings are dropped and listed in meta.dropped.
 * @param {string} id result id (adapter id or `agent.<name>`)
 * @param {any} r raw result {status?, blocker?, tests?, findings?, tool?, toolVersion?, meta?}
 * @param {{startedAt?: string, durationMs?: number, tag?: (f: object) => object}} [o] tag post-processes each finding before validation
 * @returns {object} contract result
 */
export function normalizeResult(id, r, { startedAt = isoNow(), durationMs = 0, tag = (f) => f } = {}) {
  r = r && typeof r === 'object' ? r : {};
  const dropped = [];
  const findings = [];
  for (const raw of Array.isArray(r.findings) ? r.findings : []) {
    const sev = raw?.severity;
    const f = tag({
      id: null, classification: 'SUSPECTED_DEFECT', priority: { S0: 'P0', S1: 'P1', S2: 'P2' }[sev] ?? 'P3', confidence: 0.5, verification: 'UNVERIFIED',
      steps: [], evidence: [], sourceFiles: [], duplicates: [], status: 'OPEN', description: '', ...raw, reportedBy: id,
    });
    f.evidence = (Array.isArray(f.evidence) ? f.evidence : []).filter((e) => typeof e === 'string' && !e.startsWith('/') && !e.includes('..'));
    const errs = validate(findingSchema, f);
    if (errs.length) dropped.push(`${raw?.title ?? '(untitled)'}: ${errs[0]}`);
    else findings.push(f);
  }
  const tests = (Array.isArray(r.tests) ? r.tests : []).filter((t) => t && typeof t.id === 'string' && TEST_STATUSES.includes(t.status));
  const status = RESULT_STATUSES.includes(r.status) ? r.status : findings.length || tests.some((t) => t.status === 'FAILED') ? 'FAILED' : 'PASSED';
  return {
    adapter: id, tool: r.tool ?? null, toolVersion: r.toolVersion ?? null, status, blocker: r.blocker ?? null, startedAt, durationMs,
    tests, findings, ...(r.meta || dropped.length ? { meta: { ...r.meta, ...(dropped.length ? { dropped } : {}) } } : {}),
  };
}

const onPath = (bin) => (process.env.PATH ?? '').split(':').some((d) => d && existsSync(join(d, bin)));

/**
 * Engine hook: run the task if it belongs to an extension (bad extension -> BLOCKED, extension adapter -> in-process run).
 * @returns {Promise<{status?: string, output?: string, blocker?: string|null}>|null} null when the task is not an extension task
 */
export function execExtension(ext, task, { runDir, baseUrl, target, config }) {
  const p = ext.problems.find((x) => x.taskId === task.id);
  if (p) return Promise.resolve({ status: 'BLOCKED', blocker: p.reason });
  const a = ext.adapters.find((x) => x.id === task.id);
  if (!a) return null;
  return (async () => {
    const tool = (a.requires.tools ?? []).find((t) => !onPath(t));
    if (tool) return { status: 'BLOCKED', blocker: `tool ${tool} not installed (required by ${a.id})` };
    const t0 = Date.now(), startedAt = isoNow();
    const res = normalizeResult(a.id, await a.run({ runDir, baseUrl, target, config }), { startedAt, durationMs: Date.now() - t0 });
    writeJson(join(runDir, 'results', `${a.id}.json`), res);
    return { output: `results/${a.id}.json`, status: res.status === 'BLOCKED' ? 'BLOCKED' : 'DONE', blocker: res.blocker };
  })();
}
