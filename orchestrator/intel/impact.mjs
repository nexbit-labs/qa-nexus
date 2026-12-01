// Change impact: git diff -> affected inventory items (direct + 1-hop importers), risk score, prioritized diff task order.
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readJson, latestRun } from '../state.mjs';
import { discover } from '../discover.mjs';
import { readLedger, itemFailureRates } from '../history/index.mjs';
import { importGraph, sourceFile } from './graph.mjs';

export function changedFiles(target, base, head = 'HEAD') {
  const r = spawnSync('git', ['diff', '--name-only', `${base}...${head}`], { cwd: target, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git diff ${base}...${head} failed: ${r.stderr.trim()}`);
  return r.stdout.split('\n').filter(Boolean);
}

// Which adapter tasks exercise an item type (ids from orchestrator/router.mjs).
const TASKS = { route: ['web.crawl', 'web.visual', 'web.matrix'], page: ['web.crawl', 'web.visual', 'web.matrix'], api: ['api.contract'], form: ['web.crawl'], journey: ['web.crawl', 'web.gen-regression'], entity: ['api.contract'], role: ['web.rbac'], integration: ['api.contract'] };
const TYPE_WEIGHT = { api: 0.7, journey: 0.8, route: 0.5, page: 0.5, form: 0.5, entity: 0.6, integration: 0.6, role: 0.6 };
const SEV_W = { S0: 1, S1: 1, S2: 0.4, S3: 0.1 };

export function analyzeImpact({ target, base, head = 'HEAD', files, config = {}, runDir }) {
  target = resolve(target);
  const changed = files ?? changedFiles(target, base, head);
  const inv = readJson(join(runDir ?? latestRun(target) ?? '/nonexistent', 'inventory.json'), null) ?? discover(target);
  const { importers } = importGraph(target);
  const rates = itemFailureRates(target), ledger = Object.values(readLedger(target));
  const crit = new Set((config.criticalJourneys ?? []).flatMap((j) => (typeof j === 'string' ? [j] : [j.name, j.route])).filter(Boolean));
  const direct = new Set(changed), hop = new Map();
  for (const f of changed) for (const imp of importers.get(f) ?? []) if (!direct.has(imp)) hop.set(imp, f);

  const affected = [];
  for (const it of inv.items) {
    const file = sourceFile(it.source);
    if (!file) continue;
    const via = direct.has(file) ? 'direct' : hop.has(file) ? 'importer' : null;
    if (!via) continue;
    const bad = ledger.filter((e) => e.route === it.name || e.sourceFiles?.includes(file)); // any status: history, not just open
    const sev = Math.max(0, ...bad.map((e) => SEV_W[e.severity] ?? 0));
    const factors = {
      change: via === 'direct' ? 1 : 0.5, failureRate: +(rates[it.id] ?? 0).toFixed(2),
      criticality: crit.has(it.name) || crit.has(it.id) ? 1 : TYPE_WEIGHT[it.type] ?? 0.3, severityHistory: sev,
    };
    const risk = Math.round(40 * factors.change + 25 * factors.failureRate + 20 * factors.criticality + 15 * factors.severityHistory);
    affected.push({ id: it.id, type: it.type, name: it.name, source: it.source, via, viaFile: via === 'direct' ? file : hop.get(file), risk, factors });
  }
  affected.sort((a, b) => b.risk - a.risk || a.id.localeCompare(b.id));

  // Task order for a `diff` profile: each adapter ranked by the highest-risk item it must cover; security.static always last-but-run.
  const byTask = new Map();
  for (const a of affected) for (const t of TASKS[a.type] ?? []) { const e = byTask.get(t) ?? { task: t, priority: 0, items: [] }; e.priority = Math.max(e.priority, a.risk); e.items.push(a.id); byTask.set(t, e); }
  const order = [...byTask.values()].sort((a, b) => b.priority - a.priority || a.task.localeCompare(b.task));
  if (changed.length && !byTask.has('security.static')) order.push({ task: 'security.static', priority: 0, items: [] });
  const mapped = new Set(affected.flatMap((a) => [a.viaFile, sourceFile(a.source)]));
  return { base, head, changedFiles: changed, affected, unmapped: changed.filter((f) => !mapped.has(f)), order };
}
