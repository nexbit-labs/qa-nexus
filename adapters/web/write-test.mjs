// Plain-English test authoring, deterministic half: a structured step list -> a Playwright spec in <target>/.qa-nexus/tests/.
// The /qa-write-test command (an LLM with the Playwright MCP) turns the English scenario into the step list; this module
// validates it and emits code. Every string goes through JSON.stringify, so step values can never become code.
// Specs run with web.run-regression (config.regression.dir = 'tests'), the same runner and healer as generated regression.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { authorize } from '../../orchestrator/policy.mjs';
import { slug } from './auth.mjs';

const ACTIONS = { goto: ['url'], click: [], fill: ['value'], select: ['value'], check: [], press: ['key'], expect: ['state', 'contains', 'value'], expectUrl: ['path'] };
const LOC = ['role', 'name', 'label', 'text', 'testId', 'placeholder'];
const STATES = { visible: 'toBeVisible()', hidden: 'toBeHidden()', enabled: 'toBeEnabled()', disabled: 'toBeDisabled()', checked: 'toBeChecked()' };
// ARIA roles Playwright's getByRole accepts that a scenario plausibly targets.
const ROLES = new Set(['alert', 'button', 'cell', 'checkbox', 'columnheader', 'combobox', 'dialog', 'grid', 'heading', 'img', 'link', 'list', 'listitem', 'menu', 'menuitem', 'navigation', 'option', 'radio', 'region', 'row', 'rowheader', 'searchbox', 'slider', 'spinbutton', 'status', 'switch', 'tab', 'table', 'tabpanel', 'textbox', 'banner', 'main', 'form', 'article', 'paragraph']);
const KEYS = /^(Enter|Tab|Escape|Backspace|Delete|Space|Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/;
// Synthetic placeholders; the spec makes a fresh value per run, so tests never carry real or reused personal data.
const DATA = {
  email: '`qa.nexus+${uniq}@example.test`', name: '`QA Nexus ${uniq}`', phone: "'5550100' + String(Math.floor(Math.random() * 1000)).padStart(3, '0')",
  password: '`Qa!${uniq}Xy9`', text: '`qa-nexus ${uniq}`', uuid: 'crypto.randomUUID()',
};
export const RESERVED_MAIL = /@(example\.(com|org|net)|[\w.-]+\.(test|invalid|example))$/i, EMAILS = /[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+/g;
export const SECRET_FIELD = /pass(word)?|secret|token|otp|pin\b|cvv|card|ssn|api.?key/i;
const q = JSON.stringify;
export const fileSlug = (name) => slug(String(name).toLowerCase().replace(/\s+/g, '-'));

/** Validates a step list. Returns a list of error strings ([] = valid). spec: {name, baseUrl?, steps: [...]}. */
export function validate(spec, { config = {} } = {}) {
  const errs = [];
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return ['step list must be a JSON object {name, steps}'];
  for (const k of Object.keys(spec)) if (!['name', 'baseUrl', 'steps', 'scenario'].includes(k)) errs.push(`unknown top-level key "${k}"`);
  if (typeof spec.name !== 'string' || !spec.name.trim()) errs.push('"name" (test title) is required');
  if (spec.baseUrl !== undefined) {
    const d = typeof spec.baseUrl === 'string' && /^https?:\/\//.test(spec.baseUrl) ? authorize({ action: 'navigate', url: spec.baseUrl, config, rateLimit: false, log: false }) : { allow: false, reason: 'must be an http(s) URL' };
    if (!d.allow) errs.push(`baseUrl ${spec.baseUrl}: ${d.reason}`);
  }
  if (!Array.isArray(spec.steps) || !spec.steps.length) return [...errs, '"steps" must be a non-empty array'];
  if (spec.steps.length > 100) errs.push('more than 100 steps: split the scenario');
  spec.steps.forEach((s, i) => {
    const at = `step ${i + 1}${s && typeof s.action === 'string' ? ` (${s.action})` : ''}`;
    if (!s || typeof s !== 'object' || !Object.hasOwn(ACTIONS, s.action)) return errs.push(`${at}: action must be one of ${Object.keys(ACTIONS).join(', ')}`);
    const allowed = ['action', 'note', ...ACTIONS[s.action], ...(['goto', 'expectUrl'].includes(s.action) ? [] : LOC)];
    for (const k of Object.keys(s)) if (!allowed.includes(k)) errs.push(`${at}: unknown or not allowed key "${k}"${/^(not|soft|timeout|optional|force)$/.test(k) ? ' (assertions cannot be weakened)' : ''}`);
    for (const k of Object.keys(s)) if (k !== 'value' && s[k] !== undefined && typeof s[k] !== 'string') errs.push(`${at}: "${k}" must be a string`);
    if (s.action === 'goto') {
      if (typeof s.url !== 'string' || !s.url) errs.push(`${at}: needs "url" (a path like /login or an absolute URL)`);
      else if (!s.url.startsWith('/')) {
        const d = /^https?:\/\//.test(s.url) ? authorize({ action: 'navigate', url: s.url, config, rateLimit: false, log: false }) : { allow: false, reason: 'must be a path starting with / or an http(s) URL' };
        if (!d.allow) errs.push(`${at}: ${s.url}: ${d.reason}`);
      }
      return;
    }
    if (s.action === 'expectUrl') {
      if (typeof s.path !== 'string' || !s.path.startsWith('/')) errs.push(`${at}: needs "path" starting with /`);
      return;
    }
    const kinds = ['role', 'label', 'text', 'testId', 'placeholder'].filter((k) => s[k] !== undefined);
    if (kinds.length !== 1) errs.push(`${at}: needs exactly one locator: role (+name), label, text, testId or placeholder (got ${kinds.join('+') || 'none'}); CSS/XPath are not accepted`);
    if (s.role !== undefined && !ROLES.has(s.role)) errs.push(`${at}: unknown ARIA role "${s.role}"`);
    if (s.role !== undefined && (typeof s.name !== 'string' || !s.name)) errs.push(`${at}: role "${s.role}" needs an accessible "name"`);
    if (s.name !== undefined && s.role === undefined) errs.push(`${at}: "name" only goes with "role"`);
    for (const k of kinds) if (typeof s[k] === 'string' && !s[k].trim()) errs.push(`${at}: "${k}" is empty`);
    if (s.action === 'press' && !KEYS.test(s.key ?? '')) errs.push(`${at}: "key" must be a named key (Enter, Tab, Escape, ArrowDown, ...)`);
    if (s.action === 'expect') {
      const checks = ['state', 'contains', 'value'].filter((k) => s[k] !== undefined);
      if (checks.length > 1) errs.push(`${at}: use one of state, contains, value per expect step`);
      if (s.state !== undefined && !STATES[s.state]) errs.push(`${at}: state must be one of ${Object.keys(STATES).join(', ')}`);
      for (const k of ['contains', 'value']) if (s[k] !== undefined && (typeof s[k] !== 'string' || !s[k])) errs.push(`${at}: "${k}" must be a non-empty string`);
    }
    if (['fill', 'select'].includes(s.action)) {
      const field = `${s.label ?? ''} ${s.name ?? ''} ${s.placeholder ?? ''} ${s.testId ?? ''}`;
      const v = s.value;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const ks = Object.keys(v);
        if (ks.length !== 1 || !((ks[0] === 'synthetic' && Object.hasOwn(DATA, v.synthetic)) || (ks[0] === 'env' && /^[A-Z][A-Z0-9_]*$/.test(v.env ?? ''))))
          errs.push(`${at}: value object must be {"synthetic": "${Object.keys(DATA).join('|')}"} or {"env": "UPPER_CASE_NAME"}`);
      } else if (typeof v !== 'string') errs.push(`${at}: needs "value" (a string, {"synthetic": ...} or {"env": ...})`);
      else if (s.action === 'fill' && SECRET_FIELD.test(field)) errs.push(`${at}: literal value for a secret-looking field; use {"synthetic": "password"} or {"env": "NAME"}`);
      else if ((v.match(EMAILS) ?? []).some((m) => !RESERVED_MAIL.test(m))) errs.push(`${at}: email "${v}" is not synthetic; use {"synthetic": "email"} or an @example.com / .test address`);
      else if (/\d(?:[ -]?\d){12,18}/.test(v)) errs.push(`${at}: value looks like a card or account number; use synthetic data`);
    }
  });
  const last = spec.steps.at(-1)?.action;
  if (!spec.steps.some((s) => s?.action === 'expect' || s?.action === 'expectUrl')) errs.push('no assertion: add at least one expect or expectUrl step');
  if (last !== 'expect' && last !== 'expectUrl') errs.push('the last step must be an assertion (expect or expectUrl), so the final action is checked');
  if (spec.steps[0]?.action !== 'goto') errs.push('the first step must be goto');
  return errs;
}

const locator = (s) => s.role ? `page.getByRole(${q(s.role)}, { name: ${q(s.name)} })`
  : s.label ? `page.getByLabel(${q(s.label)})` : s.testId ? `page.getByTestId(${q(s.testId)})`
    : s.placeholder ? `page.getByPlaceholder(${q(s.placeholder)})` : `page.getByText(${q(s.text)})`;
const valueOf = (v) => typeof v === 'string' ? q(v) : v.synthetic ? `data.${v.synthetic}` : `process.env[${q(v.env)}] ?? ''`;

/** Step list -> spec source. Throws with every validation error listed. Same input -> byte-identical output. */
export function compile(spec, { config = {}, importFrom } = {}) {
  const errs = validate(spec, { config });
  if (errs.length) throw Object.assign(new Error(`invalid step list:\n- ${errs.join('\n- ')}`), { errors: errs });
  const from = importFrom ?? config.regression?.importFrom ?? 'playwright/test';
  const used = [...new Set(spec.steps.flatMap((s) => (s.value && typeof s.value === 'object' && s.value.synthetic ? [s.value.synthetic] : [])))].sort();
  const lines = spec.steps.map((s) => {
    const c = s.note ? `  // ${String(s.note).replace(/[\r\n\u2028\u2029]+/g, ' ')}\n` : '';
    const L = ['goto', 'expectUrl'].includes(s.action) ? null : `${locator(s)}.first()`;
    switch (s.action) {
      case 'goto': return `${c}  await page.goto(${q(s.url)});`;
      case 'click': return `${c}  await ${L}.click();`;
      case 'fill': return `${c}  await ${L}.fill(${valueOf(s.value)});`;
      case 'select': return `${c}  await ${L}.selectOption(${valueOf(s.value)});`;
      case 'check': return `${c}  await ${L}.check();`;
      case 'press': return `${c}  await ${L}.press(${q(s.key)});`;
      case 'expectUrl': return `${c}  await page.waitForURL((u) => u.pathname === ${q(s.path)});\n  expect(new URL(page.url()).pathname).toBe(${q(s.path)});`;
      default: // expect: one line each, the shape heal.mjs may re-locate (never the matcher)
        return `${c}  await expect(${L}).${s.contains ? `toContainText(${q(s.contains)})` : s.value ? `toHaveValue(${q(s.value)})` : STATES[s.state ?? 'visible']};`;
    }
  });
  const route = spec.steps[0].url.startsWith('/') ? spec.steps[0].url : new URL(spec.steps[0].url).pathname;
  const title = `${route} ${spec.name.replace(/\s+/g, ' ').trim()}`; // run-regression reads the route from the first word
  return `// generated by QA Nexus write-test from ${fileSlug(spec.name)}.steps.json -- edit the steps and regenerate
import { test, expect } from ${q(from)};
${used.length ? `\nconst uniq = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);\nconst data = { ${used.map((k) => `${k}: ${DATA[k]}`).join(', ')} };\n` : ''}
test(${q(title)}, async ({ page }) => {
${lines.join('\n')}
});
`;
}

