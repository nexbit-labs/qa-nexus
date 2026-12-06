import { define, finding, test, sh, join, existsSync, blocked, mkdirSync, redact } from '../lib.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { findExpoApps } from '../../orchestrator/expo.mjs';

// config.mobile (all optional): { platform: 'ios'|'android', device: '<udid|adb serial>', appPath: '<.app|.apk, relative to target>',
//   flowsDir: '.maestro', app: '<Expo app dir, e.g. apps/resident>', flowTimeoutMs: 180000 }
// No flowsDir and no <target>/.maestro: the flows of the Expo app named by `app` (else the first Expo app that has `.maestro`) are used.
const slug = (s) => s.replace(/\.ya?ml$/, '').replace(/\W+/g, '-').replace(/^-|-$/g, '').toLowerCase();

export async function bootedDevices() {
  const out = [];
  const sim = await sh('xcrun', ['simctl', 'list', 'devices', 'booted', '-j']);
  try { for (const l of Object.values(JSON.parse(sim.stdout).devices)) for (const d of l) if (d.state === 'Booted') out.push({ platform: 'ios', id: d.udid, name: d.name }); } catch {}
  const adb = await sh('adb', ['devices']);
  for (const l of adb.stdout.split('\n').slice(1)) { const m = l.match(/^(\S+)\tdevice\b/); if (m) out.push({ platform: 'android', id: m[1], name: m[1] }); }
  return out;
}

const shot = (dev, file) => dev.platform === 'ios'
  ? sh('xcrun', ['simctl', 'io', dev.id, 'screenshot', file])
  : sh('sh', ['-c', `adb -s ${dev.id} exec-out screencap -p > '${file}'`]);

export const run = define('mobile.maestro', async ({ runDir, target, config }) => {
  const mc = config.mobile ?? {};
  const expo = target && !mc.flowsDir && !existsSync(join(target, '.maestro')) ? findExpoApps(target).find((a) => a.flowsDir && (!mc.app || a.dir === mc.app)) : null;
  if (expo) mc.flowsDir = expo.flowsDir;
  const dir = target && join(target, mc.flowsDir || '.maestro');
  if (!dir || !existsSync(dir)) return { tool: 'maestro', status: 'SKIPPED', blocker: 'no .maestro flows in target (NOT_APPLICABLE)', tests: [{ id: 'mobile.maestro', itemId: null, category: 'android', status: 'NOT_APPLICABLE', durationMs: 0, message: 'no .maestro dir' }], findings: [] };
  const v = await sh('maestro', ['--version']); if (v.missing) return blocked('maestro', 'curl -Ls https://get.maestro.mobile.dev | bash');
  const toolVersion = v.stdout.trim();
  const appPath = mc.appPath && resolve(target, mc.appPath);
  const want = mc.platform || (appPath?.endsWith('.apk') ? 'android' : appPath?.endsWith('.app') ? 'ios' : null);
  const devs = (await bootedDevices()).filter((d) => (!want || d.platform === want) && (!mc.device || d.id === mc.device));
  if (!devs.length) return { tool: 'maestro', toolVersion, status: 'BLOCKED', blocker: `no booted ${want || 'Android/iOS'} device (iOS: \`xcrun simctl boot <udid>\`; Android: \`emulator -avd <name> -no-window\`, list with \`emulator -list-avds\`)`, tests: [], findings: [] };
  if (!want && !mc.device && new Set(devs.map((d) => d.platform)).size > 1) return { tool: 'maestro', toolVersion, status: 'BLOCKED', blocker: 'both an iOS simulator and an Android emulator are booted: set config.mobile.platform ("ios"|"android") or config.mobile.device', tests: [], findings: [] };
  const dev = devs[0], cat = dev.platform;
  const tests = [], findings = [], items = [], evDir = join(runDir, 'evidence', 'mobile');
  mkdirSync(evDir, { recursive: true });

  if (appPath) {
    if (!existsSync(appPath)) return { tool: 'maestro', toolVersion, status: 'BLOCKED', blocker: `config.mobile.appPath not found: ${appPath}`, tests: [], findings: [] };
    const t0 = Date.now();
    const r = dev.platform === 'ios' ? await sh('xcrun', ['simctl', 'install', dev.id, appPath]) : await sh('adb', ['-s', dev.id, 'install', '-r', appPath]);
    const ok = r.code === 0 && !/Failure/.test(r.stdout);
    tests.push(test('mobile.install', cat, ok ? 'PASSED' : 'FAILED', ok ? '' : redact(r.stdout + r.stderr).slice(-300), { durationMs: Date.now() - t0 }));
    if (!ok) { findings.push(finding({ title: `App install failed: ${basename(appPath)}`, category: cat, platform: cat, confidence: 0.8, severity: 'S1', actual: redact(r.stdout + r.stderr).slice(-300) })); return { tool: 'maestro', toolVersion, tests, findings }; }
  }

  for (const f of readdirSync(dir).filter((x) => /\.ya?ml$/.test(x)).sort()) {
    const itemId = `JOURNEY-MOB-${slug(f)}`, ts = join(evDir, slug(f));
    items.push({ id: itemId, type: 'journey', name: `mobile flow ${f}`, source: join(mc.flowsDir || '.maestro', f), meta: { platform: cat } });
    const t0 = Date.now(), name = (readFileSync(join(dir, f), 'utf8').match(/^name:\s*(.+)$/m) || [])[1] || f;
    const r = await sh('maestro', ['--device', dev.id, 'test', join(dir, f), '--format', 'junit', '--output', ts + '.xml'], { timeout: mc.flowTimeoutMs || 180000, killSignal: 'SIGKILL' });
    const ok = r.code === 0, timedOut = r.code === -1 || r.code === null, dur = Date.now() - t0;
    const log = redact(r.stdout + r.stderr).split('\n').filter((l) => !/^\s+at /.test(l)).join('\n').slice(-500);
    let ev = [];
    if (!ok) { const p = ts + '.png'; await shot(dev, p); if (existsSync(p)) ev = [join('evidence', 'mobile', slug(f) + '.png')]; }
    tests.push(test(`mobile.maestro.${f}`, cat, ok ? 'PASSED' : 'FAILED', ok ? '' : (timedOut ? 'timeout: ' : '') + log, { itemId, durationMs: dur }));
    if (!ok) findings.push(finding({ title: `Maestro flow failed: ${name}`, category: cat, platform: cat, route: itemId, classification: 'SUSPECTED_DEFECT', confidence: 0.7, severity: 'S2', priority: 'P1',
      steps: [`maestro --device ${dev.id} test ${join(mc.flowsDir || '.maestro', f)}`], expected: 'flow completes', actual: (timedOut ? 'timed out. ' : '') + log, evidence: ev }));
  }
  return { tool: 'maestro', toolVersion, tests, findings, meta: { device: dev, inventory: items } };
}, import.meta.url);
