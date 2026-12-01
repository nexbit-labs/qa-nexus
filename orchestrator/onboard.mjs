// `qa-nexus test <target>`: classify what the user pointed at, ask only for missing essentials, and hand back
// {target, profile, baseUrl, services, startCommand, config} for the CLI to run. Never starts an app (that is --start, in the CLI).
// Interactive prompts use node:readline; --yes / --ci / CI=1 / no TTY never prompt (missing essentials become errors with the fix).
import { existsSync, readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, basename, dirname, extname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { spawn, spawnSync } from 'node:child_process';
import { detectHints } from '../bin/qa-nexus-init.mjs';

export class OnboardError extends Error { constructor(message, fix) { super(message); this.fix = fix; } }

const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const GH = /^(?:https?:\/\/github\.com\/|git@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

export function makeAsker({ yes = false, ci = false, env = process.env, input = process.stdin, output = process.stderr } = {}) {
  const interactive = !yes && !ci && !env.CI && !!input.isTTY;
  return { interactive, async ask(q, def = '') {
    if (!interactive) return def;
    const rl = createInterface({ input, output });
    try { return (await rl.question(`${q}${def ? ` [${def}]` : ''} `)).trim() || def; } finally { rl.close(); }
  } };
}

/** What did the user point at? Pure (filesystem reads only). */
export function classifyTarget(arg) {
  if (!arg) throw new OnboardError('no target given', 'qa-nexus test <url | path | github-url | openapi.json | app.apk>');
  const gh = GH.exec(arg);
  if (gh) return { kind: 'github', owner: gh[1], repo: gh[2], url: `https://github.com/${gh[1]}/${gh[2]}.git` };
  if (/^https?:\/\//i.test(arg)) {
    let u; try { u = new URL(arg); } catch { throw new OnboardError(`not a valid URL: ${arg}`, 'use e.g. https://staging.example.com or http://localhost:3000'); }
    return { kind: 'url', url: u.origin, host: u.hostname };
  }
  const p = resolve(arg);
  if (!existsSync(p)) throw new OnboardError(`"${arg}" is not a URL, GitHub repo or existing path`, 'check the path, or pass a URL like http://localhost:3000');
  const ext = extname(p).toLowerCase();
  if (ext === '.apk' || ext === '.ipa' || (ext === '.app' && isDir(p))) return { kind: 'mobile', app: p };
  if (isDir(p)) {
    if (basename(p) === '.maestro' || (isFlowsDir(p))) return { kind: 'mobile', flows: p };
    return { kind: 'repo', dir: p };
  }
  if (['.json', '.yaml', '.yml'].includes(ext)) {
    const t = read(p);
    if (/"?(openapi|swagger)"?\s*:/.test(t)) return { kind: 'api', file: p, openapi: true, yaml: ext !== '.json' };
    if (/"endpoints"\s*:/.test(t)) return { kind: 'api', file: p, openapi: false };
  }
  throw new OnboardError(`don't know how to test "${arg}"`, 'pass a directory, URL, GitHub URL, OpenAPI/contracts .json, .apk/.app or a Maestro flows directory');
}
const isFlowsDir = (d) => { try { const f = readdirSync(d).filter((x) => /\.ya?ml$/.test(x)); return f.length > 0 && f.every((x) => /^\s*appId:/m.test(read(join(d, x)))); } catch { return false; } };

/** Services of a repo: docker-compose services, else package.json packages (root, apps/*, packages/*, services/*, first-level dirs). */
export function analyzeRepo(dir) {
  const services = [];
  const add = (s) => { if (!services.some((x) => x.name === s.name)) services.push(s); };
  let compose = null;
  for (const f of ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml']) if (existsSync(join(dir, f))) { compose = f; break; }
  if (compose) {
    // ponytail: indentation-based scan, not a YAML parser; anchors/extends are ignored. Upgrade to a real parser if reports show misses.
    let name = null, inServices = false, inPorts = false;
    for (const line of read(join(dir, compose)).split('\n')) {
      if (/^services:\s*$/.test(line)) { inServices = true; continue; }
      if (/^\S/.test(line)) inServices = false;
      if (!inServices) continue;
      const s = /^ {2}([\w.-]+):\s*$/.exec(line);
      if (s) { name = s[1]; inPorts = false; add({ name, dir: '.', port: null, baseUrl: null, startCommand: `docker compose up ${name}`, source: compose }); continue; }
      if (/^ {4}ports:\s*$/.test(line)) { inPorts = true; continue; }
      if (inPorts && name) {
        const m = /["']?(?:[\d.]+:)?(\d{2,5}):\d{2,5}["']?/.exec(line);
        if (m && /^\s*-/.test(line)) { const svc = services.find((x) => x.name === name); if (!svc.port) Object.assign(svc, { port: +m[1], baseUrl: `http://localhost:${m[1]}` }); }
        else if (/^ {4}\S/.test(line)) inPorts = false;
      }
    }
  }
  const dirs = [dir];
  for (const g of ['apps', 'packages', 'services', '']) {
    const base = join(dir, g);
    try { for (const e of readdirSync(base, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') dirs.push(join(base, e.name)); } catch { /* no such group */ }
  }
  for (const d of [...new Set(dirs)]) {
    if (!existsSync(join(d, 'package.json'))) continue;
    const h = detectHints(d);
    if (!h.baseUrl && !h.startCommand) continue; // a library, not a service
    const rel = d === dir ? '.' : d.slice(dir.length + 1).replace(/\\/g, '/'); // posix in printed commands: works in sh, cmd and PowerShell
    const svc = { name: d === dir ? basename(dir) : basename(d), dir: rel, port: h.hints[0]?.port ?? null, baseUrl: h.baseUrl, startCommand: h.startCommand ? (rel === '.' ? h.startCommand : `cd ${rel} && ${h.startCommand}`) : null, source: 'package.json' };
    if (!compose || !services.some((s) => s.name === svc.name)) add(svc);
  }
  if (!services.length) { const h = detectHints(dir); if (h.baseUrl || h.startCommand) add({ name: basename(dir), dir: '.', port: h.hints[0]?.port ?? null, baseUrl: h.baseUrl, startCommand: h.startCommand, source: h.hints[0]?.source ?? 'detected' }); }
  const front = services.find((s) => s.baseUrl && /web|front|app|client|ui|site/i.test(s.name)) ?? services.find((s) => s.baseUrl);
  return { services, baseUrl: front?.baseUrl ?? null, startCommand: compose ? 'docker compose up' : (front ?? services[0])?.startCommand ?? null, compose };
}

/** OpenAPI 3 / Swagger 2 JSON -> contracts.json (safe GET endpoints only; mutations stay off). */
export function openapiToContracts(spec) {
  const endpoints = [];
  for (const [path, ops] of Object.entries(spec.paths ?? {})) {
    if (!ops.get || /\{[^}]+\}/.test(path)) continue; // templated paths need real ids: skipped, listed by the caller
    const codes = Object.keys(ops.get.responses ?? {}).filter((c) => /^2\d\d$/.test(c));
    endpoints.push({ method: 'GET', path, status: Number(codes[0] ?? 200), maxMs: 800 });
  }
  return { endpoints };
}

function tempTarget(prefix) { return mkdtempSync(join(tmpdir(), `qa-nexus-${prefix}-`)); }

async function authorizeHost(host, o) {
  if (LOCAL.has(host)) return;
  const env = o.env ?? process.env;
  const granted = o.authorizeHost ?? env.QA_NEXUS_AUTHORIZE_HOST;
  if (granted === host) return;
  if (granted) throw new OnboardError(`--authorize-host "${granted}" does not match target host "${host}"`, `qa-nexus test ${o.arg} --authorize-host ${host}`);
  const a = o.asker ?? makeAsker(o);
  if (a.interactive) {
    const ans = await a.ask(`Remote host ${host}. Do you own it or have written permission to test it? QA Nexus only sends read-only requests. [y/N]`, 'n');
    if (/^y/i.test(ans)) return;
    throw new OnboardError(`not authorized to test ${host}`, 'only test hosts you own or are allowed to test');
  }
  throw new OnboardError(`${host} is not a local host and is not authorized (--yes/--ci never authorize remote hosts)`, `qa-nexus test ${o.arg} --authorize-host ${host}   (or set QA_NEXUS_AUTHORIZE_HOST=${host})`);
}

export async function cloneRepo(c, dest) {
  // No secrets: clean env, no prompts, no hooks. Falls back to the user's own `gh` login for private repos.
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, GIT_TERMINAL_PROMPT: '0' };
  let r = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', 'clone', '--depth', '1', '--', c.url, dest], { env, encoding: 'utf8' });
  if (r.status !== 0) r = spawnSync('gh', ['repo', 'clone', `${c.owner}/${c.repo}`, dest, '--', '--depth', '1'], { encoding: 'utf8' });
  if (r.status !== 0) throw new OnboardError(`could not clone ${c.owner}/${c.repo}: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`, `gh auth login   (private repo)  or check https://github.com/${c.owner}/${c.repo} exists`);
}

export async function probe(url, ms = 2000) {
  try { await fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'manual' }); return true; } catch { return false; }
}

/** Merge a config patch into <target>/.qa-nexus/config.json (created if absent). */
export function writeConfig(target, patch) {
  const f = join(target, '.qa-nexus', 'config.json');
  let cur = {}; try { cur = JSON.parse(read(f) || '{}'); } catch { throw new OnboardError(`${f} is not valid JSON`, `fix or delete ${f}`); }
  const hosts = [...new Set([...(cur.allowedHosts ?? []), ...(patch.allowedHosts ?? [])])];
  const next = { ...cur, ...patch, allowedHosts: hosts.length ? hosts : undefined, profiles: { ...cur.profiles, ...patch.profiles } };
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(next, null, 2) + '\n');
}

/**
 * o: { yes, ci, env, authorizeHost, baseUrl, profile, asker, clone, probe }. Returns
 * { kind, target, profile, baseUrl, services, startCommand, notes, cleanup }. Throws OnboardError (message + fix).
 */
export async function onboard(arg, o = {}) {
  const c = classifyTarget(arg);
  o = { ...o, arg };
  const env = o.env ?? process.env;
  const asker = o.asker ?? makeAsker(o);
  const given = o.baseUrl ?? env.QA_NEXUS_BASE_URL ?? null;
  const notes = [];
  const r = { kind: c.kind, target: null, profile: o.profile ?? null, baseUrl: null, services: [], startCommand: null, notes, cleanup: () => {} };
  const tmp = (p) => { const d = tempTarget(p); r.cleanup = () => rmSync(d, { recursive: true, force: true }); return d; };
  const checkBase = async (url) => { const h = new URL(url).hostname; await authorizeHost(h, o); return h; };

  if (c.kind === 'url') {
    await authorizeHost(c.host, o);
    r.target = tmp('url'); r.baseUrl = c.url;
    r.profile ??= 'url-probe';
    writeConfig(r.target, { baseUrl: c.url, allowedHosts: [c.host], profiles: { 'url-probe': { extends: 'smoke', adapters: ['web.crawl', 'api.contract'], description: 'URL only: crawl, security headers, API probe' } } });
    notes.push(`URL-only run against ${c.url}: crawl + headers + API probe, read-only.`);
  } else if (c.kind === 'github') {
    r.target = tmp('gh');
    await (o.clone ?? cloneRepo)(c, join(r.target, 'repo'));
    r.target = join(r.target, 'repo');
    const root = dirname(r.target); r.cleanup = () => rmSync(root, { recursive: true, force: true });
    r.profile ??= 'static-scan';
    writeConfig(r.target, { profiles: { 'static-scan': { extends: 'smoke', adapters: ['security.static'], agents: 'derived', description: 'static adapters only' } } });
    notes.push(`Cloned ${c.owner}/${c.repo} (shallow, no hooks, no secrets). Static discovery and static adapters only; the app is not started.`);
  } else if (c.kind === 'repo') {
    r.target = c.dir;
    const a = analyzeRepo(c.dir);
    r.services = a.services; r.startCommand = a.startCommand;
    let base = given ?? a.baseUrl;
    if (!given && !a.baseUrl && asker.interactive) base = (await asker.ask('No app URL detected. Base URL of the running app (blank = static checks only)?', '')) || null;
    if (base) { await checkBase(base); r.baseUrl = base; }
    r.profile ??= base ? 'standard' : 'quick';
    if (a.services.length > 1) notes.push(`${a.services.length} services:\n${a.services.map((s) => `  ${s.name.padEnd(14)} ${s.baseUrl ?? '(no port detected)'}  ${s.startCommand ?? ''}`).join('\n')}`);
    if (r.baseUrl) {
      const up = await (o.probe ?? probe)(r.baseUrl);
      if (!up) {
        notes.push(a.startCommand ? `App is not running at ${r.baseUrl}. Start it yourself: ${a.startCommand}   (or re-run with --start)` : `App is not running at ${r.baseUrl}. Start it, then re-run.`);
        r.appDown = true;
      }
    } else notes.push(`No baseUrl: static checks only. ${a.startCommand ? `To test the running app: ${a.startCommand}, then qa-nexus test ${arg} --base-url <url>` : 'Pass --base-url <url> to test a running app.'}`);
    const cfg = { allowedHosts: a.services.map((s) => s.baseUrl && new URL(s.baseUrl).hostname).filter(Boolean) };
    if (r.baseUrl) cfg.baseUrl = r.baseUrl;
    if (a.services.length > 1 || a.services.some((s) => s.baseUrl)) cfg.services = a.services.map(({ name, dir, baseUrl, startCommand }) => ({ name, dir, baseUrl, startCommand }));
    if (cfg.baseUrl || cfg.services) writeConfig(r.target, cfg);
  } else if (c.kind === 'api') {
    r.target = tmp('api');
    if (c.openapi) {
      if (c.yaml) throw new OnboardError('YAML OpenAPI is not read directly (stdlib only)', `npx --yes swagger-cli bundle ${arg} -o openapi.json -t json   then: qa-nexus test openapi.json`);
      const spec = JSON.parse(read(c.file));
      const k = openapiToContracts(spec);
      const skipped = Object.entries(spec.paths ?? {}).filter(([p, ops]) => ops.get && /\{[^}]+\}/.test(p)).length;
      if (!k.endpoints.length) throw new OnboardError('no plain GET endpoints in this OpenAPI file', 'add a contracts.json (see tests/fixtures/app/contracts.json) and run: qa-nexus test contracts.json');
      mkdirSync(join(r.target, '.qa-nexus'), { recursive: true });
      writeFileSync(join(r.target, '.qa-nexus', 'contracts.json'), JSON.stringify(k, null, 2));
      notes.push(`OpenAPI -> ${k.endpoints.length} GET contract(s)${skipped ? `, ${skipped} templated path(s) skipped (need real ids)` : ''}. Non-GET operations are never sent.`);
    } else { mkdirSync(join(r.target, '.qa-nexus'), { recursive: true }); writeFileSync(join(r.target, '.qa-nexus', 'contracts.json'), read(c.file)); }
    let base = given;
    if (!base) base = (await asker.ask('Base URL of the running API (blank = nothing to call)?', '')) || null;
    if (base) { await checkBase(base); r.baseUrl = base; writeConfig(r.target, { baseUrl: base, allowedHosts: [new URL(base).hostname] }); }
    else notes.push('No base URL: contracts cannot be called. Pass --base-url http://localhost:PORT');
    r.profile ??= 'api';
  } else if (c.kind === 'mobile') {
    r.target = tmp('mobile');
    if (c.flows) symlinkSync(c.flows, join(r.target, '.maestro'));
    else writeConfig(r.target, { mobile: { app: c.app } });
    r.profile ??= 'mobile';
    notes.push(c.flows ? `Maestro flows: ${c.flows}. Needs a booted emulator/simulator with the app installed.` : `App ${c.app}: install it on an emulator/simulator, add Maestro flows in a .maestro/ directory, then: qa-nexus test <flows-dir>`);
  }
  return r;
}

/** --start: run the detected command, wait for the URL (<= timeoutMs), return {stop}. Only ever called when the user passed --start. */
export async function startApp(cmd, cwd, url, { timeoutMs = 60_000, probeFn = probe } = {}) {
  const child = spawn('sh', ['-c', cmd], { cwd, detached: true, stdio: 'ignore' });
  const stop = () => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ } };
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await probeFn(url)) return { stop };
    await new Promise((res) => setTimeout(res, 1000));
  }
  stop();
  throw new OnboardError(`app did not answer at ${url} within ${timeoutMs / 1000}s after: ${cmd}`, `start it yourself (${cmd}), then re-run without --start`);
}

