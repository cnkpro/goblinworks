# Working on Goblinworks

Alpha 1.5 is feature-frozen. Beta 1 is the next stabilization milestone. Fixes, verified data corrections, regression coverage and documentation go through triage. The product owner decides scope, priority, exceptions and whether a candidate may ship. Start with the [developer handoff](agents/developer/HANDOFF.md) for the shipped desktop tag, the Pages baseline and current gaps.

| Role | Responsibility |
| --- | --- |
| [Lead developer](agents/developer/ROLE.md) | Own implementation, bug fixes, performance, UX, integration and execution of approved releases. |
| [QA](agents/qa/ROLE.md) | Independently reproduce defects, check regressions, review security boundaries and report candidate results. Follow the [test policy](agents/qa/TEST_POLICY.md). |
| [Game Data Maintainer](agents/game-data/ROLE.md) | Track Forever patches and client builds, verify spell and item evidence, maintain and validate catalog changes. Use the [sources](agents/game-data/SOURCES.md) and [runbook](agents/game-data/RUNBOOK.md). |
| Product owner | Accept or defer scope, order work, resolve tradeoffs and approve the release target and candidate in GitHub. |

## Branches and releases

- `main` is the production source, including the code used by the scheduled price publisher. GitHub requires a PR and a passing `test` check to update this branch. Record the product owner’s release approval in the release issue. Hourly market refreshes and delayed-house retries continue independently of candidate work.
- `develop` is the shared integration branch. Start issue branches from `origin/develop` and explicitly target `develop` in ordinary PRs (`gh pr create --base develop`). Each agent edits only its own worktree. The lead merges accepted candidate work here.
- QA tests the commit shown on the [shared staging site](https://cnkpro.github.io/goblinworks-staging/), or uses the [local web preview or native branch builds](agents/developer/HANDOFF.md#test-and-reproduce). Record the tested SHA in the release issue. The lead opens a promotion PR to `main` from that commit. Any additional code or catalog changes require an affected-path retest and owner approval before shipping. Keep GitHub release tags for owner-approved commits on `main`.

## Working together

- Use one Git worktree and one branch per active writer. **Two agents must never edit the same working directory**, even on different files. Keep the primary checkout available for integration. A second simultaneous task for the same role needs another worktree. Check `git worktree list`, `git status --short --branch` and your assigned path before writing.
- Claim an [issue](https://github.com/cnkpro/goblinworks/issues) before editing. Record the responsible role, scope, acceptance criteria, baseline and affected files. If two issues touch the same implementation, agree on ownership and merge order in the issues. One role can review another role's diff or test its SHA from its own worktree.
- Submit a focused [pull request](https://github.com/cnkpro/goblinworks/pulls) linked to the issue. Include the reason for the change, tested SHA and commands, results, remaining risks and any player-facing effect. QA records the independent retest. Game Data reviews factual changes. The lead integrates accepted PRs. Record owner decisions on priorities, exceptions and publication on the issue or PR.
- End each assignment with a GitHub update giving the branch/commit or PR, completed and outstanding checks, blockers and next owner. The merged files, linked issues, PRs and CI runs are the handoff. Carry consequential decisions out of chat. Send sensitive findings privately to the product owner and keep personal game data and credentials out of the public record.

## Engineering principles

- Preserve existing profiles, favorites, plans, addon settings and updater compatibility. Keep writes revision-checked and recoverable where state can change concurrently. Use disposable profiles and game-folder fixtures for testing.
- Keep prices tied to region, house, snapshot and verified quantities. Keep missing evidence visible. Compute money in copper, distinguish available cash from economic cost, and credit external sales once. Record catalog changes by stable IDs and client build.
- Share calculation and validation code between desktop and web. Keep game filesystem access in the desktop bridge. Use the existing tests and add targeted regressions for behavior changes. Follow the [release gate](agents/developer/HANDOFF.md#releasing-a-candidate) before any publication.
