// Append-only audit trail of every outbound integration call: <target>/.qa-nexus/audit.log (JSONL, redacted).
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { qaDir } from './state.mjs';
import { redact } from './redact.mjs';

export function audit(target, entry) {
  mkdirSync(qaDir(target), { recursive: true });
  const line = JSON.stringify(redact({ ts: new Date().toISOString(), ...entry }));
  appendFileSync(join(qaDir(target), 'audit.log'), line.slice(0, 20_000) + '\n');
}
