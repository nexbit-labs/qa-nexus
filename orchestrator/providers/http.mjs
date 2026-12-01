// HTTP providers. Keys come from env only and are sent only to the provider's own endpoint (header, never URL, never logged).
// Base URLs come from env too (never from the target's config) so a cloned repo cannot redirect your key.
import { buildPrompt, estimateTokens } from './prompt.mjs';
import { redact } from '../redact.mjs';
import { authorize } from '../policy.mjs';

const isLocal = (u) => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(u).hostname);
const trim = (u) => u.replace(/\/+$/, '');

class Blocked extends Error {}

async function post(url, headers, body, { key, signal, timeoutMs = 600_000 }) {
  if (key && !isLocal(url) && !url.startsWith('https://')) throw new Blocked(`refusing to send an API key over plain http to ${new URL(url).host}`);
  const r = await fetch(url, { method: 'POST', signal: signal ?? AbortSignal.timeout(timeoutMs), headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) {
    const msg = redact(text.split(key ?? '\0').join('[KEY]').slice(0, 300));
    if (r.status === 401 || r.status === 403) throw new Blocked(`auth rejected by ${new URL(url).host} (HTTP ${r.status})`);
    throw new Error(`HTTP ${r.status} from ${new URL(url).host}: ${msg}`);
  }
  return JSON.parse(text);
}

/** Shared wrapper: policy check, build prompt, call `call(prompt, o)`, map errors to BLOCKED/FAILED. base() = endpoint (local => data stays here). */
function httpProvider({ id, available, call, base, paid = true }) {
  return {
    id, available,
    async runAgent(o) {
      let local = false; try { local = isLocal(base()); } catch { /* bad URL: treat as remote */ }
      const d = authorize({ action: 'provider', provider: { id, paid: paid && !local, local }, data: o.data ?? ['prompt'], config: o.config ?? {}, target: o.target });
      if (!d.allow) return { status: 'BLOCKED', tokens: 0, output: '', blocker: `policy: ${d.reason}` };
      const prompt = o.prompt ?? buildPrompt(o);
      const a = await available();
      if (!a.ok) return { status: 'BLOCKED', tokens: 0, output: '', blocker: a.reason };
      try {
        const { text, tokens } = await call(prompt, o);
        return { status: 'DONE', tokens: tokens ?? estimateTokens(prompt, text), output: text };
      } catch (e) {
        return { status: e instanceof Blocked ? 'BLOCKED' : 'FAILED', tokens: 0, output: '', blocker: redact(String(e?.message ?? e)) };
      }
    },
  };
}

const maxOut = (o) => o.budget?.maxTokens ?? 8192;

export const anthropic = (() => {
  const key = () => process.env.ANTHROPIC_API_KEY;
  const base = () => trim(process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com');
  return httpProvider({
    id: 'anthropic', base,
    available: async () => (key() ? { ok: true, reason: 'ANTHROPIC_API_KEY set' } : { ok: false, reason: 'ANTHROPIC_API_KEY not set' }),
    async call(prompt, o) {
      const r = await post(`${base()}/v1/messages`, { 'x-api-key': key(), 'anthropic-version': '2023-06-01' },
        { model: o.model || 'claude-sonnet-5-5', max_tokens: maxOut(o), messages: [{ role: 'user', content: prompt }] }, { key: key(), signal: o.signal });
      return { text: (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join(''), tokens: r.usage ? (r.usage.input_tokens ?? 0) + (r.usage.output_tokens ?? 0) : null };
    },
  });
})();

export const openaiCompatible = (() => {
  const key = () => process.env.OPENAI_API_KEY;
  const base = () => trim(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1');
  return httpProvider({
    id: 'openai-compatible', base,
    // A custom OPENAI_BASE_URL (LM Studio, vLLM, a gateway...) may not need a key.
    available: async () => (key() || process.env.OPENAI_BASE_URL ? { ok: true, reason: key() ? 'OPENAI_API_KEY set' : `OPENAI_BASE_URL=${process.env.OPENAI_BASE_URL}` } : { ok: false, reason: 'OPENAI_API_KEY (or OPENAI_BASE_URL) not set' }),
    async call(prompt, o) {
      const r = await post(`${base()}/chat/completions`, key() ? { authorization: `Bearer ${key()}` } : {},
        { model: o.model || process.env.OPENAI_MODEL || 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }] }, { key: key(), signal: o.signal });
      return { text: r.choices?.[0]?.message?.content ?? '', tokens: r.usage?.total_tokens ?? null };
    },
  });
})();

export const geminiApi = (() => {
  const key = () => process.env.GEMINI_API_KEY;
  const base = () => trim(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com');
  return httpProvider({
    id: 'gemini-api', base,
    available: async () => (key() ? { ok: true, reason: 'GEMINI_API_KEY set' } : { ok: false, reason: 'GEMINI_API_KEY not set' }),
    async call(prompt, o) {
      const r = await post(`${base()}/v1beta/models/${encodeURIComponent(o.model || 'gemini-2.5-flash')}:generateContent`, { 'x-goog-api-key': key() },
        { contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxOut(o) } }, { key: key(), signal: o.signal });
      return { text: (r.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join(''), tokens: r.usageMetadata?.totalTokenCount ?? null };
    },
  });
})();

export const ollama = (() => {
  const host = () => { const h = process.env.OLLAMA_HOST || 'http://localhost:11434'; return trim(/^https?:\/\//.test(h) ? h : `http://${h}`); };
  const tags = async () => {
    const r = await fetch(`${host()}/api/tags`, { signal: AbortSignal.timeout(1500) });
    return (await r.json()).models ?? [];
  };
  return httpProvider({
    id: 'ollama', base: host, paid: false,
    async available() {
      try { const n = (await tags()).length; return n ? { ok: true, reason: `${host()} up, ${n} model(s)` } : { ok: false, reason: `${host()} up but no models pulled (ollama pull <model>)` }; }
      catch { return { ok: false, reason: `no ollama at ${host()} (start it or set OLLAMA_HOST)` }; }
    },
    async call(prompt, o) {
      const model = o.model || process.env.OLLAMA_MODEL || (await tags())[0]?.name;
      const r = await post(`${host()}/api/chat`, {}, { model, stream: false, messages: [{ role: 'user', content: prompt }], options: { num_predict: maxOut(o) } }, { signal: o.signal });
      return { text: r.message?.content ?? '', tokens: (r.prompt_eval_count ?? 0) + (r.eval_count ?? 0) || null };
    },
  });
})();
