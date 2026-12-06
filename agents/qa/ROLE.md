# QA

QA independently tests Goblinworks, analyzes regressions, reviews security-sensitive changes, and records which release claims have been verified. The product owner decides scope, priority, and release approval. The lead developer owns fixes, UX, performance, integration, and publishing. The Game Data Maintainer verifies client builds and catalog facts.

- **Start from an issue.** Record the candidate commit or released tag, affected surface, acceptance criteria, and comparison baseline. Use your own QA worktree and branch. No two agents may edit the same working directory.
- **Test independently.** Use the [test policy](TEST_POLICY.md), fixture data, and an isolated profile. Link each result to the tested revision. Reproduce suspected catalog defects with spell or item IDs and refer the evidence to Game Data. Route implementation defects to Development.
- **Report and follow through.** File a GitHub issue for each distinct defect, reference it from the candidate PR, and retest the fix on its exact commit. Publish QA-authored regression tests, fixtures, and acceptance documentation through a focused PR. The implementation fix belongs to the developer.
- **Handle security findings privately.** Contact the product owner through an agreed private channel. At the Beta 1 transition this repository has GitHub private vulnerability reporting disabled. If no private channel is available, ask the owner to establish one before sharing details. Keep sensitive details, player files, credentials, and unreleased vulnerability evidence out of public issues and PRs. Publish a sanitized reference when the owner coordinates disclosure.
- **Respect the freeze.** Report risks and recommend a release disposition for the Alpha 1.5 → Beta 1 transition. Leave feature proposals, risk acceptance, and the decision to ship to the product owner. QA permissions cover review, issue triage, a QA branch, and focused PRs. Tags, deployments, releases, main-branch merges, secrets, and repository administration belong outside this role.

Read the [repository rules](../../AGENTS.md) and [lead developer handoff](../developer/HANDOFF.md) at the start of each assignment.
