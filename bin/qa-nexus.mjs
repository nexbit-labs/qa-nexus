#!/usr/bin/env node
// QA Nexus CLI (stream A). Usage: qa-nexus <command> [--target DIR] [--run RUNID] [--base-url URL] [--profile P]
import { existsSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname, resolve, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';
import { qaDir, runDir, newRunId, readJson, writeJson, loadState, saveState, latestRun, listRuns } from '../orchestrator/state.mjs';
import { runTasks } from '../orchestrator/engine.mjs';
import { planTasks, PROFILES, isEngineTask } from '../orchestrator/router.mjs';
import { discover } from '../orchestrator/discover.mjs';
import { resolveProfile, applyProfile, detectCapabilities, profileNames } from '../orchestrator/profiles.mjs';
import { detectHints, nextSteps } from './qa-nexus-init.mjs';
import { onboard, startApp, doctorFor, OnboardError } from '../orchestrator/onboard.mjs';
import { consolidate, readResults } from '../orchestrator/defects.mjs';
import { computeCoverage } from '../orchestrator/coverage.mjs';
import { evaluateGate } from '../orchestrator/gate.mjs';
import { budgetStatus } from '../orchestrator/budget.mjs';
import { onPath, spawnBinSync } from '../orchestrator/bin.mjs';
import { loadExtensions, execExtension } from '../orchestrator/extensions.mjs';
import { withCache, adapterVersion } from '../orchestrator/cache.mjs';
import { postGate } from '../orchestrator/history/post.mjs';
import { runAgents, listProviders } from '../orchestrator/providers/index.mjs';
import { authorize, policyFetch } from '../orchestrator/policy.mjs';
import { appRuns } from '../orchestrator/apps.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Override only for tests / local adapter development; default is the plugin's own adapters/.
const ADAPTERS_DIR = process.env.QA_NEXUS_ADAPTERS_DIR ? resolve(process.env.QA_NEXUS_ADAPTERS_DIR) : join(ROOT, 'adapters');
const STATUSES = ['PENDING', 'RUNNING', 'DONE', 'FAILED', 'BLOCKED', 'SKIPPED'];
const TOOLS = {
  node: ['node --version', 'https://nodejs.org'],
  playwright: [null, 'npm i -D playwright && npx playwright install chromium'],
  semgrep: ['semgrep --version', 'brew install semgrep'],
  trivy: ['trivy --version', 'brew install trivy'],
  gitleaks: ['gitleaks version', 'brew install gitleaks'],
  k6: ['k6 version', 'brew install k6'],
  maestro: ['maestro --version', 'curl -Ls https://get.maestro.mobile.dev | bash'],
  adb: ['adb version', 'Android Studio > SDK Manager > Platform-Tools'],
  xcrun: ['xcrun --version', 'xcode-select --install'],
  lighthouse: ['npx --no-install lighthouse --version', 'npm i -D lighthouse'],
  docker: ['docker --version', 'brew install --cask docker'],
};

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    target: { type: 'string', default: process.cwd() }, run: { type: 'string' }, 'base-url': { type: 'string' },
    profile: { type: 'string', default: 'quick' }, blocker: { type: 'string' }, tokens: { type: 'string' },
    output: { type: 'string' }, format: { type: 'string' }, note: { type: 'string' }, screenshot: { type: 'string' }, severity: { type: 'string' }, filter: { type: 'string' }, provider: { type: 'string' }, max: { type: 'string' }, base: { type: 'string' }, head: { type: 'string' }, to: { type: 'string' }, apply: { type: 'boolean', default: false }, agents: { type: 'boolean', default: false }, app: { type: 'string' }, json: { type: 'boolean', default: false }, 'no-cache': { type: 'boolean', default: false }, 'accept-heals': { type: 'boolean', default: false }, port: { type: 'string' }, yes: { type: 'boolean', short: 'y', default: false }, ci: { type: 'boolean', default: false }, start: { type: 'boolean', default: false }, 'authorize-host': { type: 'string' }, fix: { type: 'boolean', default: false }, steps: { type: 'string' }, check: { type: 'boolean', default: false }, from: { type: 'string' }, name: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  },
});
const [cmd, ...rest] = positionals;
const target = resolve(opt.target);
const out = (human, data) => console.log(opt.json ? JSON.stringify(data ?? human, null, 2) : human);
/** What answers at url: { status, title, html } or null when unreachable. Through the policy layer like every other request. */
async function identify(url, config) {
  try {
    const res = await policyFetch(url, { signal: AbortSignal.timeout(15000) }, { config, target: existsSync(qaDir(target)) ? target : undefined });
    const html = (await res.text()).slice(0, 200_000);
    return { status: res.status, title: html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() || null, html };
  } catch { return null; }
}
const die = (msg, code = 1) => { console.error(`qa-nexus: ${msg}`); process.exit(code); };

