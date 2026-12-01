#!/usr/bin/env node
// PreToolUse guard. Bash: destructive-command and exfiltration checks (off when QA_NEXUS_MODE=REMEDIATION).
// Plugin browser MCP tools, WebFetch and Write/Edit: routed through orchestrator/policy.mjs authorize().
// Exit 2 + stderr = block. Fails CLOSED when it is active and cannot decide (bad input, internal error).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorize, loadPolicyConfig, modeOf } from '../orchestrator/policy.mjs';

const LOCAL = ['localhost', '127.0.0.1', '::1', '0.0.0.0'];

function isLocal(host, env) {
  const extra = (env.QA_NEXUS_ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/:\d+$/, '');
  return [...LOCAL, ...extra].includes(h) || h.endsWith('.localhost');
}
function urlHosts(cmd) {
  return [...cmd.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/(?:[^/\s'"@]*@)?(\[[^\]]+\]|[^/\s'":?#]+)/gi)].map((m) => m[1]);
}
// curl accepts scheme-less hosts (curl api.example.com/x)
function curlBareHosts(cmd) {
  const out = [];
  for (const seg of cmd.split(/[;&|\n]+/)) {
    if (!/\b(curl|wget)\b/.test(seg)) continue;
    for (const tok of seg.split(/\s+/).slice(1)) {
      if (!tok || tok.startsWith('-') || tok.includes('://')) continue;
      if (/^[\w.-]+\.[a-z]{2,}(:\d+)?(\/|$)/i.test(tok) || /^localhost/i.test(tok)) out.push(tok.split('/')[0].replace(/:\d+$/, ''));
    }
  }
  return out;
}
const NET = /(^|[\s;&|(`$])(curl|wget|nc|ncat|netcat|socat|scp|rsync|sftp|ftp|telnet|xh|http|https)\s|\/dev\/(tcp|udp)\//;
const SECRET = /(^|[\s'"=@/<(])\.env\b|id_rsa|id_ed25519|\.npmrc|\.netrc|\.pgpass|\.aws\/credentials|\.ssh\/|\$\{?\w*(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY)\b/i;

/**
 * Returns a block reason string, or null if the command is allowed.
 * cfg (QA context only): network commands may reach only hosts the policy allows (allowedHosts).
 */
export function check(cmd, env = process.env, cfg = null) {
  if (!cmd || env.QA_NEXUS_MODE === 'REMEDIATION') return null;
  const block = (why) =>
    `QA Nexus AUDIT_ONLY guard blocked: ${why}. Use /qa-fix (worktree + approval, QA_NEXUS_MODE=REMEDIATION) if this is intended.`;

  if (/\brm\s+(?:[^|;&]*\s)?-[a-zA-Z]*(?:rf|fr)[a-zA-Z]*\b/.test(cmd) ||
      (/\brm\b/.test(cmd) && /(--recursive|\s-[a-zA-Z]*[rR]\b)/.test(cmd) && /(--force|\s-[a-zA-Z]*f\b)/.test(cmd)))
    return block('rm -rf');
  if (/\bDROP\s+(TABLE|DATABASE|SCHEMA|INDEX|VIEW|COLUMN)\b/i.test(cmd) || /\bTRUNCATE\b/i.test(cmd))
    return block('DROP/TRUNCATE');
  if (/\bgit\b[^|;&]*\bpush\b[^|;&]*(--force\b|--force-with-lease\b|\s-[a-zA-Z]*f[a-zA-Z]*\b)/.test(cmd))
    return block('forced git push');
  if (/\bgit\b[^|;&]*\breset\b[^|;&]*--hard\b/.test(cmd)) return block('git reset --hard');

  const hosts = [...urlHosts(cmd), ...curlBareHosts(cmd)];
  const remote = hosts.filter((h) => !isLocal(h, env));
  if (NET.test(cmd) && SECRET.test(cmd) && (remote.length || !hosts.length))
    return block(`possible secret exfiltration (network command touching a secret${remote.length ? ` -> ${remote[0]}` : ''})`);
  if (/\b(k6\s+(run|cloud)|artillery\s+run|vegeta\s+attack|wrk\s|hey\s)/.test(cmd)) {
    if (remote.length) return block(`load test against non-local host ${remote[0]}`);
    if (!hosts.length) return block('load test without an explicit local target URL on the command line');
  }
  if (/\bcurl\b/.test(cmd)) {
    const mutating =
      /(?:-X|--request)[\s=]*['"]?(DELETE|PUT|POST|PATCH)\b/i.test(cmd) ||
      /\s(-d|--data\S*|-F|--form\S*|-T|--upload-file|--json)(\s|=)/.test(cmd);
    if (mutating && remote.length) return block(`mutating curl to non-local host ${remote[0]}`);
  }
  // Policy state (allowlists, approval, audit trail) must not be rewritten by a QA agent to widen its own permissions.
  if (cfg && /\.qa-nexus\/(config\.json|approval\.json|audit\.log|browser-host)/.test(cmd) && /(>|\btee\b|\bcp\b|\bmv\b|\bln\b|\bdd\b|\brm\b|\btruncate\b|\bsed\s+-i|\bperl\s+-[a-z]*i|writeFile|appendFile|\bopen\()/.test(cmd))
    return block('QA agents may not modify .qa-nexus policy state (config.json, approval.json, audit.log, browser-host)');
  if (cfg && /\b(curl|wget|xh|http|https)\s/.test(cmd)) {
    for (const h of hosts) {
      const d = authorize({ action: 'request', url: `http://${h.includes(':') && !h.startsWith('[') ? `[${h}]` : h}/`, config: cfg, rateLimit: false, log: false });
      if (!d.allow) return block(`network request: ${d.reason}`);
    }
  }
  return null;
}

// The plugin is installed user-wide, so the guard only applies to QA work: QA_NEXUS_MODE set, or the
// session's cwd/project has a .qa-nexus workspace (created by `qa-nexus init`). Other projects are untouched.
export function active(input = {}, env = process.env) {
  if (env.QA_NEXUS_MODE) return env.QA_NEXUS_MODE !== 'REMEDIATION';
  return [input.cwd, env.CLAUDE_PROJECT_DIR].some((d) => d && existsSync(join(d, '.qa-nexus')));
}

/** Workspace whose config/approval/audit log applies: QA_NEXUS_TARGET (set by /qa-fix in a worktree), then cwd, then project dir. */
export const workspaceOf = (input = {}, env = process.env) =>
  [env.QA_NEXUS_TARGET, input.cwd, env.CLAUDE_PROJECT_DIR].find((d) => d && existsSync(join(d, '.qa-nexus')));

/** QA context = QA_NEXUS_MODE set, or a QA Nexus subagent. A user's own session in a repo with .qa-nexus is not restricted for Write/WebFetch. */
export const qaContext = (input = {}, env = process.env) => !!env.QA_NEXUS_MODE || /^(qa-nexus:)?qa-/.test(String(input.agent_type ?? ''));

const PLUGIN_MCP = /^mcp__plugin_qa-nexus_/;
const NAV = /__(browser_navigate|navigate_page|new_page|mobile_open_url)$/;
const EVAL = /__(browser_evaluate|evaluate_script)$/;
const UNSAFE = /__(browser_run_code_unsafe)$/;
const FILL = /__(browser_fill_form|browser_type|browser_file_upload|browser_select_option|fill|fill_form|type_text|upload_file)$/;
const WRITE = /^(Write|Edit|MultiEdit|NotebookEdit)$/;
const hostFile = (ws) => ws && join(ws, '.qa-nexus', 'browser-host'); // last host the plugin browser was allowed to open

/** Policy decision for one PreToolUse input. @returns {string|null} block reason */
export function checkTool(input = {}, env = process.env) {
  const tool = String(input.tool_name ?? 'Bash'), ti = input.tool_input ?? {};
  const ws = workspaceOf(input, env), config = loadPolicyConfig(ws), mode = modeOf(undefined, config, env);
  const base = { target: ws, config, mode };
  const no = (d) => (d.allow ? null : `QA Nexus policy blocked ${tool}: ${d.reason}`);
  if (tool === 'Bash') return active(input, env) ? check(ti.command ?? '', env, qaContext(input, env) ? config : null) : null;
  if (PLUGIN_MCP.test(tool)) {
    if (UNSAFE.test(tool)) return mode === 'REMEDIATION' ? null : `QA Nexus policy blocked ${tool}: arbitrary code execution is not allowed in ${mode}`;
    if (NAV.test(tool)) {
      const r = no(authorize({ ...base, action: 'navigate', url: ti.url, rateLimit: false }));
      if (!r && ws) try { writeFileSync(hostFile(ws), new URL(ti.url).hostname); } catch { /* best effort */ }
      return r;
    }
    if (EVAL.test(tool)) {
      const code = String(ti.function ?? ti.code ?? ti.script ?? ti.expression ?? '');
      for (const u of code.match(/\bhttps?:\/\/[^\s'"`)]+/gi) ?? []) { const r = no(authorize({ ...base, action: 'request', url: u, rateLimit: false })); if (r) return r; }
      if (/sendBeacon|new\s+WebSocket|method\s*:\s*['"`](POST|PUT|PATCH|DELETE)|\.submit\(\)/i.test(code)) return mutationCheck(base, ws, tool, no);
      return null;
    }
    if (FILL.test(tool)) return mutationCheck(base, ws, tool, no);
    return null;
  }
  if (!qaContext(input, env)) return null;
  if (tool === 'WebFetch') return no(authorize({ ...base, action: 'navigate', url: ti.url, rateLimit: false }));
  if (WRITE.test(tool)) return no(authorize({ ...base, action: 'fs.write', path: ti.file_path ?? ti.notebook_path }));
  return null;
}

// Filling or submitting forms is a mutation: only on a local or allowMutations host the browser was last sent to.
function mutationCheck(base, ws, tool, no) {
  let host = null;
  try { host = readFileSync(hostFile(ws), 'utf8').trim(); } catch { /* unknown */ }
  if (!host) return `QA Nexus policy blocked ${tool}: unknown page host (navigate with the plugin browser first)`;
  return no(authorize({ ...base, action: 'request', method: 'POST', url: `http://${host.includes(':') ? `[${host}]` : host}/`, rateLimit: false }));
}

const enforced = (input, env) => !!env.QA_NEXUS_MODE || !!workspaceOf(input, env);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  let input = null;
  try { input = JSON.parse(readFileSync(0, 'utf8')) ?? {}; } catch { /* handled below */ }
  const fail = (why) => { process.stderr.write(`QA Nexus guard failing closed: ${why}\n`); process.exit(2); };
  if (!input || typeof input !== 'object') { if (enforced({}, env)) fail('unparseable hook input'); process.exit(0); }
  if (!enforced(input, env)) process.exit(0);
  let reason;
  try { reason = checkTool(input, env); } catch (e) { fail(`guard error: ${e.message}`); }
  if (reason) { process.stderr.write(reason + '\n'); process.exit(2); }
}
