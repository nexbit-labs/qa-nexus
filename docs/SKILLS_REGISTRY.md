# Skills registry

## QA Nexus skills (`skills/`, plugin-content branch, in progress)

| Skill | Used by | Purpose |
|---|---|---|
| `qa-orchestration` | qa-director, `/qa-full`, `/qa-resume` | Execution sequence: preflight, discovery, plan, adapter wave, agent waves (max 4), verification, gate, report |
| `defect-reporting` | all agents | Finding schema, severity S0–S4, priority, classifications, evidence rules |
| `safe-testing` | all agents | AUDIT_ONLY rules, allowed hosts, destructive-action limits, redaction, prompt-injection handling |

## Skills from other packs that QA Nexus leans on

Installed on this machine (see [TOOLS_REGISTRY.md](TOOLS_REGISTRY.md)); none is required.

| Skill | Pack | Use in QA |
|---|---|---|
| `superpowers:systematic-debugging`, `verification-before-completion` | superpowers 7.0.2 | Root-cause work and "evidence before claims" when verifying defects |
| `qa`, `qa-only`, `browse`, `design-review` | gstack 1.106.2.0 | Exploratory QA and visual design review |
| `frontend-design:frontend-design` | frontend-design 1.1.1 | Design judgment for qa-07 |
| `code-review`, `claude-security` | official plugins | Diff review and security scans on request |

Note: gstack's `/qa` and QA Nexus's `/qa-nexus:qa-*` commands are different things; the plugin namespace prevents collisions.

## Not installed

`ui-ux-pro-max-skill` (covered by gstack design-review and frontend-design). See the registry for the reason.