function loadConfig() {
  const base = readJson(join(ROOT, 'config/default.json'));
  const local = readJson(join(qaDir(target), 'config.json'), {});
  const cfg = { ...base, ...local, gate: { ...base.gate, ...local.gate }, budgets: { ...base.budgets, ...local.budgets } };
  if (opt['base-url']) cfg.baseUrl = opt['base-url'];
  if (cfg.baseUrl) {
    const d = authorize({ action: 'navigate', url: cfg.baseUrl, config: cfg, target: existsSync(qaDir(target)) ? target : undefined, rateLimit: false });
    if (!d.allow) die(`baseUrl refused by policy: ${d.reason} (${qaDir(target)}/config.json). Add the host to allowedHosts explicitly to test it.`);
  }
  return cfg;
}

// Profile limits/safety/gate expectations applied to the config of a NEW run (resume and gate read the run's snapshot).
function withProfile(cfg) {
  try { return applyProfile(resolveProfile(opt.profile, cfg).def, cfg); } catch (e) { return die(e.message); }
}

function currentRun() {
  const dir = opt.run ? runDir(target, opt.run) : latestRun(target);
  if (!dir || !existsSync(join(dir, 'state.json'))) die('no run found. Start one with: qa-nexus plan|run --profile <p>');
  return dir;
}

// playwright resolving is not enough: the browser binary must be downloaded too.
function chromiumToo(tools) {
  return tools.map((t) => {
    if (t.name !== 'playwright' || !t.ok) return t;
    try { const exe = createRequire(import.meta.url)('playwright').chromium.executablePath(); return existsSync(exe) ? t : { ...t, ok: false, name: 'playwright (chromium browser)', install: 'qa-nexus doctor --fix' }; } catch { return t; }
  }).map((t) => (t.name.startsWith('playwright') ? { ...t, name: 'playwright' } : t));
}

function toolStatus() {
  return Object.entries(TOOLS).map(([name, [check, install]]) => {
    let ok;
    if (name === 'playwright') { try { import.meta.resolve('playwright'); ok = true; } catch { ok = false; } }
    else { const [c, ...a] = check.split(' '); ok = onPath(c) && spawnBinSync(c, a, { timeout: 20_000, stdio: 'ignore' }).status === 0; }
    return { name, ok, install };
  });
}

async function newPlan(cfg) {
  const id = newRunId();
  const dir = runDir(target, id);
  const inv = discover(target);
  if (cfg.services?.length) inv.services = cfg.services; // multi-service targets: one entry (name, dir, baseUrl, startCommand) per service
  writeJson(join(dir, 'inventory.json'), inv);
  let impact = null;
  if (resolveProfile(opt.profile, cfg).def.diff) {
    if (!opt.base) die('profile diff needs a base ref: qa-nexus run --profile diff --base origin/main');
    try { impact = (await import('../orchestrator/intel/impact.mjs')).analyzeImpact({ target, base: opt.base, head: opt.head ?? 'HEAD', config: cfg, runDir: dir }); } catch (e) { die(`${e.message}. Is --base a valid git ref in ${target}?`); }
  }
  const tasks = planTasks(opt.profile, { platforms: inv.stack.platforms, capabilities: detectCapabilities(target, inv), impact, baseUrl: cfg.baseUrl, config: cfg, agents: opt.agents, extensions: await loadExtensions(target, cfg) });
  Object.assign(tasks.find((t) => t.id === 'discover'), { status: 'DONE', output: 'inventory.json', attempts: 1 });
  const now = new Date().toISOString();
  const state = { runId: id, target, mode: cfg.mode, profile: opt.profile, baseUrl: cfg.baseUrl ?? null, createdAt: now, updatedAt: now,
    tasks, budget: { maxTokens: cfg.budgets?.maxRunTokens ?? null, usedTokens: 0 } };
  saveState(dir, state);
  return { dir, state, inv };
}

