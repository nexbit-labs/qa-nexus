// Runs the mobile.maestro adapter against the built-in Settings app on whatever simulator/emulator is booted.
// Skips (with a reason) when maestro or a booted device is missing. Slow: ~2-4 min per device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, bootedDevices } from '../../adapters/mobile/maestro.mjs';
import { sh } from '../../adapters/lib.mjs';

test('mobile.maestro: PASSED flow, failing flow with screenshot evidence, journey itemIds', { timeout: 900_000 }, async (t) => {
  if ((await sh('maestro', ['--version'])).missing) return t.skip('maestro not installed');
  const dev = (await bootedDevices())[0];
  if (!dev) return t.skip('no booted iOS simulator or Android emulator');
  const target = mkdtempSync(join(tmpdir(), 'qa-mobile-')), runDir = mkdtempSync(join(tmpdir(), 'qa-mobile-run-'));
  try {
    cpSync(fileURLToPath(new URL(`../../examples/mobile/${dev.platform}-settings`, import.meta.url)), target, { recursive: true });
    rmSync(join(target, '.maestro', '02-navigate-general-about.yaml'), { force: true });
    rmSync(join(target, '.maestro', '02-navigate-network-and-back.yaml'), { force: true });
    const r = await run({ runDir, target, config: { mobile: { platform: dev.platform, flowTimeoutMs: 240000 } } });
    assert.equal(r.status, 'FAILED', r.blocker || '');
    const pass = r.tests.find((x) => x.id.endsWith('01-launch.yaml')), fail = r.tests.find((x) => x.id.endsWith('99-wrong-assertion.yaml'));
    assert.equal(pass.status, 'PASSED', pass.message);
    assert.equal(fail.status, 'FAILED');
    assert.match(pass.itemId, /^JOURNEY-MOB-/);
    assert.ok(r.meta.inventory.some((i) => i.id === fail.itemId && i.type === 'journey'));
    const f = r.findings.find((x) => x.route === fail.itemId);
    assert.ok(f && f.evidence.length === 1 && existsSync(join(runDir, f.evidence[0])), 'failure screenshot');
  } finally { rmSync(target, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true }); }
});
