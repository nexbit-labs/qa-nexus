// Azure DevOps work items. Config: integrations.azure-devops {orgUrl, project, type}. Env: AZURE_DEVOPS_TOKEN (PAT).
import { http, b64, issueText } from './common.mjs';

export default {
  name: 'azure-devops',
  needs: () => ['AZURE_DEVOPS_TOKEN'],
  build(f, cfg) {
    const { title, body } = issueText(f);
    return [{ op: 'add', path: '/fields/System.Title', value: title }, { op: 'add', path: '/fields/System.Description', value: body.replace(/\n/g, '<br>') },
      { op: 'add', path: '/fields/System.Tags', value: `qa-nexus; ${f.severity}` }, { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: Math.min(4, Number(String(f.priority ?? 'P2').slice(1)) + 1) }];
  },
  async send(patch, cfg, env, ctx) {
    if (!cfg.orgUrl || !cfg.project) throw new Error('integrations.azure-devops.orgUrl/project not set');
    const url = `${cfg.orgUrl.replace(/\/$/, '')}/${encodeURIComponent(cfg.project)}/_apis/wit/workitems/$${cfg.type ?? 'Bug'}?api-version=7.1`;
    const r = await http(url, { headers: { authorization: `Basic ${b64(`:${env.AZURE_DEVOPS_TOKEN}`)}`, 'content-type': 'application/json-patch+json' }, body: patch }, ctx.fetch);
    if (!r.ok) throw new Error(`azure-devops HTTP ${r.status}: ${r.text.slice(0, 200)}`);
    return { key: String(r.json.id), url: r.json._links?.html?.href ?? `${cfg.orgUrl}/${cfg.project}/_workitems/edit/${r.json.id}` };
  },
};
