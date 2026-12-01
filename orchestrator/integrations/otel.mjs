// Export a run as OTLP/JSON spans (root = run, children = tasks/adapters). Always written to <runDir>/otel.json;
// POSTed to integrations.otel.endpoint (+/v1/traces) only when enabled + --apply. Optional env OTEL_EXPORTER_OTLP_HEADERS="k=v,k2=v2".
import { join } from 'node:path';
import { readJson, writeJson } from '../state.mjs';
import { readResults } from '../defects.mjs';
import { audit } from '../audit.mjs';
import { cfgOf, mode, http, sha } from './common.mjs';

const ns = (iso) => String(BigInt(Date.parse(iso)) * 1_000_000n);
const attr = (k, v) => ({ key: k, value: typeof v === 'number' ? { intValue: String(Math.round(v)) } : { stringValue: String(v) } });

export function buildSpans(runDir) {
  const state = readJson(join(runDir, 'state.json'), {}), runId = state.runId ?? runDir.split('/').at(-1);
  const traceId = sha(runId, 32), root = sha(`${runId}/root`, 16);
  const start = state.createdAt ?? new Date().toISOString();
  const spans = [];
  const seen = new Set();
  const add = (name, s, e, kind, attrs, status) => spans.push({ traceId, spanId: sha(`${runId}/${kind}/${name}`, 16), parentSpanId: root, name, kind: 1, startTimeUnixNano: ns(s), endTimeUnixNano: ns(e), attributes: attrs, status: { code: status === 'FAILED' ? 2 : 1 } });
  for (const t of state.tasks ?? []) {
    if (!t.startedAt) continue;
    seen.add(t.id);
    add(t.id, t.startedAt, t.finishedAt ?? t.startedAt, 'task', [attr('qa.task.kind', t.kind), attr('qa.task.status', t.status), ...(t.tokens ? [attr('qa.task.tokens', t.tokens)] : [])], t.status);
  }
  for (const r of readResults(runDir)) {
    if (seen.has(r.adapter) || !r.startedAt) continue;
    add(r.adapter, r.startedAt, new Date(Date.parse(r.startedAt) + (r.durationMs ?? 0)).toISOString(), 'adapter', [attr('qa.adapter.status', r.status), attr('qa.tests', r.tests?.length ?? 0), attr('qa.findings', r.findings?.length ?? 0)], r.status);
  }
  const end = new Date(Math.max(Date.parse(state.updatedAt ?? start), ...spans.map((s) => Number(BigInt(s.endTimeUnixNano) / 1_000_000n)))).toISOString();
  const gate = readJson(join(runDir, 'gate.json'), null);
  spans.unshift({ traceId, spanId: root, name: `qa-nexus run ${runId}`, kind: 1, startTimeUnixNano: ns(start), endTimeUnixNano: ns(end), attributes: [attr('qa.run.id', runId), attr('qa.profile', state.profile ?? ''), attr('qa.gate', gate?.status ?? 'none')], status: { code: gate && !gate.pass ? 2 : 1 } });
  return { resourceSpans: [{ resource: { attributes: [attr('service.name', 'qa-nexus')] }, scopeSpans: [{ scope: { name: 'qa-nexus' }, spans }] }] };
}

export async function publishOtel({ target, runDir, config = {}, apply = false, env = process.env, ctx = {} }) {
  const cfg = cfgOf(config, 'otel'), payload = buildSpans(runDir), file = join(runDir, 'otel.json');
  writeJson(file, payload);
  audit(target, { integration: 'otel', action: 'write-file', mode: 'local', file });
  if (!cfg.endpoint) return { name: 'otel', mode: 'file', file, spans: payload.resourceSpans[0].scopeSpans[0].spans.length };
  const m = mode({ apply, cfg, env });
  if (!m.live) { audit(target, { integration: 'otel', action: 'export', mode: 'dry-run', reason: m.reason, url: cfg.endpoint }); return { name: 'otel', mode: 'dry-run', reason: m.reason, file, endpoint: cfg.endpoint }; }
  const headers = Object.fromEntries((env.OTEL_EXPORTER_OTLP_HEADERS ?? '').split(',').filter(Boolean).map((kv) => kv.split(/=(.*)/s).slice(0, 2)));
  try {
    const r = await http(`${cfg.endpoint.replace(/\/$/, '')}/v1/traces`, { headers, body: payload }, ctx.fetch);
    audit(target, { integration: 'otel', action: 'export', mode: 'live', ok: r.ok, status: r.status, url: cfg.endpoint });
    return { name: 'otel', mode: 'live', ok: r.ok, status: r.status, file };
  } catch (e) { audit(target, { integration: 'otel', action: 'export', mode: 'live', ok: false, error: String(e.message) }); return { name: 'otel', mode: 'live', ok: false, error: String(e.message), file }; }
}