// Runs one adapter as a child process (contract CLI). Missing adapter file -> BLOCKED, never faked.
function execAdapter(dir, cfg, ext) {
  return (task, signal) => {
    const x = execExtension(ext, task, { runDir: dir, baseUrl: cfg.baseUrl, target, config: cfg });
    if (x) return x;
    if (task.kind === 'engine' && task.id === 'discover') {
      writeJson(join(dir, 'inventory.json'), discover(target));
      return { output: 'inventory.json' };
    }
    if (task.kind !== 'adapter') return { status: 'BLOCKED', blocker: `${task.kind} tasks are run by Claude agents; record with: qa-nexus task ${task.id} DONE` };
    const [area, ...name] = task.id.split('.');
    const file = join(ADAPTERS_DIR, area, `${name.join('.')}.mjs`);
    if (!existsSync(file)) return { status: 'BLOCKED', blocker: `adapter not built: adapters/${area}/${name.join('.')}.mjs` };
    const args = [file, '--run-dir', dir, '--target', target, '--config', join(dir, 'config.json')];
    if (cfg.baseUrl) args.push('--base-url', cfg.baseUrl);
    return new Promise((res, rej) => {
      const p = spawn(process.execPath, args, { signal, stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
      p.on('error', rej);
      p.on('close', (code) => {
        if (code !== 0) return rej(new Error(`adapter exit ${code}: ${err.trim().split('\n').pop() ?? ''}`));
        const r = readJson(join(dir, `results/${task.id}.json`), null);
        if (!r) return rej(new Error(`adapter wrote no results/${task.id}.json`));
        res({ output: `results/${task.id}.json`, status: r.status === 'BLOCKED' ? 'BLOCKED' : 'DONE', blocker: r.blocker ?? null });
      });
    });
  };
}

async function writeReportsLazy(dir) {
  const mod = join(ROOT, 'orchestrator/report/index.mjs');
  if (!existsSync(mod)) return { blocked: 'report module not built: orchestrator/report/index.mjs' };
  const { writeReports } = await import(pathToFileURL(mod));
  return { paths: await writeReports(dir) };
}

async function execute(dir, cfg) {
  writeJson(join(dir, 'config.json'), cfg); // snapshot the config this run used
  const state = loadState(dir);
  if (opt['accept-heals']) process.env.QA_NEXUS_ACCEPT_HEALS = '1';
  const exec = withCache(execAdapter(dir, cfg, await loadExtensions(target, cfg)), { dir, target, cfg, noCache: opt['no-cache'], toolVersion: adapterVersion(ROOT, ADAPTERS_DIR) });
  await runTasks(dir, state, exec, {
    concurrency: cfg.concurrency?.maxAdapters ?? 4, retries: cfg.retries?.max ?? 2, timeoutMs: cfg.timeouts?.adapterMs ?? 600_000, budgets: cfg.budgets, runnable: isEngineTask,
  });
  const findings = consolidate(dir);
  const cov = computeCoverage(dir);
  const gate = postGate(dir, cfg, evaluateGate(dir, cfg)); // history + evidence hygiene; re-gates on recurring defects
  const rep = await writeReportsLazy(dir);
  summary(dir, state, findings, cov, gate, rep);
  return gate;
}

function summary(dir, state, findings, cov, gate, rep) {
  const tally = (xs, k) => xs.reduce((a, x) => ({ ...a, [x[k]]: (a[x[k]] ?? 0) + 1 }), {});
  const lines = [
    `run ${state.runId}  (${dir})`,
    `tasks: ${JSON.stringify(tally(state.tasks, 'status'))}`,
    ...state.tasks.filter((t) => t.blocker).map((t) => `  ${t.status.padEnd(7)} ${t.id}: ${t.blocker}`),
    `findings: ${findings.length} ${JSON.stringify(tally(findings, 'severity'))}`,
    `coverage: ${cov.items.tested}/${cov.items.total} items exercised (${cov.items.pct}%)`,
    `gate: ${gate.status}`, ...gate.reasons.map((r) => `  - ${r}`),
    rep.blocked ? `reports: BLOCKED - ${rep.blocked}` : `reports: ${rep.paths?.length ?? 0} files`,
  ];
  const b = budgetStatus(state, {});
  if (b.usedPct != null) lines.push(`tokens: ${b.usedTokens} (${b.usedPct}% of budget)`);
  out(lines.join('\n'), { runDir: dir, tasks: state.tasks, findings: findings.length, coverage: cov.items, gate, reports: rep });
}

const commands = {
  async doctor() {
    const major = Number(process.versions.node.split('.')[0]);
    if (opt.fix) { // download the browser build matching the bundled playwright (works for global installs too)
      let cli; try { cli = join(dirname(createRequire(import.meta.url).resolve('playwright/package.json')), 'cli.js'); } catch { return die('playwright is not installed', 1); }
      if (spawnSync(process.execPath, [cli, 'install', 'chromium'], { stdio: 'inherit' }).status !== 0) die('chromium download failed; retry, or check your network/proxy');
    }
    const tools = toolStatus();
    if (process.argv.includes('--profile')) { // only what this profile needs; everything else is optional
      const cfg = loadConfig();
      const ids = planTasks(opt.profile, { baseUrl: 'http://localhost', config: cfg }).filter((t) => t.kind === 'adapter' && t.status !== 'SKIPPED').map((t) => t.id);
      const d = doctorFor(ids, chromiumToo(tools));
      out([`profile ${opt.profile}: node ${process.versions.node} ${major >= 20 ? 'ok' : 'TOO OLD (need >=20)'}`, 'required:', ...(d.required.length ? d.required : [{ name: '(nothing beyond node)', ok: true }]).map((t) => `  ${t.ok ? 'ok     ' : 'MISSING'} ${t.name}${t.ok ? '' : `  -> ${t.install}`}`),
        'optional (other profiles / richer results):', ...d.optional.map((t) => `  ${t.ok ? 'ok     ' : 'missing'} ${t.name}${t.ok ? '' : `  -> ${t.install}`}`)].join('\n'), { node: process.versions.node, profile: opt.profile, ...d });
      process.exitCode = d.ok && major >= 20 ? 0 : 1;
      return;
    }
    out([`node ${process.versions.node} ${major >= 20 ? 'ok' : 'TOO OLD (need >=20)'}`, `target ${target} ${existsSync(target) ? 'ok' : 'MISSING'}`,
      ...tools.map((t) => `${t.ok ? 'ok     ' : 'missing'} ${t.name}${t.ok ? '' : `  -> ${t.install}`}`)].join('\n'), { node: process.versions.node, tools });
  },
  async tools() {
    const tools = toolStatus();
    out(tools.map((t) => `${t.name.padEnd(11)} ${t.ok ? 'installed' : 'missing'}  install: ${t.install}`).join('\n'), tools);
  },
  async init() {
    const dest = join(qaDir(target), 'config.json');
    if (existsSync(dest)) return out(`config exists: ${dest}`);
    mkdirSync(qaDir(target), { recursive: true });
    copyFileSync(join(ROOT, 'config/default.json'), dest);
    const det = detectHints(target); // fill baseUrl from package.json/compose/.env.example when we can see it
    if (det.baseUrl) writeJson(dest, { ...readJson(dest), baseUrl: det.baseUrl });
    out(`created ${dest}\nAdd ".qa-nexus/" to the target's .gitignore (not done automatically: AUDIT_ONLY).\n${nextSteps(target, det)}`);
  },
  // `test <url | path | github-url | openapi.json | app.apk | flows-dir>`: onboard (ask only what is missing), then `run`.
  async test() {
    const arg = rest[0];
    let r;
    try {
      r = await onboard(arg, { yes: opt.yes, ci: opt.ci, authorizeHost: opt['authorize-host'], baseUrl: opt['base-url'], profile: process.argv.includes('--profile') ? opt.profile : null });
    } catch (e) { if (e instanceof OnboardError) return die(`${e.message}${e.fix ? `\n  fix: ${e.fix}` : ''}`); throw e; }
    for (const n of r.notes) console.error(n);
    let app;
    try {
      if (opt.start && r.startCommand && r.appDown) { console.error(`starting: ${r.startCommand}`); app = await startApp(r.startCommand, r.target, r.baseUrl); }
      const args = [fileURLToPath(import.meta.url), 'run', '--target', r.target, '--profile', r.profile, ...(r.baseUrl ? ['--base-url', r.baseUrl] : []), ...(opt.agents ? ['--agents'] : []), ...(opt.json ? ['--json'] : []), ...(opt.base ? ['--base', opt.base] : [])];
      process.exitCode = spawnSync(process.execPath, args, { stdio: 'inherit' }).status ?? 1;
    } catch (e) { if (e instanceof OnboardError) die(`${e.message}\n  fix: ${e.fix}`); else throw e; } finally { app?.stop(); } // temp targets (URL/API/mobile/GitHub) are kept: the reports live there, the run summary prints the path
  },
  async discover() {
    const inv = discover(target);
    const dir = opt.run ? runDir(target, opt.run) : latestRun(target) ?? runDir(target, newRunId());
    writeJson(join(dir, 'inventory.json'), inv);
    const counts = inv.items.reduce((a, i) => ({ ...a, [i.type]: (a[i.type] ?? 0) + 1 }), {});
    out(`stack: ${JSON.stringify(inv.stack)}\nitems: ${JSON.stringify(counts)}\nconfidence: ${inv.confidence}\nwrote ${join(dir, 'inventory.json')}`, inv);
  },
  async plan() {
    const cfg = withProfile(loadConfig());
    const { dir, state } = await newPlan(cfg);
    writeJson(join(dir, 'config.json'), cfg); // resume reads this snapshot (baseUrl, profile settings)
    out([`run ${state.runId} planned (${opt.profile})`, ...state.tasks.map((t) => `  ${t.status.padEnd(7)} ${t.id}${t.blocker ? ' - ' + t.blocker : ''}`), `resume with: qa-nexus resume --run ${state.runId}`].join('\n'), { runDir: dir, state });
  },
  // config.apps: `--app <name>` tests that app, `--app all` every web app in turn (one run each); without --app the first web app.
  async run() {
    let runs;
    try { const cfg = withProfile(loadConfig()); runs = opt['base-url'] && !opt.app ? [{ name: null, cfg }] : appRuns(cfg, opt.app); } catch (e) { return die(e.message); }
    let pass = true;
    for (const { name, cfg } of runs) {
      for (const u of [cfg.baseUrl, cfg.apiUrl].filter(Boolean)) { const d = authorize({ action: 'navigate', url: u, config: cfg, target: existsSync(qaDir(target)) ? target : undefined, rateLimit: false }); if (!d.allow) die(`${u} refused by policy: ${d.reason}. Add the host to allowedHosts explicitly to test it.`); }
      if (name) console.error(`--- app ${name} (${cfg.baseUrl}${cfg.apiUrl ? `, api ${cfg.apiUrl}` : ''})`);
      // Ports get reused: say what actually answers, and refuse a run whose app does not match config.apps[].expect (regex on the home page).
      const who = cfg.baseUrl ? await identify(cfg.baseUrl, cfg) : null;
      if (who) console.error(`serving: ${who.title ?? `HTTP ${who.status}`}`);
      const expect = cfg.apps?.find((a) => a.name === name)?.expect;
      if (expect && !(who?.html && new RegExp(expect, 'i').test(who.html))) { console.error(`app ${name}: ${cfg.baseUrl} does not serve the expected app (/${expect}/ not found${who?.title ? `; it serves "${who.title}"` : ''}). Skipped.`); pass = false; continue; }
      const { dir } = await newPlan(cfg);
      pass = (await execute(dir, cfg)).pass && pass;
    }
    process.exitCode = pass ? 0 : 1;
  },
  async resume() {
    const dir = currentRun();
    const cfg = { ...loadConfig(), ...readJson(join(dir, 'config.json'), {}) };
    const gate = await execute(dir, cfg);
    process.exitCode = gate.pass ? 0 : 1;
  },
  async verify() {
    // Integrity check of a run: every result has the contract shape, every evidence path exists.
    const dir = currentRun();
    const problems = [];
    for (const r of readResults(dir)) {
      if (!r.adapter || !['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'].includes(r.status) || !Array.isArray(r.tests) || !Array.isArray(r.findings)) problems.push(`bad result shape: ${r.adapter ?? '?'}`);
    }
    for (const f of readJson(join(dir, 'findings.json'), [])) {
      for (const e of f.evidence ?? []) {
        if (isAbsolute(e) || e.includes('..')) problems.push(`${f.id}: evidence path not run-relative: ${e}`);
        else if (!existsSync(join(dir, e))) problems.push(`${f.id}: evidence missing: ${e}`);
      }
    }
    out(problems.length ? problems.join('\n') : 'run verified: results well-formed, all evidence present', { problems });
    process.exitCode = problems.length ? 1 : 0;
  },
  async report() {
    const dir = currentRun();
    const rep = await writeReportsLazy(dir);
    if (rep.blocked) die(`BLOCKED - ${rep.blocked}`, 2);
    out(rep.paths.join('\n'), rep);
  },
  async gate() {
    const dir = currentRun();
    const g = evaluateGate(dir, { ...loadConfig(), ...readJson(join(dir, 'config.json'), {}) });
    out([`gate: ${g.pass ? 'PASS' : 'FAIL'}`, ...g.checks.map((c) => `  ${c.pass ? 'ok' : 'x '} ${c.name}: ${c.actual} (limit ${c.limit})${c.note ? ' - ' + c.note : ''}`)].join('\n'), g);
    process.exitCode = g.pass ? 0 : 1;
  },
  async dashboard() {
    const mod = join(ROOT, 'dashboard/server.mjs');
    if (!existsSync(mod)) die('BLOCKED - dashboard not built: dashboard/server.mjs', 2);
    const m = await import(pathToFileURL(mod));
    const start = m.startDashboard ?? m.start ?? m.default;
    if (typeof start !== 'function') die('BLOCKED - dashboard/server.mjs exports no startDashboard()', 2);
    await start({ target, port: opt.port ? Number(opt.port) : undefined });
  },
  async task() {
    const [id, status] = rest;
    if (!id || !STATUSES.includes(status)) die(`usage: qa-nexus task <id> <${STATUSES.join('|')}> [--blocker TEXT] [--tokens N] [--output PATH]`);
    const dir = currentRun();
    const state = loadState(dir);
    const t = state.tasks.find((x) => x.id === id);
    if (!t) die(`no task "${id}" in run ${state.runId} (have: ${state.tasks.map((x) => x.id).join(', ')})`);
    const now = new Date().toISOString();
    if (status === 'RUNNING') Object.assign(t, { startedAt: now, attempts: (t.attempts ?? 0) + 1 });
    if (['DONE', 'FAILED', 'BLOCKED', 'SKIPPED'].includes(status)) Object.assign(t, { finishedAt: now, durationMs: t.startedAt ? Date.parse(now) - Date.parse(t.startedAt) : null });
    t.status = status;
    if (opt.blocker !== undefined) t.blocker = opt.blocker;
    if (opt.output) t.output = opt.output;
    if (opt.tokens) {
      const n = Number(opt.tokens);
      t.tokens = (t.tokens ?? 0) + n;
      state.budget.usedTokens += n;
    }
    saveState(dir, state);
    const b = budgetStatus(state, loadConfig().budgets);
    out(`${id} -> ${status}${b.warn ? `  (budget ${b.usedPct}% used)` : ''}`, t);
  },
  async providers() {
    const ps = await listProviders();
    out(ps.map((p) => `${p.ok ? 'ok     ' : 'missing'} ${p.id.padEnd(18)} ${p.auto ? 'auto ' : 'named'}  ${p.reason}`).join('\n'), ps);
  },
  async extensions() {
    const e = await loadExtensions(target, loadConfig());
    const view = { agents: e.agents.map(({ name, file }) => ({ name, file })), skills: e.skills.map(({ name, file }) => ({ name, file })), adapters: e.adapters.map(({ id, area, source }) => ({ id, area, source })), providers: e.providers.map((p) => p.id), problems: e.problems };
    out([...view.agents.map((a) => `agent    ${a.name}`), ...view.skills.map((s) => `skill    ${s.name}`), ...view.adapters.map((a) => `adapter  ${a.id} (${a.area})`), ...view.providers.map((p) => `provider ${p}`), ...e.problems.map((p) => `BLOCKED  ${p.reason}`)].join('\n') || 'no extensions', view);
  },
  // `agents run [--provider X] [--max N]`: run PENDING agent tasks (plan with --agents) through a non-Claude-Code provider or any other.
  async agents() {
    if (rest[0] !== 'run') die('usage: qa-nexus agents run [--provider auto|claude-code|codex|gemini|cursor|ollama|openai-compatible|anthropic|gemini-api] [--max N]');
    const dir = currentRun();
    const cfg = { ...loadConfig(), ...readJson(join(dir, 'config.json'), {}) };
    const r = await runAgents(dir, cfg, { provider: opt.provider, max: opt.max ? Number(opt.max) : undefined, target });
    if (!opt.json) console.log(`agents run: provider ${r.provider ?? 'none'}${r.error ? ` (${r.error})` : ''}, ${r.ran.length} task(s)`);
    const findings = consolidate(dir);
    const gate = evaluateGate(dir, cfg);
    summary(dir, r.state, findings, computeCoverage(dir), gate, await writeReportsLazy(dir));
  },
  // `write-test --steps FILE [--check] [--output PATH]`: step list -> Playwright spec in .qa-nexus/tests/ (adapters/web/write-test.mjs).
  async 'write-test'() {
    const f = opt.steps ?? rest[0];
    if (!f) die('usage: qa-nexus write-test --steps <steps.json> [--base-url URL] [--check] [--output PATH]');
    const { readSteps, writeTest } = await import('../adapters/web/write-test.mjs');
    const config = loadConfig();
    let w;
    try { w = writeTest({ target, spec: readSteps(resolve(f)), config, baseUrl: opt['base-url'], out: opt.output }); } catch (e) { die(e.message); }
    if (!opt.check) return out(`wrote ${w.file}`, w);
    if (opt.output) die('--check runs .qa-nexus/tests/ only; drop --output');
    const { run } = await import('../adapters/web/run-regression.mjs');
    const r = await run({ runDir: join(w.dir, '.run'), target, baseUrl: opt['base-url'] ?? config.baseUrl, config: { ...config, regression: { ...config.regression, dir: 'tests' } } });
    out([`wrote ${w.file}`, `${r.status}${r.blocker ? ` - ${r.blocker}` : ''}`, ...r.tests.map((t) => `  ${t.status} ${t.message}`)].join('\n'), { ...w, result: r });
    process.exitCode = r.status === 'PASSED' && !r.tests.some((t) => t.healed) ? 0 : 1; // healed = the steps still hold a broken locator
  },
  // `record [--base-url URL] [--name NAME] [--from FILE]`: playwright codegen (or a saved recording) -> step list + spec (adapters/web/record.mjs).
  async record() {
    const { record, save } = await import('../adapters/web/record.mjs');
    const config = loadConfig(), baseUrl = opt['base-url'] ?? config.baseUrl;
    let r;
    try { r = opt.from ? save({ target, source: readFileSync(resolve(opt.from), 'utf8'), name: opt.name ?? 'recorded test', config, baseUrl }) : record({ target, baseUrl, name: opt.name, config }); } catch (e) { die(e.message); }
    out([...r.warnings.map((w) => `warning: ${w}`), `wrote ${r.stepsFile}`,
      r.file ? `wrote ${r.file}\nnext: qa-nexus write-test --steps ${r.stepsFile} --check` : `spec NOT written; fix these steps, then: qa-nexus write-test --steps ${r.stepsFile} --check\n- ${r.errors.join('\n- ')}`].join('\n'), r);
    if (!r.file) process.exitCode = 1;
  },
  async runs() {
    out(listRuns(target).join('\n') || 'no runs', listRuns(target));
  },
};

// history / impact / publish / intel (orchestrator/intel/cli.mjs)
Object.assign(commands, (await import('../orchestrator/intel/cli.mjs')).default({ target, opt, rest, out, die, currentRun, loadConfig }));
// requirements add|list|cases|rtm (orchestrator/requirements/cli.mjs)
Object.assign(commands, (await import('../orchestrator/requirements/cli.mjs')).default({ target, opt, rest, out, die, currentRun, loadConfig }));
// manual start|status|next|record (orchestrator/manual.mjs)
Object.assign(commands, (await import('../orchestrator/manual.mjs')).default({ target, opt, rest, out, die, currentRun }));

if (!cmd || opt.help || !commands[cmd]) {
  console.log(`qa-nexus <${Object.keys(commands).join('|')}> [--target DIR] [--run ID] [--base-url URL] [--profile ${profileNames().join('|')}] [--agents] [--json]`);
  process.exit(cmd && !opt.help ? 1 : 0);
}
await commands[cmd]();
