import { define, finding, test, sh, join, existsSync, blocked, mkdirSync, redact } from '../lib.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { findExpoApps } from '../../orchestrator/expo.mjs';

// config.mobile (all optional): { platform: 'ios'|'android', device: '<udid|adb serial>', appPath: '<.app|.apk, relative to target>',
//   flowsDir: '.maestro', app: '<Expo app dir>' | ['apps/resident', 'apps/owner'], flows: ['sign-in', ...], env: { PG_NAME: '...' }, flowTimeoutMs: 180000 }
// No flowsDir and no <target>/.maestro: the flows of the Expo apps named by `app` (else every Expo app that has `.maestro`), one app after another.
// A folder's config.yaml is Maestro workspace config, not a flow: its flowsOrder sets the order (listed flows first) and
// `continueOnFailure: false` stops the app's run at the first failure (later flows depend on its state: sign-in, then book ...).
const slug = (s) => s.replace(/\.ya?ml$/, '').replace(/\W+/g, '-').replace(/^-|-$/g, '').toLowerCase();

export async function bootedDevices() {
  const out = [];
  const sim = await sh('xcrun', ['simctl', 'list', 'devices', 'booted', '-j']);
  try { for (const l of Object.values(JSON.parse(sim.stdout).devices)) for (const d of l) if (d.state === 'Booted') out.push({ platform: 'ios', id: d.udid, name: d.name }); } catch {}
  const adb = await sh('adb', ['devices']);
  for (const l of adb.stdout.split('\n').slice(1)) { const m = l.match(/^(\S+)\tdevice\b/); if (m) out.push({ platform: 'android', id: m[1], name: m[1] }); }
  return out;
}

/**
 * Hosts an installed app's embedded JS bundle talks to (iOS simulator; release-style builds embed main.jsbundle). Metro-served dev
 * builds have no embedded bundle: [] then. A device is outside the policy layer, so this is the only check that the app under test
 * calls the authorized backend and not production.
 */
export async function appHosts(dev, appId) {
  if (dev.platform !== 'ios' || !appId) return [];
  const c = await sh('xcrun', ['simctl', 'get_app_container', dev.id, appId, 'app']);
  const f = c.code === 0 && join(c.stdout.trim(), 'main.jsbundle');
  return f && existsSync(f) ? bundleHosts(readFileSync(f, 'latin1')) : [];
}
// Hermes string tables run strings together ("...righttps://api.nivasto.com.android..."): take the host up to a known TLD.
export const bundleHosts = (text) => [...new Set([...text.matchAll(/https?:\/\/((?:[a-z0-9-]+\.)*(?:api|rt|ws|gateway|backend)[a-z0-9-]*\.[a-z0-9.-]*?\.(?:com|in|io|app|dev|net|org|co)|(?:localhost|127\.0\.0\.1|10\.0\.2\.2|\d+\.\d+\.\d+\.\d+)(?::\d+)?)/gi)].map((m) => m[1].toLowerCase()))];

// The lines that say why a flow failed: no JVM warnings or stack frames, whole lines only (a cut mid-word hid the assertion).
export const failText = (out, max = 600) => out.split('\n').filter((l) => l.trim() && !/^\s+at |^WARNING: /.test(l))
  .reduceRight((acc, l) => (acc.length + l.length < max ? `${l}\n${acc}` : acc), '').trim();

const shot = (dev, file) => dev.platform === 'ios'
  ? sh('xcrun', ['simctl', 'io', dev.id, 'screenshot', file])
  : sh('sh', ['-c', `adb -s ${dev.id} exec-out screencap -p > '${file}'`]);

/** Flow files of a Maestro folder in run order, and whether to stop at the first failure (its config.yaml). */
export function flowPlan(dir, only) {
  const cfg = existsSync(join(dir, 'config.yaml')) ? readFileSync(join(dir, 'config.yaml'), 'utf8') : '';
  const files = readdirSync(dir).filter((x) => /\.ya?ml$/.test(x) && !/^config\.ya?ml$/.test(x)).sort();
  const order = (cfg.match(/flowsOrder:\s*\n((?:\s+-\s*.+\n?)+)/)?.[1] ?? '').split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);
  const key = (f) => f.replace(/\.ya?ml$/, '');
  const ranked = [...order.map((o) => files.find((f) => key(f) === o)).filter(Boolean), ...files.filter((f) => !order.includes(key(f)))];
  return { flows: only?.length ? ranked.filter((f) => only.includes(key(f))) : ranked, stopOnFailure: /continueOnFailure:\s*false/.test(cfg) };
}

