// Executable discovery and spawning that behaves the same on POSIX and Windows.
import { statSync } from 'node:fs';
import { join, delimiter, isAbsolute } from 'node:path';
import { spawn, spawnSync, execFile } from 'node:child_process';

const WIN = () => process.platform === 'win32';

/** Absolute path of an executable named `bin` on PATH (PATHEXT-aware on Windows), or null. @param {string} bin */
export function resolveBin(bin) {
  const exts = WIN() ? ['', ...(process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)] : [''];
  const dirs = isAbsolute(bin) ? [''] : (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  for (const d of dirs) for (const e of exts) {
    const f = d ? join(d, bin + e) : bin + e;
    try { if (statSync(f).isFile() && (WIN() || (statSync(f).mode & 0o111))) return f; } catch { /* next candidate */ }
  }
  return null;
}

/** @param {string} bin @returns {boolean} true when an executable named bin is on PATH */
export const onPath = (bin) => resolveBin(bin) !== null;

const cmdQuote = (a) => `"${String(a).replace(/"/g, '""')}"`;

/**
 * Command line for spawn/spawnSync/execFile that also works for .cmd/.bat wrappers (npm shims) on Windows without shell
 * interpretation of args. Batch files cannot carry newlines or %-expansion safely, so such args are refused, not guessed at.
 * @returns {[string, string[], {windowsVerbatimArguments?: boolean}]}
 */
export function launch(bin, args) {
  const file = resolveBin(bin) ?? bin;
  if (WIN() && /\.(cmd|bat)$/i.test(file)) {
    const bad = args.find((a) => /[\r\n%]/.test(a));
    if (bad !== undefined) throw new Error(`argument not safe for a ${file.slice(-4)} wrapper (newline or %); install the native executable`);
    return [process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${[file, ...args].map(cmdQuote).join(' ')}"`], { windowsVerbatimArguments: true }];
  }
  return [file, args, {}];
}

export const spawnBin = (bin, args, opts = {}) => { const [f, a, o] = launch(bin, args); return spawn(f, a, { ...opts, ...o }); };
export const spawnBinSync = (bin, args, opts = {}) => { const [f, a, o] = launch(bin, args); return spawnSync(f, a, { ...opts, ...o }); };
export const execBin = (bin, args, opts, cb) => { const [f, a, o] = launch(bin, args); return execFile(f, a, { ...opts, ...o }, cb); };
