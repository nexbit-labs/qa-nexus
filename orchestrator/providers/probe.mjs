// Tiny real-provider check: classify ONE fixture finding with a hard 500-token output cap. Run: node orchestrator/providers/probe.mjs [id...]
// Paid HTTP providers run only if their key is already in env (never printed); a missing CLI/key/daemon is reported BLOCKED with the reason.
import { listProviders, resolveProvider } from './index.mjs';
import { CLASSIFICATIONS } from '../../sdk/schemas.mjs';
import { tmpdir } from 'node:os';

const PROMPT = `Classify this QA finding. Reply with ONE JSON object only, no prose: {"classification":"<one of ${CLASSIFICATIONS.join('|')}>","severity":"S0|S1|S2|S3|S4"}
Finding: GET /ping with a malformed header returns HTTP 500 and a stack trace including file paths. Reproduced twice.`;

export async function probe(ids) {
  const rows = [];
  for (const a of await listProviders()) {
    if (ids?.length && !ids.includes(a.id)) continue;
    if (!a.ok) { rows.push({ id: a.id, status: 'BLOCKED', reason: a.reason }); continue; }
    const { provider } = await resolveProvider(a.id);
    const t0 = Date.now();
    const r = await provider.runAgent({ agentFile: '', task: { id: 'probe' }, runDir: tmpdir(), budget: { maxTokens: 500 }, prompt: PROMPT, signal: AbortSignal.timeout(120_000) });
    let valid = false;
    try { const j = JSON.parse(/\{[\s\S]*\}/.exec(r.output)?.[0] ?? ''); valid = CLASSIFICATIONS.includes(j.classification) && /^S[0-4]$/.test(j.severity); } catch { /* invalid */ }
    rows.push({ id: a.id, status: r.status, tokens: r.tokens, ms: Date.now() - t0, valid, ...(r.blocker ? { reason: r.blocker } : {}) });
  }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(await probe(process.argv.slice(2)), null, 1));
