import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { discover } from '../../orchestrator/discover.mjs';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'qan-d-'));
  for (const [p, c] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), c); }
  return root;
}

test('discovers stack, routes, apis, entities, roles, integrations', () => {
  const root = repo({
    'package.json': JSON.stringify({ dependencies: { next: '15', react: '19', '@nestjs/core': '10', stripe: '1', '@prisma/client': '5' } }),
    'package-lock.json': '{}',
    'web/app/(marketing)/page.tsx': 'export default () => null',
    'web/app/users/[id]/page.tsx': 'export default () => <form id="profile"></form>',
    'web/app/api/health/route.ts': 'export function GET() {}',
    'web/app/layout.tsx': 'x',
    'api/users.controller.ts': "@Controller('users')\nclass U {\n @Get()\n a(){}\n @Post(':id/ban')\n b(){}\n}",
    'api/server.js': "app.get('/ping', h)",
    'prisma/schema.prisma': 'model User {\n id Int\n}\nenum Role {\n ADMIN\n OWNER\n}',
    'node_modules/x/index.js': "app.get('/hidden', h)",
    'api/users.test.ts': "app.get('/test-only', h)",
  });
  const inv = discover(root);
  const names = (t) => inv.items.filter((i) => i.type === t).map((i) => i.name).sort();
  assert.deepEqual(inv.stack.frameworks, ['nestjs', 'next', 'prisma', 'react']);
  assert.deepEqual(inv.stack.platforms, ['api', 'web']);
  assert.deepEqual(inv.stack.packageManagers, ['npm']);
  assert.deepEqual(names('route'), ['/', '/users/[id]']);
  assert.deepEqual(names('api'), ['/api/health', 'GET /ping', 'GET /users', 'POST /users/:id/ban']);
  assert.deepEqual(names('entity'), ['User']);
  assert.deepEqual(names('role'), ['ADMIN', 'OWNER']);
  assert.deepEqual(names('integration'), ['stripe']);
  assert.deepEqual(names('form'), ['profile']);
  assert.ok(inv.items.every((i) => /^[A-Z]+-\d{3}$/.test(i.id) && /:\d+$/.test(i.source)));
  assert.equal(inv.items.find((i) => i.name === 'POST /users/:id/ban').source, 'api/users.controller.ts:5');
  assert.equal(inv.confidence, 1);
  // stable: same input, same ids
  assert.deepEqual(discover(root), inv);
});

test('empty repo -> low confidence, nothing invented', () => {
  const inv = discover(repo({ 'README.md': '# hi' }));
  assert.equal(inv.items.length, 0);
  assert.ok(inv.confidence < 0.6);
});
