// Execute generated specs in <target>/.qa-nexus/regression/ (or config.regression.dir, e.g. 'tests' for /qa-write-test specs) with the Playwright test runner (JSON reporter).
// Failures are retried once by the runner: pass-on-retry => flaky (finding + test.flaky). Locator failures get bounded healing (heal.mjs).
import { existsSync, readdirSync, readFileSync, writeFileSync, rmSync, copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve, basename, extname, sep } from 'node:path';
import { lockDown } from '../lib.mjs';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readJson, slug, targetOf, finish, mkFinding, cli, PW_BLOCKER } from './auth.mjs';
import { tryHeal } from './heal.mjs';

const A = 'web.run-regression';
const strip = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');

export function playwrightCli(tgt) {
  for (const base of [join(tgt, 'package.json'), import.meta.url]) {
    try { return join(createRequire(base).resolve('playwright/package.json'), '..', 'cli.js'); } catch { /* try next */ }
  }
  return null;
}

function* flatten(suite) {
  for (const s of suite.specs ?? []) yield s;
  for (const c of suite.suites ?? []) yield* flatten(c);
}

/** Runs `playwright test` in dir; returns the flattened JSON report specs. */
function runPw(cli, dir, env, args) {
  const json = join(dir, `.report-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  return new Promise((res) => {
    const p = spawn(process.execPath, [cli, 'test', '--config', join(dir, 'playwright.config.mjs'), '--reporter=json', ...args], { cwd: dir, env: { ...process.env, ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: json }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
    p.on('close', () => {
      const rep = readJson(json, null); rmSync(json, { force: true });
      res({ specs: rep ? [...flatten(rep)].map((s) => ({ file: s.file, title: s.title, test: s.tests?.[0] })) : [], errors: rep?.errors ?? [], stderr: err });
    });
  });
}

export async function run({ runDir, baseUrl, target, config = {} }) {
  const rc = config.regression ?? {}, t0 = Date.now(), tgt = targetOf(runDir, target), dir = resolve(tgt, '.qa-nexus', rc.dir ?? 'regression'); // 'tests' = /qa-write-test specs
  if (!dir.startsWith(resolve(tgt, '.qa-nexus') + sep)) throw new Error('regression.dir must stay inside .qa-nexus');
  const healMax = rc.heal?.maxAttempts ?? 3, healOn = rc.heal?.enabled !== false;
  const acceptHeals = rc.acceptHeals === true || process.env.QA_NEXUS_ACCEPT_HEALS === '1';
  const skip = (message) => finish(runDir, A, t0, [{ id: A, itemId: null, category: 'regression', status: 'SKIPPED', durationMs: 0, message }], []);
  if (!existsSync(join(dir, 'playwright.config.mjs')) || !readdirSync(dir).some((f) => f.endsWith('.spec.mjs'))) return skip(`no specs in .qa-nexus/${rc.dir ?? 'regression'} (run web.gen-regression or qa-nexus write-test first)`);
  const cli = playwrightCli(tgt);
  if (!cli) return finish(runDir, A, t0, [], [], { blocker: PW_BLOCKER });
  const env = { QA_BASE_URL: baseUrl ?? '' };
  const first = await runPw(cli, dir, env, ['--retries=1']);
  if (!first.specs.length) return finish(runDir, A, t0, [], [], { blocker: `playwright test produced no results: ${strip(first.errors[0]?.message ?? first.stderr).split('\n')[0] || 'unknown error'}` });

  const items = readJson(join(runDir, 'inventory.json'), {}).items ?? [];
  const tests = [], findings = [];
  // Trace/video the runner kept (config `use` from gen-regression: retain-on-failure by default). Copied into the run now:
  // every later runner call (healing) wipes its outputDir.
  const captured = new Map(first.specs.map((s) => {
    const base = `regression.${slug(basename(s.file).replace(/\.spec\.mjs$/, ''))}`, out = [];
    (s.test?.results ?? []).forEach((r, i) => (r.attachments ?? []).filter((a) => ['trace', 'video'].includes(a.name) && a.path && existsSync(a.path)).forEach((a) => {
      const rel = join('evidence', 'web', 'capture', `${base}.${i + 1}${a.name === 'trace' ? '.trace.zip' : extname(a.path)}`);
      try { mkdirSync(join(runDir, 'evidence', 'web', 'capture'), { recursive: true }); copyFileSync(a.path, join(runDir, rel)); lockDown(join(runDir, rel)); out.push(rel); } catch { /* best effort */ }
    }));
    return [s, out];
  }));
  for (const s of first.specs) {
    const file = join(dir, basename(s.file)), base = basename(s.file).replace(/\.spec\.mjs$/, '');
    const id = `${A}.${slug(base)}`, route = s.title.split(' ')[0].startsWith('/') ? s.title.split(' ')[0] : null;
    const status = s.test?.status, last = s.test?.results?.at(-1), firstErr = s.test?.results?.[0]?.error;
    const evidence = captured.get(s) ?? [];
    const t = { id, itemId: null, category: 'regression', status: 'PASSED', durationMs: last?.duration ?? 0, message: s.title, ...(evidence.length ? { evidence } : {}) };
    if (status === 'skipped') t.status = 'SKIPPED';
    else if (status === 'flaky') {
      Object.assign(t, { flaky: true, retries: 1, attempt: 2, message: `${s.title}: passed only on retry` });
      findings.push(mkFinding({ title: `Flaky regression test: ${s.title}`, description: `Failed first, passed on retry. First error: ${strip(firstErr?.message).split('\n')[0]}`, category: 'regression', classification: 'SUSPECTED_DEFECT', severity: 'S3', priority: 'P2', route, evidence, reportedBy: A, remediation: 'Fix the race or the test; flaky tests hide real regressions.' }));
    } else if (status === 'unexpected') {
      const err = last?.error ?? firstErr, text = readFileSync(file, 'utf8');
      const itemFor = (expr) => items.find((i) => i.meta?.route === route && ((i.meta?.selector && expr?.includes(JSON.stringify(i.meta.selector))) || (i.name && expr?.includes(JSON.stringify(i.name)))));
      const h = healOn && err ? await tryHeal({ specFile: file, error: err, item: itemFor(err && text.split('\n')[(err.location?.line ?? 1) - 1]), maxAttempts: healMax, runSpec: async (f) => { const r = await runPw(cli, dir, env, ['--retries=0', basename(f)]); return r.specs.length > 0 && r.specs.every((x) => x.test?.status === 'expected'); } }) : { healed: false, attempts: 0 };
      if (h.healed) {
        Object.assign(t, { healed: true, message: `${s.title}: healed locator (${h.newLocator})` });
        if (acceptHeals) writeFileSync(file, h.text);
        findings.push(mkFinding({ title: `Selector healed: ${route ?? base}`, description: `Locator ${h.oldLocator} no longer matched; ${h.newLocator} passes the unchanged assertion (attempt ${h.attempts}/${healMax}). ${acceptHeals ? 'Spec updated (--accept-heals).' : 'Spec NOT rewritten: rerun with --accept-heals to keep it.'}`, category: 'regression', classification: 'TECH_DEBT', severity: 'S3', priority: 'P3', route, reportedBy: A, expected: h.oldLocator, actual: h.newLocator, remediation: 'The element changed; update the generated locator source (inventory selector) or add a stable data-testid.' }));
      } else {
        Object.assign(t, { status: 'FAILED', message: `${s.title}: ${strip(err?.message).split('\n')[0]}` });
        findings.push(mkFinding({ title: `Regression test failed: ${s.title}`, description: strip(err?.message).slice(0, 600) + (h.reason ? `\n(not healed: ${h.reason})` : ''), category: 'regression', classification: 'SUSPECTED_DEFECT', severity: 'S2', priority: 'P1', route, evidence, reportedBy: A, steps: [`Open ${route ?? s.title}`, `Run ${basename(s.file)}`], expected: 'generated assertions pass', actual: strip(err?.message).split('\n')[0] }));
      }
    }
    tests.push(t);
  }
  rmSync(join(dir, '.results'), { recursive: true, force: true }); // the runner's own copies of traces (unredacted) stay out of the target dir
  return finish(runDir, A, t0, tests, findings);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli(run);