export const run = define('mobile.maestro', async ({ runDir, target, config }) => {
  const mc = { ...(config.mobile ?? {}) };
  const want0 = [mc.app].flat().filter(Boolean);
  const dirs = mc.flowsDir || (target && existsSync(join(target, '.maestro'))) ? [mc.flowsDir || '.maestro']
    : target ? findExpoApps(target).filter((a) => a.flowsDir && (!want0.length || want0.includes(a.dir))).map((a) => a.flowsDir) : [];
  const dir = target && dirs.length && join(target, dirs[0]);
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

  const envArgs = Object.entries(mc.env ?? {}).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
  for (const rel of dirs) {
    const fdir = join(target, rel), { flows, stopOnFailure } = flowPlan(fdir, mc.flows);
    let stopped = null;
    // Refuse an app build wired to a backend that is not allowed (a production build installed by someone else, say).
    const appId = flows.map((f) => readFileSync(join(fdir, f), 'utf8').match(/^appId:\s*([\w.]+)/m)?.[1]).find(Boolean);
    const allowed = new Set([...(config.allowedHosts ?? []), 'localhost', '127.0.0.1', '10.0.2.2'].map((h) => h.toLowerCase()));
    const foreign = (await appHosts(dev, appId)).filter((h) => !allowed.has(h.replace(/:\d+$/, '')) && !/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))\./.test(h));
    if (foreign.length) stopped = `the installed ${appId} build calls ${foreign.join(', ')} (not in allowedHosts)`;
    for (const f of flows) {
      const id = `${slug(rel)}.${slug(f)}`, itemId = `JOURNEY-MOB-${id}`, ts = join(evDir, id);
      items.push({ id: itemId, type: 'journey', name: `mobile flow ${rel}/${f}`, source: `${rel}/${f}`, meta: { platform: cat } });
      if (stopped) { tests.push(test(`mobile.maestro.${rel}/${f}`, cat, 'BLOCKED', foreign.length ? `not run: ${stopped}` : `not run: ${stopped} failed and ${rel}/config.yaml stops at the first failure`, { itemId })); continue; }
      const t0 = Date.now(), name = (readFileSync(join(fdir, f), 'utf8').match(/^name:\s*(.+)$/m) || [])[1] || f;
      const r = await sh('maestro', ['--device', dev.id, 'test', ...envArgs, join(fdir, f), '--format', 'junit', '--output', ts + '.xml'], { timeout: mc.flowTimeoutMs || 180000, killSignal: 'SIGKILL' });
      const ok = r.code === 0, timedOut = r.code === -1 || r.code === null, dur = Date.now() - t0;
      const log = failText(redact(r.stdout + r.stderr));
      let ev = [];
      if (!ok) { const p = ts + '.png'; await shot(dev, p); if (existsSync(p)) ev = [join('evidence', 'mobile', id + '.png')]; }
      tests.push(test(`mobile.maestro.${rel}/${f}`, cat, ok ? 'PASSED' : 'FAILED', ok ? '' : (timedOut ? 'timeout: ' : '') + log, { itemId, durationMs: dur }));
      if (!ok) findings.push(finding({ title: `Maestro flow failed: ${name}`, category: cat, platform: cat, route: itemId, classification: 'SUSPECTED_DEFECT', confidence: 0.7, severity: 'S2', priority: 'P1',
        steps: [`maestro --device ${dev.id} test ${envArgs.join(' ')} ${rel}/${f}`.replace(/\s+/g, ' ')], expected: 'flow completes', actual: (timedOut ? 'timed out. ' : '') + log, evidence: ev }));
      if (!ok && stopOnFailure) stopped = f;
    }
  }
  return { tool: 'maestro', toolVersion, tests, findings, meta: { device: dev, inventory: items } };
}, import.meta.url);
