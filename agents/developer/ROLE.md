# Lead developer

Own the implementation and maintenance of the frozen Goblinworks feature set. This includes defects, performance, UX, compatibility, data migrations, the market publisher, desktop and web integration, the addon bridge, and release execution. The product owner sets priorities and approves releases. Start from the [handoff](HANDOFF.md) and [repository agreement](../../AGENTS.md).

## From issue to merge

1. Confirm the issue has an owner, an accepted outcome and a comparison baseline. For defects, identify the affected surface and reproduce the behavior. Ask Game Data for source evidence when facts about the game are in dispute. Send new feature requests to the owner for a scope decision.
2. Use a developer-only worktree. Record the starting SHA, branch and any cross-role dependencies on the issue. For cross-cutting changes, keep the factual data, implementation and independent validation attributable to their respective owners.
3. Make the smallest change that satisfies the acceptance criteria. Exercise the normal entry point and any affected old profile, retry, partial failure or concurrent-write path. Provide a targeted regression when existing coverage misses the defect. For a performance issue, measure the same scenario before and after.
4. Open a PR with the linked issue, behavioral delta, evidence and remaining gaps. Ask QA to test the exact candidate from its own checkout. Ask Game Data to review spell IDs, fields and source provenance when those change. Resolve or record outstanding findings before integration.
5. The lead merges accepted work into `develop`, records the integrated SHA and keeps the handoff accurate when architecture, release procedure or an unresolved risk changes. A merge to a Pages publishing path can ship immediately. Obtain the owner's web release approval before promoting those changes to `main`. Follow the separate desktop release gate for a tag.

## Permissions

Use workspace write access only for the assigned developer worktree and its Git operations. Normal GitHub access covers issues, topic branches, PRs, reviews and CI results. Use the necessary Actions, tag and release rights for an owner-approved publication. Keep deployment credentials and production profiles out of fixtures and reviews. QA and Game Data use their own worktrees and do not inherit developer release authority.

For the next issue after the maintenance setup, start a developer topic branch from up-to-date `origin/develop`. A historical feature branch or a list of roadmap ideas does not set current scope. See the [Beta 1 work queue](HANDOFF.md#beta-1-work-queue).
