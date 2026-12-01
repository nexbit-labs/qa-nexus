// Cross-platform test helpers: a minimal child env, fake agent CLIs, and file URLs for ESM imports.
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const WIN = process.platform === 'win32';

/** Env for spawned CLIs: PATH + HOME only, plus the few variables Windows needs to start processes and find a temp dir. */
export const baseEnv = (extra = {}) => ({
  PATH: process.env.PATH, HOME: process.env.HOME,
  ...(WIN ? Object.fromEntries(['SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'USERNAME'].map((k) => [k, process.env[k]])) : {}),
  ...extra,
});

/**
 * Fake agent CLI named `name` in a fresh dir (returned; prepend to PATH). It reads stdin, optionally saves it to `capture`,
 * then prints `reply`. A node script behind a sh launcher (POSIX) or a .cmd launcher (Windows).
 */
export function fakeCli(name, { reply, capture = null }) {
  const d = mkdtempSync(join(tmpdir(), 'qan-bin-'));
  const js = join(d, `${name}.fake.mjs`);
  writeFileSync(js, `import { appendFileSync } from 'node:fs';
let s = ''; process.stdin.setEncoding('utf8');
for await (const c of process.stdin) s += c;
${capture ? `appendFileSync(${JSON.stringify(capture)}, s);` : ''}
process.stdout.write(${JSON.stringify(reply)});\n`);
  if (WIN) writeFileSync(join(d, `${name}.cmd`), `@echo off\r\n"${process.execPath}" "${js}" %*\r\n`);
  else { writeFileSync(join(d, name), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`); chmodSync(join(d, name), 0o755); }
  return d;
}
