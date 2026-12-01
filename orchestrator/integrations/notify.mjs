// Generic webhook (Slack-compatible {text}). URL is a secret: env NOTIFY_WEBHOOK_URL. format 'json' adds a structured `run` object.
import { join } from 'node:path';
import { readJson } from '../state.mjs';
import { isOpen } from '../defects.mjs';
import { redact } from '../redact.mjs';
import { audit } from '../audit.mjs';
import { cfgOf, mode, http } from './common.mjs';

export async function publishNotify({ target, runDir, config = {}, apply = false, env = process.env, ctx = {} }) {
  const cfg = cfgOf(config, 'notify');
  const findings = readJson(join(runDir, 'findings.json'), []).filter(isOpen);
  const gate = readJson(join(runDir, 'gate.json'), null), cov = readJson(join(runDir, 'coverage.json'), null);
  const runId = runDir.split('/').at(-1);
  const sev = ['S0', 'S1', 'S2'].map((s) => `${s}:${findings.filter((f) => f.severity === s).length}`).join(' ');
  const top = findings.slice(0, 5).map((f) => `• ${f.severity} ${f.title}`);
  const text = redact([`QA Nexus run ${runId}: ${gate?.status ?? 'no gate'}`, `open findings ${findings.length} (${sev})${cov ? `, coverage ${cov.items.pct}%` : ''}`, ...top].join('\n'));
  const payload = cfg.format === 'json' ? { text, run: { runId, gate: gate?.status ?? null, open: findings.length } } : { text };
  const m = mode({ apply, cfg, env, needs: ['NOTIFY_WEBHOOK_URL'] });
  if (!m.live) { audit(target, { integration: 'notify', action: 'send', mode: 'dry-run', reason: m.reason, payload }); return { name: 'notify', mode: 'dry-run', reason: m.reason, payload }; }
  try {
    const r = await http(env.NOTIFY_WEBHOOK_URL, { body: payload }, ctx.fetch);
    audit(target, { integration: 'notify', action: 'send', mode: 'live', ok: r.ok, status: r.status, payload });
    return { name: 'notify', mode: 'live', status: r.status, ok: r.ok, payload };
  } catch (e) { // never echo the URL: it is the credential
    audit(target, { integration: 'notify', action: 'send', mode: 'live', ok: false, error: String(e.message) });
    return { name: 'notify', mode: 'live', ok: false, error: String(e.message) };
  }
}
