import { define, test, join, writeFileSync, mkdirSync, blocked } from '../lib.mjs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const DEFAULTS = {
  user: { count: 5, fields: { name: 'person.fullName', email: 'internet.email', phone: 'phone.number' } },
  address: { count: 3, fields: { street: 'location.streetAddress', city: 'location.city', zip: 'location.zipCode' } },
};
const REF_DATE = new Date('2025-01-01T00:00:00Z'); // fixed so dates are reproducible

async function loadFaker(target) {
  try { return (await import('@faker-js/faker')).faker; } catch {}
  try { return (await import(createRequire(resolve(target || '.') + '/').resolve('@faker-js/faker'))).faker; } catch { return null; }
}

// Seeded synthetic data -> <runDir>/data/synthetic.json + cleanup.json. Never touches the target or the network.
export const run = define('data.faker', async ({ runDir, target, config }) => {
  if (!runDir) return { tool: 'faker', status: 'SKIPPED', blocker: 'no runDir', tests: [], findings: [] };
  const faker = await loadFaker(target);
  if (!faker) return blocked('@faker-js/faker', 'npm install -D @faker-js/faker');
  const c = { seed: 1337, entities: DEFAULTS, ...config.data }, seed = Number(c.seed);
  faker.seed(seed); faker.setDefaultRefDate(REF_DATE);
  const data = {}, records = [], tests = [];
  for (const [entity, spec] of Object.entries(c.entities)) {
    const n = Math.min(Math.max(Number(spec.count) || 1, 1), 1000), rows = [];
    for (let i = 0; i < n; i++) {
      const id = `qa-nexus-${seed}-${entity}-${i + 1}`, row = { qaNexusId: id };
      for (const [field, path] of Object.entries(spec.fields || {})) {
        const [ns, fn, extra] = String(path).split('.');
        if (extra || !faker[ns] || typeof faker[ns][fn] !== 'function') { if (i === 0) tests.push(test(`data.faker.${entity}.${field}`, 'database', 'FAILED', `unknown faker path ${path}`)); continue; }
        row[field] = /mail/i.test(field) ? `${id}@example.test` : faker[ns][fn](); // reserved TLD: never reaches a real inbox
      }
      rows.push(row); records.push({ entity, qaNexusId: id });
    }
    data[entity] = rows;
    tests.push(test(`data.faker.${entity}`, 'database', 'PASSED', `${n} records`));
  }
  const dir = join(runDir, 'data'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'synthetic.json'), JSON.stringify({ seed, data }, null, 2));
  writeFileSync(join(dir, 'cleanup.json'), JSON.stringify({ seed, note: 'Delete every record whose qaNexusId is listed here from the test environment after the run.', records }, null, 2));
  return { tool: 'faker', toolVersion: String(faker.version ?? ''), status: tests.some((t) => t.status === 'FAILED') ? 'FAILED' : 'PASSED', tests, findings: [], meta: { outputs: ['data/synthetic.json', 'data/cleanup.json'] } };
}, import.meta.url);
