#!/usr/bin/env node
// PreToolUse Bash guard. Active only for QA work (see active()); off when QA_NEXUS_MODE=REMEDIATION.
// Exit 2 + stderr = block. Fail-open on unparseable input (never wedge the session).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
    if (!/\bcurl\b/.test(seg)) continue;
    for (const tok of seg.split(/\s+/).slice(1)) {
      if (!tok || tok.startsWith('-') || tok.includes('://')) continue;
      if (/^[\w.-]+\.[a-z]{2,}(:\d+)?(\/|$)/i.test(tok) || /^localhost/i.test(tok)) out.push(tok.split('/')[0]);
    }
  }
  return out;
}

/** Returns a block reason string, or null if the command is allowed. */
export function check(cmd, env = process.env) {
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

  const hosts = urlHosts(cmd);
  if (/\b(k6\s+(run|cloud)|artillery\s+run|vegeta\s+attack|wrk\s|hey\s)/.test(cmd)) {
    const remote = hosts.filter((h) => !isLocal(h, env));
    if (remote.length) return block(`load test against non-local host ${remote[0]}`);
    if (!hosts.length) return block('load test without an explicit local target URL on the command line');
  }
  if (/\bcurl\b/.test(cmd)) {
    const mutating =
      /(?:-X|--request)[\s=]*['"]?(DELETE|PUT|POST|PATCH)\b/i.test(cmd) ||
      /\s(-d|--data\S*|-F|--form\S*|-T|--upload-file|--json)(\s|=)/.test(cmd);
    if (mutating) {
      const remote = [...hosts, ...curlBareHosts(cmd)].filter((h) => !isLocal(h, env));
      if (remote.length) return block(`mutating curl to non-local host ${remote[0]}`);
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8')) ?? {}; } catch { process.exit(0); }
  if (!active(input)) process.exit(0);
  const reason = check(input.tool_input?.command ?? '');
  if (reason) { process.stderr.write(reason + '\n'); process.exit(2); }
}
