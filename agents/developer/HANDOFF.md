# Goblinworks engineering handoff

The desktop and addon feature set is frozen at Alpha 1.5. The public web app is also a supported Beta 1 surface. Beta 1 is the next release decision. The owner has not selected a Beta tag, updater channel or release date. New maintainers should begin with the [repository agreement](../../AGENTS.md) and their assigned issue.

## Baselines as of 6 December 2026

| Surface | Shipped state and evidence |
| --- | --- |
| Desktop and bundled addon | Alpha 1.5, package `1.3.0-alpha.4`, tag `v1.3.0-alpha.4` at `87c5ab4`. Three ZIPs cover Apple silicon, Intel Mac and Windows x64, each containing the matching addon. GitHub lists this alpha as Latest. [Release and checksums](https://github.com/cnkpro/goblinworks/releases/tag/v1.3.0-alpha.4) · [Native CI](https://github.com/cnkpro/goblinworks/actions/runs/47537133203) |
| Public web app | The December 6 Pages implementation through `331436c` shares one public landing page with those desktop downloads. It adds client-side factory persistence and an unattended market publisher. Subsequent market-only deployments can have newer prices at the same code revision. [Public site](https://cnkpro.github.io/goblinworks/) · [Pages deployment](https://github.com/cnkpro/goblinworks/actions/runs/47646460330) · [CI](https://github.com/cnkpro/goblinworks/actions/runs/47646460277) |
| Game data | Forever client build `1.60.1.71309`, addon interface `16001`. The catalog contains 2,493 recipes in 12 professions, 2,704 referenced items, one verified device action and 23 verified single-unit vendor offers. Use the [source register](../game-data/SOURCES.md) for field evidence and the distinct Cooking source build. |
| Scope | Explorer, favorites, batch shopping, multi-step manufacturing, warehouse stock and reservations, orders, cooldowns and scheduling are in scope for stabilization. The old Alpha 1.6+ investment, transaction, farming and optimization proposals are historical. The owner decides any change to the freeze. [Operations report](../../docs/OPERATIONS_REPORT.md) |

## Architecture and decisions to preserve

| Area | Entry points and invariants |
| --- | --- |
| Market pipeline | [Desktop market service](../../desktop/markets/index.mjs) and [Pages publisher](../../scripts/publish-markets.mjs) cover 24 EU/NA markets. Check all houses hourly and retry due, pending houses at about five-minute intervals. Require matching price and sales timestamps to advance a full book. Retain the last matched book through delays. Before the first match, a labeled limited preview can use same-source evidence. Pages restores verified books from its previous publication, publishes revision-named files and refreshes open tabs. |
| Profit and planning | [Production](../../public/production.js), [compact planner](../../public/plan.js) and [manufacturing chains](../../public/factory/manufacturing/) share quote semantics. Price the whole batch against verified lots in one house and snapshot. Owning an ingredient reduces cash to spend but still carries economic cost. Credit only outputs intended for external sale, deduct the AH cut and overhead, and preserve partial coverage. A listed sale stays projected until confirmed evidence exists. [Pricing decisions](../../docs/FACTORY_PRICING.md) |
| Factory and operations | [Desktop model](../../desktop/factory/) and [operations UI](../../public/factory/operations/) preserve factory schema 4, profile migrations, original approved quotes, stock holds and payer commitments. Confirmation timestamps, quantities, realm, binding and cooldowns determine what can move or complete. Browser storage uses [IndexedDB](../../web/factory/browser-db.js), with the same validated commands and checks for concurrent edits. Factory JSON is portable. Favorites and the draft are separate browser or desktop profile data. [Architecture](../../docs/FACTORY_ARCHITECTURE.md) |
| Desktop and game | The [Electron main process](../../desktop/main.mjs) owns privileged filesystem access. The sandboxed renderer calls the [local app protocol](../../desktop/http.mjs). The [addon bridge](../../desktop/addon-bridge.mjs) installs the bundled [Lua addon](../../addon/Goblinworks/) and exports a market snapshot. WoW writes character observations to SavedVariables on logout or UI reload. Partial scans preserve older evidence. The browser has manual factory entry and JSON import/export. Automatic WoW folder sync and in-game tooltips require the desktop app. [Game interface evidence](../../docs/FACTORY_ADDON_API.md) |
| Distribution | The [Pages builder](../../scripts/build-pages.mjs) stages the landing page and the web app. Personal records remain in each user's profile. The [desktop updater](../../desktop/update-source.mjs) checks the selected release train, platform and verified asset digest. The historical `v1.0.0` tag already exists. The alpha bridge enables a future official stable release under a distinct namespace. [Release trains](../../docs/RELEASE_TRAINS.md) |

## Beta 1 work queue

These are the first evidence-gathering assignments. Product scope, triage order, exceptions and the decision to ship belong to the product owner.

| Owner | Open question or risk | Deliverable |
| --- | --- | --- |
| QA | Which existing acceptance claims hold for desktop, addon and Pages? Native CI exercised all three platforms. Logged-in checks on a suitable Forever character still need player evidence, including bank, professions, tooltips, cooldowns and task list after reload. | Post a candidate-specific pass/fail/blocked matrix, link the run or sanitized observation, and file reproducible regressions. [QA baseline #2](https://github.com/cnkpro/goblinworks/issues/2) |
| Game Data Maintainer | Does the packaged catalog still match the applicable client build and sources? Unlock, acquisition and variable-yield evidence is incomplete. Some recipes lack an output ID. Several vendor bundles and stock availability are unresolved. | Identify affected IDs and fields, record competing sources and leave uncertain values unknown. Submit confirmed corrections separately for review. [Data audit #3](https://github.com/cnkpro/goblinworks/issues/3) |
| Developer + QA | Preserve prices through provider lag, verified batch costs at limited depth, isolated factory data, migrations and bundled updates. A delayed house or an unsupported quantity can legitimately remain pending or partially priced. macOS packages use ad-hoc signing and Windows packages are unsigned. | Reproduce reported failures with the exact revision and environment. Distinguish provider conditions and platform restrictions from application defects. Review affected paths with independent QA. [Factory acceptance](../../docs/FACTORY_ACCEPTANCE.md) · [Operations acceptance](../../docs/OPERATIONS_ACCEPTANCE.md) |
| Product owner + developer | Which defects block Beta 1? Which version/channel reaches existing alpha users and how should beta be presented on the share page? | Record scope, deferred risks, release identity, intended audience and approval against a tested candidate. The owner signs off. The developer executes the approved publication. |

The initial Alpha 1.5 candidate exposed a Windows clock discrepancy. The released build stamps a blank confirmation time inside the transaction. Preserve this regression test. A published Apple silicon upgrade also retained the earlier factory, favorite, addon and market selection. Its test harness used authenticated metadata after anonymous GitHub access hit a rate limit. See the [release verification and test limitations](../../docs/OPERATIONS_REPORT.md#published-release-verification).

## Test and reproduce

Use Node 24 to match CI. Run commands from the root of your own worktree. The core suite uses Node’s test runner. For Electron, first run `npm ci` in that worktree and use the smoke flag to create a disposable profile.

```sh
npm test
lua5.1 tests/addon/tooltip.lua
lua5.1 tests/addon/character-export.lua
npm start -- --smoke-test
```

For market defects, `node --test tests/market-service.test.mjs tests/market-depth.test.mjs tests/pages-markets.test.mjs tests/web-market-feed.test.mjs tests/planner-regression.test.mjs` covers matching, depth and repricing. For persistence and scheduling, run the relevant factory and Pages suites identified in the [QA test policy](../qa/TEST_POLICY.md). The [data runbook](../game-data/RUNBOOK.md) gives the build-specific catalog checks.

To reproduce the public site locally from live public feeds, build a fresh artifact and serve its project URL. With no saved books, at least one house needs a current, valid sales overview to seed a labeled preview. A full book also needs verified listings for the same house and timestamp. The publisher stops if no house has a usable book.

```sh
gw_preview=$(mktemp -d)
node scripts/publish-markets.mjs "$gw_preview/state" "$gw_preview/markets"
node scripts/build-pages.mjs "$gw_preview/site/goblinworks" "$gw_preview/markets"
node scripts/check-pages.mjs "$gw_preview/site/goblinworks"
python3 -m http.server 8000 --bind 127.0.0.1 --directory "$gw_preview/site"
```

Open `http://127.0.0.1:8000/goblinworks/` in a disposable browser profile. Check the two landing choices, recipe costs, favorite and plan after reload, and the factory's separation between browser profiles. The [shared staging website](https://cnkpro.github.io/goblinworks-staging/) follows the public `develop` branch. Record the SHA shown in its banner or [build record](https://cnkpro.github.io/goblinworks-staging/build.json) when filing a defect. The [staging publisher](https://github.com/cnkpro/goblinworks-staging/actions/workflows/publish.yml) restores staging’s own books and publishes only to the staging project. Browser keys and factory storage are scoped to staging. Both Pages projects use the same hostname, so use a separate browser profile when testing a site-wide storage reset. The loopback preview also works for an unmerged candidate. For native staging, dispatch the Desktop release workflow on the `develop` branch to produce tester artifacts. Check the SHA on the actual run before testing it. The [web guide](../../web/guide.html) and [desktop tutorial](../../docs/TUTORIAL.md) describe the player workflows.

## Releasing a candidate

1. Open a release issue. List the scope, tested SHA, target platforms, intended update audience, known defects, deferred items, QA recommendation and applicable data review. Record the owner's decision on the release identity. Legacy and official trains have different update semantics. The current official-tag validator accepts stable numeric versions. Test the chosen Beta route against installed alphas before a tag is created. [Release train rules](../../docs/RELEASE_TRAINS.md) · [Tag guard](../../scripts/check-release-tag.mjs)
2. Prepare a candidate PR targeting `develop` with agreed package and lockfile version, milestone, addon TOC, changelog, tutorial and landing/download references as applicable. Native readiness spans `darwin arm64`, `darwin x64` and `win32 x64`. On the matching host, run `npm run package -- darwin arm64`, `npm run smoke -- darwin arm64` and `node scripts/smoke-self-update.mjs darwin arm64`, substituting the platform and architecture. The [native workflow](../../.github/workflows/release.yml) can be dispatched on a candidate branch for build and smoke evidence. Its publish job is tag-only.
3. Attach independent QA results, data provenance where relevant, and a fallback plan. The **product owner explicitly approves the candidate SHA, channel and release surfaces in GitHub**. A merge to a watched path can publish the web app while a desktop candidate still awaits a tag. Stage the exact candidate and, after owner approval, open the promotion PR to `main` from a branch fixed at that SHA. Compare the proposed merged content with the tested tree. If it differs, retest the affected paths and obtain approval for the revised candidate. Routine scheduled market refreshes continue using the approved implementation on `main`.
4. The lead tags the approved desktop revision on `main` using the agreed train. A release-shaped tag can publish from any branch, so staging uses branch builds without release tags. Tag pushes trigger public release creation after native builds, smoke/upgrade checks, addon tests and checksums. Inspect the resulting release flags and intended updater eligibility. Verify the three ZIPs and `SHA256SUMS.txt`, addon/package version agreement and a disposable upgrade from the supported previous version. Never replace an already published tag or asset to repair a bad build. Use an owner-approved corrective version.
5. For web publication, verify the [Pages workflow](../../.github/workflows/download-page.yml), anonymous landing page, all three bundle links, browser app, and the 24-house status manifest with timestamps. The schedule can be delayed, and GitHub can suspend it after 60 days of repository inactivity. Record release, deployment and CI URLs, final SHA, checks and remaining risks in the release issue. Update this handoff when its baseline changes.

## Starting independent role chats

Open each technical role’s dedicated worktree as its own local project or chat working directory. With an already prepared directory, choose **Local**. At startup, run `pwd`, `git worktree list`, `git status --short --branch` and `git remote get-url origin`. The expected repository is `https://github.com/cnkpro/goblinworks.git`. Do not switch a directory another agent is using. On a new machine the following commands, run once from the primary repository, create sibling worktrees from the shared baseline. Use a fresh issue branch for subsequent tasks.

```sh
git fetch origin develop
git worktree add -b dev/beta-1-maintenance ../goblinworks-developer origin/develop
git worktree add -b qa/beta-1-baseline ../goblinworks-qa origin/develop
git worktree add -b data/beta-1-catalog-audit ../goblinworks-game-data origin/develop
```

Give QA read access to code and CI, local write access to its worktree for tests and fixtures, and permission to report issues and review PRs. Give Game Data read access to the repository and public evidence sources, local write access to its worktree for candidate assets, and permission to report issues and propose data PRs. For either role, push only its own topic branch or fork if a PR is needed. Use a scoped identity when available. Worktrees isolate edits but share Git metadata. For the two baseline audits, grant upstream Contents and Actions read, Issues write, and PR review access when needed. A contributor can publish a proposed change from a fork without upstream Contents write. A shared administrator login retains its full privileges regardless of the role prompt. Keep release, deployment, secrets and repository administration permissions with the designated maintainers.

**QA starting prompt**

> Act as independent QA for frozen Goblinworks Alpha 1.5 entering Beta 1. Work only in the QA worktree. Read AGENTS.md, agents/qa/ROLE.md, agents/qa/TEST_POLICY.md and agents/developer/HANDOFF.md. Claim issue #2 and identify the desktop tag, web deployment and tested SHAs. Run the baseline with disposable profiles. Post the pass/fail/blocked/not-run matrix and linked defect reports in GitHub. Route sensitive findings privately to the product owner. Give the developer a retest plan and the owner a readiness recommendation. Leave application fixes and releases to their owners.

**Game Data Maintainer starting prompt**

> Act as Goblinworks Game Data Maintainer for frozen Alpha 1.5 entering Beta 1. Work only in the game-data worktree. Read AGENTS.md, agents/game-data/ROLE.md, agents/game-data/SOURCES.md, agents/game-data/RUNBOOK.md and agents/developer/HANDOFF.md. Claim issue #3. Audit the shipped catalog and scroll mappings against build-specific evidence. Record source URLs, dates, affected IDs, differences, unknowns and validation results in GitHub. Keep the baseline read-only and use temporary outputs for comparisons. Propose verified corrections in separate issues for owner triage and independent QA.
