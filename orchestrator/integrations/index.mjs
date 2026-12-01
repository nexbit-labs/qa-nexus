// Registry. publish('github'|'jira'|'azure'|'notify'|'otel'|'sentry', opts) -> result object; dry-run unless opts.apply.
import { publishIssues } from './common.mjs';
import github from './github-issues.mjs';
import jira from './jira.mjs';
import azure from './azure-devops.mjs';
import { publishNotify } from './notify.mjs';
import { publishOtel } from './otel.mjs';
import { publishSentry } from './sentry.mjs';

export const TARGETS = { github: github, 'github-issues': github, jira, azure, 'azure-devops': azure };
const OTHER = { notify: publishNotify, otel: publishOtel, sentry: publishSentry };
export const NAMES = ['github', 'jira', 'azure', 'notify', 'otel', 'sentry'];

export function publish(to, opts) {
  if (TARGETS[to]) return publishIssues(TARGETS[to], opts);
  if (OTHER[to]) return OTHER[to](opts);
  throw new Error(`unknown integration "${to}" (have: ${NAMES.join(', ')})`);
}
