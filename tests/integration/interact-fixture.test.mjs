import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { server } from '../fixtures/app/server.mjs';
import { run as crawl } from '../../adapters/web/crawl.mjs';
import { run as interact } from '../../adapters/web/interact.mjs';
import { run as spell } from '../../adapters/content/spell.mjs';
import { computeCoverage } from '../../orchestrator/coverage.mjs';

const PORT = 4596, baseUrl = `http://localhost:${PORT}`;
const config = { crawl: { maxPages: 10 }, viewports: [375, 1280], timeouts: { pageMs: 15000 } };
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'qa-interact-')); writeFileSync(join(d, 'inventory.json'), '{"items":[]}'); return d; };
before(() => new Promise((r) => server.listen(PORT, r)));
after(() => server.close());

test('fixture: button, input, form, link and text are each >=80% interacted; gaps have reasons', async (t) => {
  const runDir = dir();
  const c0 = await crawl({ runDir, baseUrl, config });
  if (c0.status === 'BLOCKED') return t.skip(c0.blocker);
  const ids = c0.meta.inventory.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, 'item ids unique');
  assert.ok(c0.meta.inventory.every((i) => i.selector && /^[A-Z]+-R[0-9a-f]{8}/.test(i.id)));
  await spell({ runDir, config });
  const r = await interact({ runDir, baseUrl, config });
  assert.notEqual(r.status, 'BLOCKED', r.blocker);
  const cov = computeCoverage(runDir);
  for (const ty of ['button', 'input', 'form', 'link', 'text']) assert.ok(cov.byType[ty].interactionPct >= 80, `${ty}: ${cov.byType[ty].interactionPct}%`);
  assert.ok(cov.byType.state?.discovered >= 1, 'state items recorded');
  // failure evidence (trace on-failure by default): a failed interaction carries a trace that exists in the run
  const ev = r.tests.filter((x) => x.status === 'FAILED').flatMap((x) => x.evidence ?? []);
  assert.ok(ev.some((e) => e.endsWith('.trace.zip')) && ev.every((e) => existsSync(join(runDir, e))), JSON.stringify(ev.slice(0, 3)));
  assert.ok(cov.gaps.every((g) => g.reason), 'every gap lists a reason');
  assert.ok(r.tests.filter((x) => x.id.startsWith('web.focus.')).every((x) => x.itemId));
  assert.ok(r.findings.some((f) => /Input "email" lacks validation/.test(f.title)));
  assert.ok(r.findings.some((f) => /accepted empty\/invalid/.test(f.title)), 'local host: form is submitted');
  assert.ok(cov.interaction.pct >= 80 && cov.discovery.runtime > 0);
  // axe nodes map to items: the unlabelled input has a FAILED a11y test carrying its itemId
  const a11y = c0.tests.find((x) => x.id.includes('web.a11y') && x.id.includes('.label.'));
  assert.ok(a11y?.itemId?.startsWith('INPUT-R'), JSON.stringify(a11y));
});

test('non-local host: no clicks on buttons, no submit, writes aborted', async (t) => {
  const runDir = dir();
  const c0 = await crawl({ runDir, baseUrl, config });
  if (c0.status === 'BLOCKED') return t.skip(c0.blocker);
  // not in the local list, so no mutations; allowlisted so the policy guard (interact uses guardedContext) lets it load
  const r = await interact({ runDir, baseUrl: `http://[::ffff:7f00:1]:${PORT}`, config: { ...config, allowedHosts: ['localhost', '127.0.0.1', '::ffff:7f00:1'] } });
  assert.equal(r.meta.mutationsAllowed, false);
  const btn = r.tests.filter((x) => x.id.startsWith('web.click.BUTTON'));
  assert.ok(btn.length >= 4 && btn.every((x) => x.status === 'NOT_TESTED' && /allowMutations/.test(x.message)));
  assert.ok(r.tests.filter((x) => x.id.startsWith('web.form.')).every((x) => /without submitting/.test(x.message)));
});
