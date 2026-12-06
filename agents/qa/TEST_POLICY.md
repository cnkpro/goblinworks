# Test policy for Beta 1

Use the GitHub issue or PR as the record for each candidate. Capture the full commit SHA, package tag if applicable, OS and architecture, browser or WoW client build, test command or manual steps, and result. For prices, include the region, house, item or recipe ID, craft count, sale basis, expected calculation in copper, and UTC snapshot. Price and sales timestamps can differ. Use fixed fixtures for reproducible assertions and a dated public snapshot for a live observation.

## Starting a baseline

1. Read the [developer handoff](../developer/HANDOFF.md). In the QA worktree, record `git rev-parse HEAD` and `git status --short --branch`. The shipped desktop baseline is Alpha 1.5, tag `v1.3.0-alpha.4`. Identify the deployed Pages commit separately from the desktop tag.
2. Run the Node suite with Node 24, as in [CI](../../.github/workflows/test.yml). Run the two addon harnesses with Lua 5.1. From the repository root:

   ```sh
   node --version
   npm test
   lua5.1 tests/addon/tooltip.lua
   lua5.1 tests/addon/character-export.lua
   ```

3. Use a disposable browser profile, desktop profile and mock game folder for imports, restore, update and installation tests. For an Electron smoke, install dependencies with `npm ci`, then run `npm start -- --smoke-test`. Preserve the player's installation and SavedVariables. Use a consenting player’s live client only for the in-game observations that require it.
4. Work through the matrix below and record the disposition of each applicable surface. Link existing results for the same SHA. Historical examples and platform-specific skips are useful evidence only within their recorded scope.

| Surface | Evidence to collect |
| --- | --- |
| Prices and retries | Exercise a full scan, mismatch, retry, match and upstream outage with the [market service](../../tests/market-service.test.mjs) and [Pages publisher](../../tests/pages-markets.test.mjs) fixtures. Confirm the last matched book survives, first-run previews are labeled, only due houses retry and an open page recalculates after a new revision. Record the deployment/run and per-house times for any live observation. |
| Profit and production | In one house compare ingredient cost, fees, added crafting costs and output proceeds for a single craft and a batch that spans lots. Check owned stock, internally consumed outputs, an absent price and insufficient depth. Incomplete quantities must stay visible. Use the [factory checks](../../docs/FACTORY_ACCEPTANCE.md). |
| Factory and orders | Check reservation conflicts, transfer eligibility, protection of committed gold, frozen versus repriced orders, cooldowns and confirmation ordering. Verify re-import, backup/restore and restart persistence with synthetic characters. Follow the [manufacturing and operations checklist](../../docs/OPERATIONS_ACCEPTANCE.md). |
| Public browser | Open the share page without signing in. Check all three desktop bundle targets and enter the web app. Switch EU/NA markets, star a recipe, save a plan and reload. Check the same flow at a narrow viewport. Verify private factory data persists in that browser and a second profile starts empty. Review [Pages tests](../../tests/pages-factory.test.mjs) and the [open-tab feed test](../../tests/web-market-feed.test.mjs). |
| Desktop and addon | Review the [native matrix](../../.github/workflows/release.yml) on Apple silicon, Intel Mac and Windows x64. Inspect native launch, archive checksums, app/addon installation and migration of a disposable profile. Use the [addon evidence checklist](../../docs/FACTORY_ADDON_API.md) for a logged-in user's recipe tooltip, character export after reload and task list. Record which checks used a harness and which used the client. |
| Security | Review the affected boundaries in code and existing tests. Check update-source and checksum validation, sandbox and local API restrictions, untrusted import validation, file path handling, and separation of public prices from personal factory data. Handle sensitive findings through the private route in [ROLE.md](ROLE.md). |

The [Alpha 1.5 report](../../docs/OPERATIONS_REPORT.md) records the original native runs and the Windows clock regression. A passing fixture, Linux CI run, or historical native run covers its stated environment. Mark live-client or native checks still awaiting access as unverified.

## Defect and release decisions

Use **Pass** for a reproduced expected result, **Fail** for an observed mismatch, **Blocked** for an unavailable prerequisite, and **Not run** for outstanding coverage. Record a skipped test and its reason explicitly.

For an issue, include the build and environment, minimal steps with synthetic inputs, expected versus actual output, frequency, impact, and a sanitized log, screenshot, or fixture. Identify the last known good SHA if verified. Link any fix PR and record the independent retest SHA and result. Call out security, data loss, broken upgrades, or misleading gold totals immediately, with affected scope and evidence. QA recommends hold or release with an explicit list of failures and gaps. The product owner records acceptance or deferral in GitHub and authorizes release.
