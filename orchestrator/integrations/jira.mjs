// Jira Cloud/Server REST v2. Config: integrations.jira {baseUrl, project, issueType}. Env: JIRA_EMAIL, JIRA_API_TOKEN.
import { http, b64, issueText } from './common.mjs';

export default {
  name: 'jira',
  needs: () => ['JIRA_EMAIL', 'JIRA_API_TOKEN'],
  build(f, cfg) {
    const { title, body } = issueText(f);
    return { fields: { project: { key: cfg.project ?? 'QA' }, summary: title, description: body, issuetype: { name: cfg.issueType ?? 'Bug' }, labels: ['qa-nexus', `severity-${f.severity}`] } };
  },
  async send(payload, cfg, env, ctx) {
    if (!cfg.baseUrl) throw new Error('integrations.jira.baseUrl not set');
    const r = await http(`${cfg.baseUrl.replace(/\/$/, '')}/rest/api/2/issue`, { headers: { authorization: `Basic ${b64(`${env.JIRA_EMAIL}:${env.JIRA_API_TOKEN}`)}` }, body: payload }, ctx.fetch);
    if (!r.ok) throw new Error(`jira HTTP ${r.status}: ${r.text.slice(0, 200)}`);
    return { key: r.json.key, url: `${cfg.baseUrl.replace(/\/$/, '')}/browse/${r.json.key}` };
  },
};
