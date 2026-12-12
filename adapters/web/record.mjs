// Recorder: `npx playwright codegen` output -> write-test step list -> the same spec, runner and bounded healer.
// convert() is a line parser for codegen's playwright-test target, not a JS evaluator: anything it cannot map 1:1 becomes a
// step write-test rejects (css/xpath/nth keys, action "unsupported"), so a brittle or unknown recording never compiles silently.
// Typed values that look like personal data are replaced by synthetic placeholders; warnings name the step, never the value.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { authorize } from '../../orchestrator/policy.mjs';
import { validate, writeTest, fileSlug, SECRET_FIELD, RESERVED_MAIL, EMAILS } from './write-test.mjs';
import { playwrightCli } from './run-regression.mjs';

const STR = String.raw`'((?:[^'\\]|\\.)*)'`;
const LOC = new RegExp(String.raw`^page\.(?:getBy(Role|Text|Label|Placeholder|TestId)\(${STR}(?:,\s*\{([^}]*)\})?\)|locator\(${STR}\))((?:\.first\(\)|\.last\(\)|\.nth\(\d+\))?)$`);
const ACT = new RegExp(String.raw`^await (.+)\.(click|fill|selectOption|check|press)\((?:${STR})?\);$`);
const EXP = new RegExp(String.raw`^await expect\((.+)\)\.(toBeVisible|toBeHidden|toBeEnabled|toBeDisabled|toBeChecked|toContainText|toHaveValue|toHaveURL)\((?:${STR})?\);$`);
const GOTO = new RegExp(String.raw`^await page\.goto\(${STR}\);$`);
const STATE = { toBeVisible: 'visible', toBeHidden: 'hidden', toBeEnabled: 'enabled', toBeDisabled: 'disabled', toBeChecked: 'checked' };
const unq = (s) => s.replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t', r: '\r' })[c] ?? c);

/** Codegen locator source -> step locator keys ({role,name} | {label} | ... | {css}/{xpath} flagged brittle). null = not a locator. */
function locator(src) {
  const m = src.match(LOC);
  if (!m) return null;
  const [, by, arg, opts, sel, tail] = m;
  let o;
  if (sel !== undefined) { const v = unq(sel); o = /^(xpath=|\/\/|\.\.)/.test(v) ? { xpath: v } : { css: v }; }
  else if (by === 'Role') o = { role: unq(arg), name: unq(opts?.match(new RegExp(String.raw`name:\s*${STR}`))?.[1] ?? '') };
  else o = { [{ Text: 'text', Label: 'label', Placeholder: 'placeholder', TestId: 'testId' }[by]]: unq(arg) };
  if (tail && tail !== '.first()') o.nth = tail.replace(/^\.|\(\)$/g, ''); // position-based: write-test rejects the key
  return o;
}

/** Replaces a typed value that looks like personal data. Returns the value to keep and a reason (no reason = kept as typed). */
function scrub(field, v, fill = true) {
  if (fill && SECRET_FIELD.test(field)) return [{ synthetic: 'password' }, 'went into a secret-looking field (use {"env": "NAME"} for a real login)'];
  if ((v.match(EMAILS) ?? []).some((e) => !RESERVED_MAIL.test(e))) return [{ synthetic: 'email' }, 'looked like a real email'];
  if (/\d(?:[ -]?\d){12,18}/.test(v)) return [{ synthetic: 'text' }, 'looked like a card or account number (use a provider test number via {"env": "NAME"})'];
  if (/^\+?[\d\s().-]{7,}$/.test(v) && v.replace(/\D/g, '').length >= 7) return [{ synthetic: 'phone' }, 'looked like a phone number'];
  if (/name/i.test(field) && /^\p{Lu}\p{Ll}+(\s\p{Lu}\p{Ll}+)+$/u.test(v)) return [{ synthetic: 'name' }, 'looked like a person\'s name'];
  return [v, null];
}