/**
 * Writes <target>/.qa-nexus/tests/<slug>.spec.mjs (+ .steps.json and playwright.config.mjs). `out` = another spec path,
 * allowed only where the policy allows writes (target source only in REMEDIATION with an approved worktree).
 */
export function writeTest({ target, spec, config = {}, baseUrl, out }) {
  const text = compile(spec, { config });
  const url = baseUrl ?? spec.baseUrl ?? config.baseUrl ?? 'http://localhost:3000';
  const h = authorize({ action: 'navigate', url, config, rateLimit: false, log: false });
  if (!h.allow) throw Object.assign(new Error(`refusing base URL ${url}: ${h.reason}`), { policy: true });
  const dir = resolve(target, '.qa-nexus', 'tests'), name = fileSlug(spec.name);
  const file = out ? resolve(target, out) : join(dir, `${name}.spec.mjs`);
  const d = authorize({ action: 'fs.write', target, path: file, config });
  if (!d.allow) throw Object.assign(new Error(`refusing to write ${file}: ${d.reason}`), { policy: true });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (!out) {
    writeFileSync(join(dir, `${name}.steps.json`), JSON.stringify(spec, null, 2) + '\n');
    writeFileSync(join(dir, 'playwright.config.mjs'), `// generated by QA Nexus -- do not edit; regenerate instead\nexport default { testDir: '.', outputDir: './.results', testMatch: '*.spec.mjs', use: { baseURL: process.env.QA_BASE_URL || ${q(url)} } };\n`);
  }
  return { file, dir: dirname(file) };
}

export const readSteps = (f) => {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { throw new Error(`cannot read step list ${f}: ${e.message}`); }
};
