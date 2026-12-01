import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

// Per-target workspace: <target>/.qa-nexus/{config.json, runs/<runId>/...}. Never inside the plugin.
export const qaDir = (target) => join(resolve(target), '.qa-nexus');
export const runDir = (target, runId) => join(qaDir(target), 'runs', runId);

// Sortable by time: 20261202T013000Z-ab12
export const newRunId = () =>
  new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '') + '-' + randomBytes(2).toString('hex');

export function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw e;
  }
}

// tmp + rename so a crash never leaves a half-written file.
export function writeJson(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  renameSync(tmp, path);
  return path;
}

export const loadState = (dir) => readJson(join(dir, 'state.json'));
export const saveState = (dir, state) => {
  state.updatedAt = new Date().toISOString();
  return writeJson(join(dir, 'state.json'), state);
};

export function listRuns(target) {
  try {
    return readdirSync(join(qaDir(target), 'runs')).sort();
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

export const latestRun = (target) => {
  const id = listRuns(target).at(-1);
  return id ? runDir(target, id) : null;
};
