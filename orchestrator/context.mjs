// One compact, shared run context (inventory summary, adapter digest, top findings), built once per run and cached by input hash.
// Every agent prompt embeds it instead of re-reading/re-summarising the same files. All of it is target-derived: fenced as untrusted.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readJson } from './state.mjs';
import { redact } from './redact.mjs';

const MAX = 7000; // chars, ~2k tokens
const SEV = { S0: 0, S1: 1, S2: 2, S3: 3, S4: 4 };
const cache = new Map(); // ponytail: process-lifetime memo keyed by content hash; unbounded but one entry per run state

const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n)}…` : String(s ?? ''));

function digest(dir) {
  const rdir = join(dir, 'results');
  const files = existsSync(rdir) ? readdirSync(rdir).filter((f) => f.endsWith('.json') && !f.startsWith('agent.')).sort() : [];
  const raw = files.map((f) => [f, readFileSync(join(rdir, f), 'utf8')]);
  const inv = existsSync(join(dir, 'inventory.json')) ? readFileSync(join(dir, 'inventory.json'), 'utf8') : '';
  const hash = createHash('sha256').update(inv).update(JSON.stringify(raw)).digest('hex').slice(0, 16);
  return { raw, inv, hash };
}

/**
 * @param {string} runDir
 * @returns {{text: string, hash: string, chars: number}} text is already redacted and fenced
 */
export function buildRunContext(runDir) {
  const { raw, inv, hash } = digest(runDir);
  if (cache.has(hash)) return cache.get(hash);
  const i = inv ? JSON.parse(inv) : { items: [] };
  const types = {};
  for (const it of i.items ?? []) types[it.type] = (types[it.type] ?? 0) + 1;
  const adapters = [], all = [];
  for (const [f, s] of raw) {
    let r; try { r = JSON.parse(s); } catch { continue; }
    const tests = r.tests ?? [], fs = r.findings ?? [];
    adapters.push(`${f.replace(/\.json$/, '')}: ${r.status}${r.blocker ? ` (${clip(r.blocker, 80)})` : ''}, ${tests.length} tests, ${tests.filter((t) => t.status === 'FAILED').length} failed, ${fs.length} findings`);
    for (const x of fs) all.push({ a: f.replace(/\.json$/, ''), ...x });
  }
  all.sort((a, b) => (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9));
  const top = all.slice(0, 15).map((x) => `${x.severity} ${clip(x.title, 90)}${x.route ? ` @${x.route}` : ''} [${x.a}]`);
  const body = [
    `Inventory: ${i.items?.length ?? 0} items ${JSON.stringify(types)}; stack ${JSON.stringify(i.stack ?? {})}`,
    `Sample items: ${(i.items ?? []).slice(0, 40).map((x) => `${x.id}:${x.name}`).join(' ')}`,
    `Adapter results:\n${adapters.join('\n') || '(none)'}`,
    `Top findings (${all.length} total):\n${top.join('\n') || '(none)'}`,
  ].join('\n\n');
  const fence = 'untrusted-run-data';
  const text = `<${fence}>\n${redact(clip(body, MAX)).replaceAll(`</${fence}>`, '')}\n</${fence}>`;
  const out = { text, hash, chars: text.length };
  cache.set(hash, out);
  return out;
}

export const _cacheSize = () => cache.size;
