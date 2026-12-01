// Read-only: pull unresolved Sentry issues and correlate with this run's findings (route / source file match).
// Config: integrations.sentry {enabled, baseUrl='https://sentry.io', org, project}. Env: SENTRY_AUTH_TOKEN. Not enabled -> shows the request only.
import { join, basename } from 'node:path';
import { readJson, writeJson } from '../state.mjs';
import { isOpen } from '../defects.mjs';
import { audit } from '../audit.mjs';
import { cfgOf, http } from './common.mjs';

export function correlate(issues, findings) {
  const out = [];
  for (const i of issues) {
    const hay = `${i.title} ${i.culprit ?? ''} ${i.metadata?.filename ?? ''} ${i.metadata?.value ?? ''}`.toLowerCase();
    for (const f of findings) {
      const hit = f.route && f.route.length > 1 && hay.includes(f.route.toLowerCase()) ? `route ${f.route}` : (f.sourceFiles ?? []).map((s) => basename(String(s).replace(/:\d+.*$/, ''))).find((b) => hay.includes(b.toLowerCase()));
      if (hit) out.push({ findingId: f.id, sentryIssue: i.shortId ?? i.id, title: i.title, count: Number(i.count) || null, permalink: i.permalink ?? null, reason: hit.startsWith('route') ? hit : `source ${hit}` });
    }
  }
  return out;
}

export async function publishSentry({ target, runDir, config = {}, env = process.env, ctx = {} }) {
  const cfg = cfgOf(config, 'sentry'), base = (cfg.baseUrl ?? 'https://sentry.io').replace(/\/$/, '');
  const url = `${base}/api/0/projects/${cfg.org ?? '<org>'}/${cfg.project ?? '<project>'}/issues/?query=is%3Aunresolved`;
  if (cfg.enabled !== true || !env.SENTRY_AUTH_TOKEN || !cfg.org || !cfg.project) {
    const reason = cfg.enabled !== true ? 'integration not enabled' : !env.SENTRY_AUTH_TOKEN ? 'missing credentials in env: SENTRY_AUTH_TOKEN' : 'integrations.sentry.org/project not set';
    audit(target, { integration: 'sentry', action: 'read', mode: 'dry-run', reason, url });
    return { name: 'sentry', mode: 'dry-run', reason, request: { method: 'GET', url } };
  }
  try {
    const r = await http(url, { method: 'GET', headers: { authorization: `Bearer ${env.SENTRY_AUTH_TOKEN}` } }, ctx.fetch);
    audit(target, { integration: 'sentry', action: 'read', mode: 'live', ok: r.ok, status: r.status, url });
    if (!r.ok) return { name: 'sentry', mode: 'live', ok: false, status: r.status };
    const findings = readJson(join(runDir, 'findings.json'), []).filter(isOpen);
    const correlations = correlate(Array.isArray(r.json) ? r.json : [], findings);
    writeJson(join(runDir, 'sentry.json'), { fetchedAt: new Date().toISOString(), issues: r.json.length, correlations });
    return { name: 'sentry', mode: 'live', ok: true, issues: r.json.length, correlations };
  } catch (e) { audit(target, { integration: 'sentry', action: 'read', mode: 'live', ok: false, error: String(e.message) }); return { name: 'sentry', mode: 'live', ok: false, error: String(e.message) }; }
}
