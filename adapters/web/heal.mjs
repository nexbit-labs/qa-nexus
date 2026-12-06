// Bounded self-healing for generated regression specs.
// A heal substitutes ONLY the locator expression inside an `await expect(<locator>).<matcher>(...)` line; the assertion text is
// untouched and must pass on the healed element. Failures where the element WAS found (visible/status/console assertions) are
// real defects and are never healed. The original spec is never rewritten here; the caller does that only for --accept-heals.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';

const LINE = /^(\s*await expect\()(.+)(\)\.\w+\(.*\);\s*)$/;
const ROLE = { button: 'button', link: 'link', input: 'textbox', form: 'form' };
const FOUND = /Received: (hidden|visible)|strict mode violation|Received string|Received: \d/i; // element exists: the assertion is about its state/value
const q = JSON.stringify;

/** error: Playwright JSON `error` ({message, location}). -> {kind: 'locator'|'assertion', line, expr}. */
export function classifyFailure(error, specText) {
  const msg = String(error?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '');
  const line = error?.location?.line;
  const m = line && specText.split('\n')[line - 1]?.match(LINE);
  // Locator failure only if the element was never found; anything else (hidden state, values, status codes, console errors) is a real assertion failure.
  const notFound = /element\(s\) not found/.test(msg) && !FOUND.test(msg);
  if (m && notFound) return { kind: 'locator', line, expr: m[2] };
  return { kind: 'assertion', line: line ?? null, expr: m?.[2] ?? null };
}

/** Ranked replacements for a locator: role+name, label, test-id, text. `item` = inventory item {type,name,meta}. */
export function candidates(expr, item, max = 4) {
  // No inventory item (recorded / authored specs): fall back to the text the locator itself names.
  const txt = expr.match(/getBy(?:Text|Label|Placeholder)\(("(?:[^"\\]|\\.)*")|name: ("(?:[^"\\]|\\.)*")/)?.slice(1).find(Boolean);
  const name = item?.name ?? (txt && JSON.parse(txt));
  if (!name) return [];
  const id = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const all = [
    ROLE[item?.type] && `page.getByRole(${q(ROLE[item.type])}, { name: ${q(name)} }).first()`,
    `page.getByLabel(${q(name)}).first()`,
    id && `page.getByTestId(${q(id)}).first()`,
    `page.getByText(${q(name)}, { exact: false }).first()`,
  ];
  return [...new Set(all.filter(Boolean))].filter((c) => c !== expr).slice(0, max);
}

/** Healed source text: exactly one line differs and only inside the expect(...) argument. Throws if that invariant breaks. */
export function substitute(specText, line, oldExpr, newExpr) {
  const lines = specText.split('\n'), m = lines[line - 1]?.match(LINE);
  if (!m || m[2] !== oldExpr) throw new Error('assertion line changed; refusing to heal');
  lines[line - 1] = `${m[1]}${newExpr}${m[3]}`;
  const out = lines.join('\n');
  if (substitute.reverse(out, line, newExpr, oldExpr) !== specText) throw new Error('heal would alter more than the locator');
  return out;
}
substitute.reverse = (text, line, from, to) => { const l = text.split('\n'), m = l[line - 1].match(LINE); l[line - 1] = `${m[1]}${to}${m[3]}`; return l.join('\n'); };

/**
 * Try up to maxAttempts alternatives. runSpec(file) -> Promise<boolean> runs that single spec file and says whether it passed.
 * Returns {healed:true, oldLocator, newLocator, attempts, text} or {healed:false, attempts, reason}.
 */
export async function tryHeal({ specFile, error, item, runSpec, maxAttempts = 3 }) {
  const text = readFileSync(specFile, 'utf8'), c = classifyFailure(error, text);
  if (c.kind !== 'locator') return { healed: false, attempts: 0, reason: 'assertion failure (element found or non-locator): real defect, not healed' };
  const cands = candidates(c.expr, item, maxAttempts);
  if (!cands.length) return { healed: false, attempts: 0, reason: 'no alternative locator available' };
  let attempts = 0;
  for (const cand of cands) {
    attempts++;
    const tmp = join(specFile, '..', `${basename(specFile).replace(/\.spec\.mjs$/, '')}.heal${attempts}.spec.mjs`);
    writeFileSync(tmp, substitute(text, c.line, c.expr, cand));
    try { if (await runSpec(tmp)) return { healed: true, oldLocator: c.expr, newLocator: cand, attempts, line: c.line, text: substitute(text, c.line, c.expr, cand) }; }
    finally { rmSync(tmp, { force: true }); }
  }
  return { healed: false, attempts, reason: `no alternative passed in ${attempts} attempt(s)` };
}