// ---- doctor --profile ----
const PW = ['playwright'];
export const ADAPTER_TOOLS = {
  'web.crawl': { need: PW }, 'web.auth': { need: PW }, 'web.visual': { need: PW }, 'web.matrix': { need: PW }, 'web.rbac': { need: PW }, 'web.gen-regression': { need: PW },
  'performance.lighthouse': { need: ['lighthouse'] }, 'performance.k6': { need: ['k6'] },
  'mobile.maestro': { need: ['maestro'], any: ['adb', 'xcrun'] },
  'security.static': { want: ['semgrep', 'trivy', 'gitleaks'] }, 'content.spell': {}, 'api.contract': {},
};

/** Split tool statuses into what this profile's adapters need vs optional extras. tools = [{name, ok, install}]. */
export function doctorFor(adapterIds, tools) {
  const need = new Set(), want = new Set();
  for (const id of adapterIds) { const t = ADAPTER_TOOLS[id] ?? {}; (t.need ?? []).forEach((x) => need.add(x)); (t.any ?? []).forEach((x) => want.add(x)); (t.want ?? []).forEach((x) => want.add(x)); }
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  const required = [...need].map((n) => by[n]).filter(Boolean);
  const optional = tools.filter((t) => !need.has(t.name) && t.name !== 'node');
  return { required, optional, ok: required.every((t) => t.ok) };
}
