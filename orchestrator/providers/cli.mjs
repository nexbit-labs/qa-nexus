// Providers that shell out to an installed agent CLI. They use the user's own CLI login; no key handling here.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { buildPrompt, estimateTokens } from './prompt.mjs';
import { redact } from '../redact.mjs';
import { readJson } from '../state.mjs';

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
 * @param {{id: string, bin: string, install: string, args: (o: {model?: string|null, prompt: string}) => string[], stdin?: (prompt: string) => string}} d
 * @returns {import('./index.mjs').Provider}
 */
function cliProvider({ id, bin, install, args, stdin }) {
  return {
    id,
    async available() {
      return onPath(bin) ? { ok: true, reason: `${bin} found on PATH` } : { ok: false, reason: `${bin} not on PATH (${install})` };
    },
    async runAgent(o) {
      if (!onPath(bin)) return { status: 'BLOCKED', tokens: 0, output: '', blocker: `${bin} not on PATH (${install})` };
      const prompt = o.prompt ?? buildPrompt(o);
      const cwd = readJson(join(o.runDir, 'state.json'), {}).target ?? process.cwd();
      const r = await exec(bin, args({ model: o.model, prompt }), { input: stdin ? stdin(prompt) : '', cwd, signal: o.signal });
      const tokens = estimateTokens(prompt, r.stdout);
      if (r.code !== 0) return { status: 'FAILED', tokens, output: r.stdout, blocker: redact(`${bin} exit ${r.code}: ${r.stderr.trim().split('\n').pop()}`) };
      return { status: 'DONE', tokens, output: r.stdout };
    },
  };
}

const m = (flag, model) => (model ? [flag, model] : []);

export const claudeCode = cliProvider({ id: 'claude-code', bin: 'claude', install: 'https://claude.com/claude-code',
  args: ({ model }) => ['-p', ...m('--model', model), '--allowedTools', 'Read,Grep,Glob'], stdin: (p) => p });
export const codex = cliProvider({ id: 'codex', bin: 'codex', install: 'npm i -g @openai/codex',
  args: ({ model }) => ['exec', '--sandbox', 'read-only', ...m('--model', model), '-'], stdin: (p) => p });
export const gemini = cliProvider({ id: 'gemini', bin: 'gemini', install: 'npm i -g @google/gemini-cli',
  args: ({ model }) => ['-p', 'Follow the instructions given on stdin. Reply with the requested JSON only.', ...m('-m', model)], stdin: (p) => p });
export const cursor = cliProvider({ id: 'cursor', bin: 'cursor-agent', install: 'https://cursor.com/cli',
  args: ({ model, prompt }) => ['-p', prompt, '--output-format', 'text', ...m('--model', model)] });
