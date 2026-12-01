// Shared integration plumbing. Every write is DRY-RUN unless `apply` AND integrations.<name>.enabled === true AND creds are in env.
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readJson, writeJson, qaDir } from '../state.mjs';
import { isOpen } from '../defects.mjs';
import { redact } from '../redact.mjs';
import { audit } from '../audit.mjs';
import { authorize } from '../policy.mjs';

export const cfgOf = (config, name) => ({ enabled: false, ...config?.integrations?.[name] });
export const b64 = (s) => Buffer.from(s).toString('base64');

export async function http(url, { method = 'POST', headers = {}, body } = {}, fetchImpl = fetch) {
  const res = await fetchImpl(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, ok: res.ok, json, text: text.slice(0, 2000) };
}

/** 'live' only when the caller applied, the integration is enabled, and every required env var is set. */
export function mode({ apply, cfg, env, needs = [] }) {
  const missing = needs.filter((k) => !env[k]);
  const d = authorize({ action: 'integration.write', data: { apply, name: '<name>' }, config: { integrations: { '<name>': cfg } } }); // callers audit
  if (!d.allow) return { live: false, reason: d.reason };
  if (missing.length) return { live: false, reason: `missing credentials in env: ${missing.join(', ')}` };
  return { live: true };
}

const SEV = ['S0', 'S1', 'S2', 'S3', 'S4'];
/** Findings worth filing: open, severity at/above integrations.<name>.minSeverity (default S2), and CONFIRMED or VERIFIED. */
export function filable(findings, cfg) {
  const max = SEV.indexOf(cfg.minSeverity ?? 'S2');
  return findings.filter((f) => isOpen(f) && SEV.indexOf(f.severity) <= max && (f.classification === 'CONFIRMED_DEFECT' || f.verification === 'VERIFIED'));
}

export const marker = (fp) => `qa-nexus:fp=${fp}`;
export function issueText(f) {
  const l = (k, v) => (v ? `**${k}:** ${v}\n` : '');
  const body = [`${f.description ?? ''}\n`, l('Severity', `${f.severity} / ${f.priority ?? '-'}`), l('Category', f.category), l('Route', f.route), l('Expected', f.expected), l('Actual', f.actual),
    f.steps?.length ? `**Steps:**\n${f.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n` : '', f.sourceFiles?.length ? l('Source', f.sourceFiles.join(', ')) : '',
    f.evidence?.length ? l('Evidence (local run dir)', f.evidence.join(', ')) : '', `\n<!-- ${marker(f.fingerprint)} defect=${f.id} -->`].join('\n');
  return { title: `[${f.severity}] ${f.title}`.slice(0, 250), body: redact(body) };
}

const storePath = (target) => join(qaDir(target), 'integrations', 'published.json');

/**
 * Create issues in a tracker. tracker = { name, needs(cfg)->envNames, build(f,cfg)->payload, send(payload,cfg,env,ctx)->{key,url} }.
 * Dedupe: a fingerprint already in published.json for this tracker is never filed again (live or dry-run report 'skip-duplicate').
 */
export async function publishIssues(tracker, { target, runDir, config = {}, apply = false, env = process.env, ctx = {} }) {
  const cfg = cfgOf(config, tracker.name);
  const m = mode({ apply, cfg, env, needs: tracker.needs(cfg, env) });
  const store = readJson(storePath(target), {});
  const done = (store[tracker.name] ??= {});
  const items = [];
  for (const f of filable(readJson(join(runDir, 'findings.json'), []), cfg)) {
    const payload = redact(tracker.build(f, cfg));
    const base = { fingerprint: f.fingerprint, findingId: f.id };
    if (done[f.fingerprint]) { items.push({ ...base, action: 'skip-duplicate', existing: done[f.fingerprint] }); audit(target, { integration: tracker.name, action: 'skip-duplicate', mode: m.live ? 'live' : 'dry-run', fingerprint: f.fingerprint }); continue; }
    if (!m.live) { items.push({ ...base, action: 'would-create', payload }); audit(target, { integration: tracker.name, action: 'create', mode: 'dry-run', reason: m.reason, fingerprint: f.fingerprint, payload }); continue; }
    try {
      const r = await tracker.send(tracker.build(f, cfg), cfg, env, ctx);
      done[f.fingerprint] = { key: r.key, url: r.url, at: new Date().toISOString(), findingId: f.id };
      writeJson(storePath(target), store); // persist per issue: a crash mid-run must not cause re-filing
      items.push({ ...base, action: 'created', ...r });
      audit(target, { integration: tracker.name, action: 'create', mode: 'live', ok: true, fingerprint: f.fingerprint, key: r.key, url: r.url });
    } catch (e) {
      items.push({ ...base, action: 'error', error: redact(String(e.message)) });
      audit(target, { integration: tracker.name, action: 'create', mode: 'live', ok: false, fingerprint: f.fingerprint, error: String(e.message) });
    }
  }
  return { name: tracker.name, mode: m.live ? 'live' : 'dry-run', reason: m.reason ?? null, items };
}

export const sha = (s, n) => createHash('sha256').update(s).digest('hex').slice(0, n);
