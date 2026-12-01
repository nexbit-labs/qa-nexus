// Providers that shell out to an installed agent CLI. They use the user's own CLI login; no key handling here.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { buildPrompt, estimateTokens } from './prompt.mjs';
import { redact } from '../redact.mjs';
import { readJson } from '../state.mjs';
import { authorize } from '../policy.mjs';

const MAX_OUT = 4 << 20;

/** @param {string} bin @returns {boolean} true when an executable named bin is on PATH */
export const onPath = (bin) => (process.env.PATH ?? '').split(delimiter).some((d) => d && existsSync(join(d, bin)));

function exec(bin, args, { input, cwd, signal }) {
  return new Promise((resolve) => {
    const p = spawn(bin, args, { cwd, signal, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => { if (stdout.length < MAX_OUT) stdout += d; });
    p.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    p.stdin.on('error', () => {}); // CLI exited before reading stdin
    p.on('error', (e) => resolve({ code: -1, stdout, stderr: e.message }));
    p.on('close', (code) => resolve({ code, stdout, stderr }));
    p.stdin.end(input ?? '');
  });
}

/**
 * @param {{id: string, bin: string, install: string, args: (o: {model?: string|null, prompt: string, source: boolean}) => string[], stdin?: (prompt: string) => string}} d
 * @returns {import('./index.mjs').Provider}
 */
function cliProvider({ id, bin, install, args, stdin, parse }) {
  return {
    id,
    async available() {
      return onPath(bin) ? { ok: true, reason: `${bin} found on PATH` } : { ok: false, reason: `${bin} not on PATH (${install})` };
    },
    async runAgent(o) {
      if (!onPath(bin)) return { status: 'BLOCKED', tokens: 0, output: '', blocker: `${bin} not on PATH (${install})` };
      const pol = (data) => authorize({ action: 'provider', provider: { id, paid: false, local: false }, data, config: o.config ?? {}, target: o.target });
      const d = pol(o.data ?? ['prompt']);
      if (!d.allow) return { status: 'BLOCKED', tokens: 0, output: '', blocker: `policy: ${d.reason}` };
      // Agent CLIs can read files themselves, so they start in the target only when ai.dataPolicy allows "source".
      // ponytail: otherwise an empty temp cwd (+ no file tools for claude); a CLI can still read absolute paths, use ollama for strict isolation.
      const source = pol(['source']).allow;
      const prompt = o.prompt ?? buildPrompt(o);
      const cwd = source ? readJson(join(o.runDir, 'state.json'), {}).target ?? process.cwd() : mkdtempSync(join(tmpdir(), 'qan-agent-'));
      const r = await exec(bin, args({ model: o.model, prompt, source }), { input: stdin ? stdin(prompt) : '', cwd, signal: o.signal });
      const p = parse?.(r.stdout); // CLI-reported usage/errors when the CLI has a JSON mode
      if (p?.blocker) return { status: 'BLOCKED', tokens: 0, output: '', blocker: redact(p.blocker) };
      if (p) r.stdout = p.text;
      const tokens = p?.tokens ?? estimateTokens(prompt, r.stdout);
      if (r.code !== 0) return { status: 'FAILED', tokens, output: r.stdout, blocker: redact(`${bin} exit ${r.code}: ${r.stderr.trim().split('\n').pop()}`) };
      return { status: 'DONE', tokens, output: r.stdout };
    },
  };
}

const m = (flag, model) => (model ? [flag, model] : []);

// `--output-format json` gives measured usage (self-reported/estimated counts undercount ~2x) and a typed auth error.
function parseClaude(out) {
  let j; try { j = JSON.parse(out); } catch { return null; }
  if (j?.type !== 'result') return null;
  if (j.is_error) return /authenticate|OAuth|log ?in|expired/i.test(j.result ?? '') ? { blocker: `claude not signed in: ${j.result} (run: claude /login)` } : { text: '' };
  const u = j.usage ?? {};
  return { text: j.result ?? '', tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) || null };
}
export const claudeCode = cliProvider({ id: 'claude-code', bin: 'claude', install: 'https://claude.com/claude-code', parse: parseClaude,
  args: ({ model, source }) => ['-p', '--output-format', 'json', ...m('--model', model), ...(source ? ['--allowedTools', 'Read,Grep,Glob'] : ['--disallowedTools', 'Read,Grep,Glob,Bash,Edit,Write,WebFetch,WebSearch'])], stdin: (p) => p });
export const codex = cliProvider({ id: 'codex', bin: 'codex', install: 'npm i -g @openai/codex',
  args: ({ model }) => ['exec', '--sandbox', 'read-only', ...m('--model', model), '-'], stdin: (p) => p });
export const gemini = cliProvider({ id: 'gemini', bin: 'gemini', install: 'npm i -g @google/gemini-cli',
  args: ({ model }) => ['-p', 'Follow the instructions given on stdin. Reply with the requested JSON only.', ...m('-m', model)], stdin: (p) => p });
export const cursor = cliProvider({ id: 'cursor', bin: 'cursor-agent', install: 'https://cursor.com/cli',
  args: ({ model, prompt }) => ['-p', prompt, '--output-format', 'text', ...m('--model', model)] });
