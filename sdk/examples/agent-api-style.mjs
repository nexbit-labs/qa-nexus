// Example agent: run `node sdk/examples/agent-api-style.mjs <target>` to write <target>/.qa-nexus/agents/api-style-reviewer.md
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineAgent } from '../index.mjs';

export const agent = defineAgent({
  name: 'api-style-reviewer',
  description: 'Reviews API routes against the team naming and error-format conventions.',
  adapters: ['api.contract'],
  prompt: `# API style reviewer
Review the discovered API routes (inventory items of type "api") and the api.contract results.
Flag routes that break REST naming (verbs in paths, inconsistent plurals) or return errors without {"error": {"code", "message"}}.
Category for findings: \`api\`. Use PRODUCT_IMPROVEMENT for style issues, SUSPECTED_DEFECT for wrong status codes.`,
});

if (process.argv[2]) {
  const dir = join(resolve(process.argv[2]), '.qa-nexus/agents');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${agent.name}.md`), agent.markdown);
  console.log(`wrote ${join(dir, agent.name + '.md')}`);
}
