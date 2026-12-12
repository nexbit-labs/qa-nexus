import { define, finding, test, sh, redact, join } from '../lib.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const SEV = { CRITICAL: 'S0', HIGH: 'S1', ERROR: 'S1', MEDIUM: 'S2', WARNING: 'S2', LOW: 'S3', INFO: 'S4', UNKNOWN: 'S3' };
// gitleaks `dir` reads every file; a secret in a git-ignored file (a local .env, a generated placeholder) never reaches the repo, so it is not a finding.
// Outside a git repo nothing is ignored.
export const gitIgnored = (dir, files) => {
  if (!files.length) return new Set();
  // Ask with repo-relative paths: an absolute path spelled differently (Windows 8.3 names, symlinked tmp) counts as outside the repo.
  const rel = (f) => relative(dir, resolve(dir, f)).replace(/\\/g, '/');
  const r = spawnSync('git', ['-C', dir, 'check-ignore', '--stdin'], { input: files.map(rel).join('\n'), encoding: 'utf8' });
  const hit = new Set(r.status === 0 ? r.stdout.split('\n').map((l) => l.trim().replace(/\\/g, '/')).filter(Boolean) : []);
  return new Set(files.filter((f) => hit.has(rel(f))));
};
// Dependency and build output: never ours to fix, and gitleaks `dir` (which ignores .gitignore) otherwise reads all of it (pnpm monorepos: 10+ minutes).
export const SKIP_PATH = String.raw`(^|[\\/])(node_modules|\.next|\.expo|\.turbo|\.pnpm-store|Pods|DerivedData|build-[\w.-]+|\.gradle)([\\/]|$)`;
// Same set for semgrep and trivy: a dev server's .next alone can be 200+ MB of compiled JS (semgrep then runs past the adapter timeout).
export const SCAN_EXCLUDE = ['node_modules', '.next', '.expo', '.turbo', '.pnpm-store', 'Pods', 'DerivedData', 'build-*', '.gradle'];
const fnd = (o) => finding({ category: 'security', platform: 'web', confidence: 0.7, ...o });

export const run = define('security.static', async ({ target, config }) => {
  if (!target) return { tool: 'semgrep+trivy+gitleaks', status: 'SKIPPED', blocker: 'no --target', tests: [], findings: [] };
  const tmp = mkdtempSync(join(tmpdir(), 'qa-sec-')), tests = [], findings = [], miss = [], tools = [];
  const step = (name, r, parse) => {
    if (r.missing) { miss.push(`${name} (${name === 'semgrep' ? 'pip install semgrep' : name === 'trivy' ? 'brew install trivy' : 'brew install gitleaks'})`); tests.push(test(`security.${name}`, 'security', 'BLOCKED', 'not installed')); return; }
    tools.push(name);
    let n = 0; try { for (const f of parse()) { findings.push(f); n++; } } catch (e) { tests.push(test(`security.${name}`, 'security', 'BLOCKED', 'parse error: ' + e.message)); return; }
    tests.push(test(`security.${name}`, 'security', n ? 'FAILED' : 'PASSED', `${n} issues`));
  };
  const sgOut = join(tmp, 'sg.json'), trOut = join(tmp, 'tr.json'), glOut = join(tmp, 'gl.json');
  const glCfg = join(tmp, 'gitleaks.toml');
  writeFileSync(glCfg, `[extend]\nuseDefault = true\n[[allowlists]]\npaths = ['''${SKIP_PATH}''']\n`);
  const [sg, tr, gl] = await Promise.all([
    sh('semgrep', ['scan', '--config', config.semgrepConfig || 'p/default', '--json', '--quiet', '--metrics=off', ...SCAN_EXCLUDE.flatMap((d) => ['--exclude', d]), '-o', sgOut, target]),
    // Empty DOCKER_CONFIG: trivy's public DB pull must not depend on a host docker credential helper (fails when Docker is absent).
    sh('trivy', ['fs', '--quiet', '--format', 'json', '-o', trOut, '--scanners', 'vuln,misconfig', ...SCAN_EXCLUDE.flatMap((d) => ['--skip-dirs', `**/${d}`]), target], { env: { ...process.env, DOCKER_CONFIG: trOut + '.docker' } }),
    sh('gitleaks', ['dir', target, '--config', glCfg, '--report-format', 'json', '--report-path', glOut, '--no-banner', '--redact', '--exit-code', '0']),
  ]);
  const rd = (f) => JSON.parse(readFileSync(f, 'utf8') || 'null');
  step('semgrep', sg, function* () {
    for (const r of rd(sgOut)?.results || []) yield fnd({ title: `semgrep: ${r.check_id.split('.').pop()}`, description: redact(r.extra.message), severity: SEV[r.extra.severity] || 'S3', route: null, sourceFiles: [`${r.path}:${r.start.line}`], actual: redact(r.extra.lines || '').slice(0, 200), remediation: 'See rule docs.', feature: r.check_id });
  });
  step('trivy', tr, function* () {
    let k;
    const seenV = new Set(); // monorepos repeat one lockfile entry per app and per platform: the same CVE in the same package version is one finding
    for (const res of rd(trOut)?.Results || []) {
      for (const v of res.Vulnerabilities || []) if (!seenV.has(k = `${v.VulnerabilityID}|${v.PkgName}|${v.InstalledVersion}`) && seenV.add(k)) yield fnd({ title: `${v.VulnerabilityID} in ${v.PkgName}@${v.InstalledVersion}`, description: redact(v.Title || ''), severity: SEV[v.Severity] || 'S3', sourceFiles: [res.Target], remediation: v.FixedVersion ? `Upgrade to ${v.FixedVersion}` : 'No fix available', classification: 'CONFIRMED_DEFECT', confidence: 0.9, feature: 'dependency' });
      for (const m of res.Misconfigurations || []) yield fnd({ title: `${m.ID}: ${m.Title}`, description: redact(m.Description || ''), severity: SEV[m.Severity] || 'S3', sourceFiles: [res.Target], remediation: m.Resolution, feature: 'misconfig' });
    }
  });
  step('gitleaks', gl, function* () {
    const leaks = rd(glOut) || [];
    const ignored = gitIgnored(target, leaks.map((s) => s.File));
    for (const s of leaks) if (!/(^|[\\/])node_modules[\\/]/.test(s.File) && !ignored.has(s.File)) yield fnd({ title: `Secret detected: ${s.RuleID}`, description: `${s.Description}. Value redacted.`, severity: 'S1', priority: 'P0', sourceFiles: [`${s.File}:${s.StartLine}`], actual: '[REDACTED]', classification: 'CONFIRMED_DEFECT', confidence: 0.85, remediation: 'Rotate the secret and remove it from source/history.', feature: 'secret' });
  });
  const status = tools.length === 0 ? 'BLOCKED' : undefined;
  return { tool: tools.join('+') || 'semgrep+trivy+gitleaks', status, blocker: miss.length ? `tool not installed: ${miss.join('; ')}` : null, tests, findings };
}, import.meta.url);