/** codegen source -> { spec: {name, steps}, warnings }. Same-origin gotos become paths; other origins stay absolute (host-checked). */
export function convert(source, { name = 'recorded test' } = {}) {
  const steps = [], warnings = [], typed = new Set();
  // A replaced value must not come back through an assertion or an unconverted line's text.
  const personal = (v) => typeof v === 'string' && ([...typed].some((t) => v.includes(t)) || !!scrub('', v, false)[1]);
  const unsupported = (at, line) => ({ action: 'unsupported', note: `${at}: ${line.replace(new RegExp(STR, 'g'), (lit, inner) => (personal(unq(inner)) ? "'<redacted>'" : lit))}` });
  const leaks = (s) => Object.entries(s).some(([k, v]) => k !== 'action' && k !== 'value' && personal(v)) || (s.action === 'expect' && personal(s.value));
  let origin = null;
  const lines = String(source).split('\n').map((l) => l.trim());
  for (const [i, line] of lines.entries()) {
    if (!line || /^(\/\/|import |test\(|\}\);?$)/.test(line)) continue;
    const at = `line ${i + 1}`;
    let m;
    if ((m = line.match(GOTO))) {
      const url = unq(m[1]);
      let u; try { u = new URL(url); } catch { /* relative */ }
      origin ??= u?.origin ?? null;
      steps.push({ action: 'goto', url: u && u.origin === origin ? `${u.pathname}${u.search}` : url });
    } else if ((m = line.match(EXP)) && m[2] === 'toHaveURL' && m[1] === 'page' && m[3] !== undefined) {
      let u; try { u = new URL(unq(m[3]), origin ?? 'http://x'); } catch { /* bad */ }
      steps.push(u && (!origin || u.origin === origin) ? { action: 'expectUrl', path: u.pathname } : unsupported(at, line));
    } else if (m && locator(m[1])) {
      const s = { action: 'expect', ...locator(m[1]) };
      if (STATE[m[2]]) s.state = STATE[m[2]]; else if (m[3] !== undefined) s[m[2] === 'toContainText' ? 'contains' : 'value'] = unq(m[3]);
      else { steps.push(unsupported(at, line)); continue; }
      steps.push(leaks(s) ? { action: 'unsupported', note: `${at}: assertion repeats typed personal data (not kept); assert on something else` } : s);
    } else if ((m = line.match(ACT)) && locator(m[1])) {
      const loc = locator(m[1]), act = m[2] === 'selectOption' ? 'select' : m[2];
      const s = { action: act, ...loc };
      if (act === 'press') s.key = unq(m[3] ?? '');
      if (act === 'fill' || act === 'select') {
        const raw = unq(m[3] ?? ''), [v, why] = scrub(`${loc.label ?? ''} ${loc.name ?? ''} ${loc.placeholder ?? ''} ${loc.testId ?? ''} ${loc.css ?? ''}`, raw, act === 'fill');
        s.value = v;
        if (why && raw.length >= 4) typed.add(raw);
        // codegen records a click to focus before every fill: drop it, the fill focuses the field itself.
        const { action: prevAct, ...prevLoc } = steps.at(-1) ?? {};
        if (act === 'fill' && prevAct === 'click' && JSON.stringify(prevLoc) === JSON.stringify(loc)) steps.pop();
        if (why) warnings.push(`step ${steps.length + 1} (${act}): typed value ${why}; replaced with {"synthetic": "${v.synthetic}"}`);
      }
      steps.push(leaks(s) ? { action: 'unsupported', note: `${at}: locator repeats typed personal data (not kept); use another locator` } : s);
    } else steps.push(unsupported(at, line));
  }
  steps.forEach((s, i) => {
    if (s.css || s.xpath || s.nth) {
      s.note = `BRITTLE: recorded ${s.css ? `CSS "${s.css}"` : s.xpath ? `XPath "${s.xpath}"` : `position ${s.nth}`}; replace with role+name, label, placeholder or testId`;
      warnings.push(`step ${i + 1} (${s.action}): ${s.note}`);
    }
    if (s.action === 'unsupported') warnings.push(`step ${i + 1}: not converted (${s.note}); rewrite it as a write-test step or delete it`);
  });
  return { spec: { name, steps }, warnings, origin };
}

/**
 * Converts a recording and saves it under <target>/.qa-nexus/tests/. Always writes <slug>.steps.json; writes the spec only
 * when the step list validates. Returns { stepsFile, file?, warnings, errors }.
 */
export function save({ target, source, name, config = {}, baseUrl }) {
  const { spec, warnings, origin } = convert(source, { name });
  const errors = validate(spec, { config });
  const o = origin && authorize({ action: 'navigate', url: origin, config, rateLimit: false, log: false });
  if (o && !o.allow) errors.unshift(`recorded on ${origin}: ${o.reason}`);
  const stepsFile = join(resolve(target, '.qa-nexus', 'tests'), `${fileSlug(spec.name)}.steps.json`);
  const d = authorize({ action: 'fs.write', target, path: stepsFile, config });
  if (!d.allow) throw Object.assign(new Error(`refusing to write ${stepsFile}: ${d.reason}`), { policy: true });
  if (errors.length) {
    mkdirSync(dirname(stepsFile), { recursive: true });
    writeFileSync(stepsFile, JSON.stringify(spec, null, 2) + '\n');
    return { stepsFile, warnings, errors };
  }
  return { stepsFile, file: writeTest({ target, spec, config, baseUrl }).file, warnings, errors };
}

/**
 * Launches `playwright codegen` (the pinned install, not a download) on baseUrl, waits for the person to close it, then save().
 * The raw recording lives in a temp dir and is deleted: it may hold what was typed. `run` is injectable for tests.
 */
export function record({ target, baseUrl, name, config = {}, run = spawnSync }) {
  const h = /^https?:\/\//.test(baseUrl ?? '') ? authorize({ action: 'navigate', url: baseUrl, config, rateLimit: false, log: false }) : { allow: false, reason: 'needs an http(s) base URL (--base-url or config.baseUrl)' };
  if (!h.allow) throw Object.assign(new Error(`refusing to record ${baseUrl ?? '(no URL)'}: ${h.reason}`), { policy: true });
  const cli = playwrightCli(target);
  if (!cli) throw new Error('playwright not installed: npm install playwright && npx playwright install chromium');
  const tmp = mkdtempSync(join(tmpdir(), 'qa-nexus-rec-')), outFile = join(tmp, 'recording.spec.js');
  try {
    const r = run(process.execPath, [cli, 'codegen', '--target', 'playwright-test', '--output', outFile, baseUrl], { stdio: 'inherit' });
    if (r.error) throw r.error;
    if (!existsSync(outFile) || !readFileSync(outFile, 'utf8').includes('await ')) throw new Error('codegen closed without recording any step');
    return save({ target, source: readFileSync(outFile, 'utf8'), name: name ?? `recorded ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, config, baseUrl });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
