import { define, finding, test, sh, join, existsSync, blocked } from '../lib.mjs';
import { readdirSync } from 'node:fs';

export const run = define('mobile.maestro', async ({ runDir, target }) => {
  const dir = target && join(target, '.maestro');
  if (!dir || !existsSync(dir)) return { tool: 'maestro', status: 'SKIPPED', blocker: 'no .maestro flows in target (NOT_APPLICABLE)', tests: [{ id: 'mobile.maestro', itemId: null, category: 'android', status: 'NOT_APPLICABLE', durationMs: 0, message: 'no .maestro dir' }], findings: [] };
  const v = await sh('maestro', ['--version']); if (v.missing) return blocked('maestro', 'curl -Ls https://get.maestro.mobile.dev | bash');
  const adb = await sh('adb', ['devices']), sim = await sh('xcrun', ['simctl', 'list', 'devices', 'booted']);
  const hasDev = /\tdevice\b/.test(adb.stdout) || /\(Booted\)/.test(sim.stdout);
  if (!hasDev) return { tool: 'maestro', toolVersion: v.stdout.trim(), status: 'BLOCKED', blocker: 'no booted Android emulator/iOS simulator (start one: `xcrun simctl boot <udid>` or `emulator -avd <name>`)', tests: [], findings: [] };
  const flows = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)), tests = [], findings = [];
  for (const f of flows) {
    const t0 = Date.now(), r = await sh('maestro', ['test', join(dir, f), '--format', 'junit', '--output', join(runDir, 'evidence', 'mobile-' + f + '.xml')], { timeout: 300000 });
    const ok = r.code === 0;
    tests.push(test(`mobile.maestro.${f}`, 'android', ok ? 'PASSED' : 'FAILED', ok ? '' : (r.stdout + r.stderr).slice(-300), { durationMs: Date.now() - t0 }));
    if (!ok) findings.push(finding({ title: `Maestro flow failed: ${f}`, category: 'functional', platform: 'mobile', confidence: 0.7, severity: 'S2', actual: (r.stdout + r.stderr).slice(-300) }));
  }
  return { tool: 'maestro', toolVersion: v.stdout.trim(), tests, findings };
}, import.meta.url);
