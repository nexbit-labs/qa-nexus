// Fixes from the first run against a pnpm monorepo (Nivasto): web address guess, git-ignored secrets, package@version redaction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectHints } from '../../bin/qa-nexus-init.mjs';
import { gitIgnored } from '../../adapters/security/static.mjs';
import { redact } from '../../orchestrator/redact.mjs';

const w = (p, s) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, s); };

test('monorepo: the Next app wins over an Expo dev server and a hoisted framework is read from the dev script', () => {
  const t = mkdtempSync(join(tmpdir(), 'qan-fit-'));
  w(join(t, 'package.json'), JSON.stringify({ scripts: { owner: 'expo start --port 8081' }, devDependencies: { next: '15' } }));
  w(join(t, 'apps/admin/package.json'), JSON.stringify({ scripts: { dev: 'vite --port 5174' }, devDependencies: { vite: '6' } }));
  w(join(t, 'apps/web/package.json'), JSON.stringify({ scripts: { dev: 'next dev -p 3100' } }));
  const h = detectHints(t);
  assert.equal(h.baseUrl, 'http://localhost:3100');
  assert.ok(!h.hints.some((x) => x.port === 8081));
});

test('a secret in a git-ignored file is not reported', () => {
  const t = mkdtempSync(join(tmpdir(), 'qan-ign-'));
  spawnSync('git', ['init', '-q', t]);
  w(join(t, '.gitignore'), 'local/\n');
  const ign = gitIgnored(t, [join(t, 'local/key.json'), join(t, 'src/key.json')]);
  assert.deepEqual([...ign], [join(t, 'local/key.json')]);
  assert.equal(gitIgnored(mkdtempSync(join(tmpdir(), 'qan-nogit-')), ['a']).size, 0);
});

test('package@version is not an email; real emails still are', () => {
  assert.equal(redact('cross-spawn@7.0.6 @types/node@20.1.0'), 'cross-spawn@7.0.6 @types/node@20.1.0');
  assert.equal(redact('mail a.b@example.co.in now'), 'mail [EMAIL] now');
});
