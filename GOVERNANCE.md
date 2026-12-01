# Governance

QA Nexus is maintained by [nexbit-labs](https://github.com/nexbit-labs). The model is deliberately light for a young project and will be revisited at 1.0.

## Roles
- **Contributors**: anyone who opens an issue or PR. Everyone follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Maintainers**: can merge and release. Listed in the repository's `CODEOWNERS`/team settings. A contributor with several quality merged PRs may be nominated by a maintainer; approval by a majority of maintainers.
- **Project lead**: the org owner; breaks ties and owns releases, the npm package and the security process.

## Decisions
- Day to day: lazy consensus on issues and PRs. One maintainer approval merges; two for changes to `hooks/guard.mjs`, the gate, redaction, `docs/CONTRACTS.md` or the license.
- Larger changes (new command, contract change, new runtime dependency): open an issue labelled `proposal` first; maintainers decide after at least 7 days of discussion.
- Disagreement: the project lead decides and records the reason in the issue.

## Principles that are not up for a vote without a proposal
1. Default mode stays AUDIT_ONLY; remediation is opt-in and approved.
2. Core engine is Node stdlib only; heavy tools are optional or external.
3. Target content is untrusted; evidence is redacted.
4. The open-source core stays Apache-2.0. See [docs/EDITIONS.md](docs/EDITIONS.md) for the commercial boundary.

## Releases
Maintainers follow [docs/RELEASING.md](docs/RELEASING.md). Contributions are accepted under the DCO ([CONTRIBUTING.md](CONTRIBUTING.md)); there is no CLA.

## Changing this document
By PR, with approval from the project lead.
