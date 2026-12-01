// Programmatic equivalent of `qa-nexus run [--agents] + agents run`. Adapter phase goes through the CLI so there is one engine path.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from '../orchestrator/state.mjs';
import { consolidate } from '../orchestrator/defects.mjs';
import { computeCoverage } from '../orchestrator/coverage.mjs';
import { evaluateGate } from '../orchestrator/gate.mjs';
import { writeReports } from '../orchestrator/report/index.mjs';
import { runAgents } from '../orchestrator/providers/index.mjs';

const CLI = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'bin/qa-nexus.mjs');

/**
 * Plan and run a profile for a target; optionally run its agent tasks through a provider.
 * Target config lives in `<target>/.qa-nexus/config.json` (baseUrl host must be in allowedHosts).
 * @param {{target: string, profile?: string, baseUrl?: string, provider?: string|import('../orchestrator/providers/index.mjs').Provider, max?: number}} o provider: id, "auto", or a defineProvider() object; omit to run adapters only
 * @returns {Promise<{runDir: string, state: object, findings: object[], coverage: object, gate: object, reports: string[]}>}
 */
export async function runProfile({ target, profile = 'quick', baseUrl, provider, max }) {
  target = resolve(target);
  const args = [CLI, 'run', '--profile', profile, '--target', target, '--json', ...(baseUrl ? ['--base-url', baseUrl] : []), ...(provider ? ['--agents'] : [])];
  // The gate failing exits 1 by design; only a missing JSON summary is an error.
  const { stdout, stderr } = await promisify(execFile)(process.execPath, args, { maxBuffer: 1 << 28 }).catch((e) => e);
  let runDir;
  try { runDir = JSON.parse(stdout).runDir; } catch { throw new Error(`qa-nexus run failed: ${String(stderr).trim().split('\n').pop()}`); }
  const cfg = readJson(join(runDir, 'config.json'), {});
  if (provider) {
    await runAgents(runDir, cfg, { provider, max, target });
    consolidate(runDir);
    computeCoverage(runDir);
    evaluateGate(runDir, cfg);
    await writeReports(runDir);
  }
  return {
    runDir, state: readJson(join(runDir, 'state.json')), findings: readJson(join(runDir, 'findings.json'), []),
    coverage: readJson(join(runDir, 'coverage.json'), {}), gate: readJson(join(runDir, 'gate.json'), null) ?? evaluateGate(runDir, cfg),
    reports: (() => { try { return readdirSync(join(runDir, 'reports')).map((f) => join(runDir, 'reports', f)); } catch { return []; } })(),
  };
}
