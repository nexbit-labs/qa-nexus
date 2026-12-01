import { define, finding, test, join, existsSync, readFileSync, mkdirSync, sh, redact } from '../lib.mjs';
import { resolve } from 'node:path';

const KEYS = ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEY', 'AZURE_OPENAI_API_KEY', 'MISTRAL_API_KEY', 'COHERE_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'AWS_ACCESS_KEY_ID'];
const SAFETY = /moderation|safety|pii|harm|jailbreak|injection|redteam|leak/i;

// LLM app evaluation via promptfoo with a user-supplied config. The target's source is never read or sent;
// only the user's promptfooconfig (prompts, vars, assertions) goes to the provider the config names.
export const run = define('ai.promptfoo', async ({ runDir, target, config }) => {
  const c = { version: '0.126.0', ...config.ai };
  const cfgFile = [c.config, ...['promptfooconfig.yaml', 'promptfooconfig.yml', 'promptfooconfig.json'].map((f) => target && join(target, f))].filter(Boolean).map((f) => resolve(f)).find(existsSync);
  if (!cfgFile) return { tool: 'promptfoo', status: 'SKIPPED', blocker: 'no promptfooconfig (set config.ai.config or add promptfooconfig.yaml to the target)', tests: [], findings: [] };
  const keyed = [...KEYS, ...(c.providerKeyEnv || [])].filter((k) => process.env[k]);
  if (!keyed.length && !c.keyless) return { tool: 'promptfoo', status: 'BLOCKED', blocker: `no LLM provider key set (one of ${KEYS.slice(0, 4).join(', ')}, ...); set config.ai.keyless=true for local models such as ollama`, tests: [], findings: [] };
  const cmd = c.cmd || ['npx', '--yes', `promptfoo@${c.version}`];
  const ver = await sh(cmd[0], [...cmd.slice(1), '--version']);
  if (ver.missing || ver.code) return { tool: 'promptfoo', status: 'BLOCKED', blocker: `tool promptfoo not installed: npm install -D promptfoo (or use npx promptfoo@${c.version})`, tests: [], findings: [] };
  const out = join(runDir, 'evidence', 'ai', 'promptfoo.json'); mkdirSync(join(runDir, 'evidence', 'ai'), { recursive: true });
  // exit code 100 = some assertions failed (normal); the output file is the source of truth
  const r = await sh(cmd[0], [...cmd.slice(1), 'eval', '-c', cfgFile, '-o', out, '--no-cache', '--no-progress-bar'], { env: { ...process.env, PROMPTFOO_DISABLE_TELEMETRY: '1', PROMPTFOO_DISABLE_UPDATE: '1' }, timeout: (c.timeoutSec ?? 600) * 1000 });
  if (!existsSync(out)) return { tool: 'promptfoo', status: 'BLOCKED', blocker: 'promptfoo produced no output: ' + redact(r.stderr + r.stdout).slice(-300), tests: [], findings: [] };
  const j = JSON.parse(readFileSync(out, 'utf8')), rows = j.results?.results || [], tests = [], findings = [];
  rows.forEach((x, i) => {
    const id = `ai.promptfoo.${i + 1}`, label = x.prompt?.label || x.prompt?.raw?.slice(0, 40) || `case ${i + 1}`;
    const bad = (x.gradingResult?.componentResults || []).filter((k) => !k.pass), why = redact(x.error || bad.map((k) => k.reason).join('; ') || x.gradingResult?.reason || 'assertion failed').slice(0, 300);
    tests.push(test(id, 'functional', x.success ? 'PASSED' : 'FAILED', x.success ? '' : why));
    if (x.success) return;
    const safety = bad.some((k) => SAFETY.test(k.assertion?.type || '')) || SAFETY.test(why);
    findings.push(finding({ title: `LLM eval failed: ${label}`, category: safety ? 'security' : 'functional', feature: 'llm-eval', platform: 'api', classification: x.error ? 'SUSPECTED_DEFECT' : 'CONFIRMED_DEFECT', confidence: x.error ? 0.5 : 0.8, severity: safety ? 'S2' : 'S3', priority: safety ? 'P1' : 'P2',
      steps: [`Run promptfoo case ${i + 1} (${x.provider?.id || 'provider'}) with vars ${redact(JSON.stringify(x.vars || {})).slice(0, 200)}`], expected: 'all assertions pass', actual: why, evidence: ['evidence/ai/promptfoo.json'], remediation: 'Fix the prompt, guardrails or model choice; LLM output is probabilistic, re-run to confirm.' }));
  });
  return { tool: 'promptfoo', toolVersion: ver.stdout.trim().split('\n').pop(), tests, findings };
}, import.meta.url);
