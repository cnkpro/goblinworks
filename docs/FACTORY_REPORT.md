# Goblinworks factory release report

Goblinworks now supports a character-specific manufacturing workflow from an owned material through a costed, reserved production plan. All three alpha milestones use the same Electron application and bundled WoW addon. The market feed runs locally and refreshes independently of character imports.

| Release | Implemented and exercised |
| --- | --- |
| [1.1.0-alpha.5](https://github.com/cnkpro/goblinworks/releases/tag/v1.1.0-alpha.5) | Corrected the sale of intermediates consumed by the plan. Tested shared buying depth, whole crafts, guaranteed variable yields, surplus, inferred demand, bound outputs, missing prices and overhead. Added quote freshness and origin, plus build-pinned catalog requirements. |
| [1.2.0-alpha.1](https://github.com/cnkpro/goblinworks/releases/tag/v1.2.0-alpha.1) | Added local character and profession profiles, explicit recipe ownership, eligibility and personal explorer filters, character opportunities, optional plan assignments, export, backup recovery and restore. Older favorites and unassigned plans retain their existing storage keys. |
| [1.3.0-alpha.1](https://github.com/cnkpro/goblinworks/releases/tag/v1.3.0-alpha.1) | Added warehouse inventory, indexed material-to-recipe search, raw-sale comparisons, donor instructions, plan reservations, game observations and the factory overview. Schema 2 migrates 1.2 profiles. |

## How to verify the result

- Run `npm test` with Node.js 24 and run each script under `tests/addon/` with Lua 5.1. Tests use fictional characters, disposable storage and recorded or synthetic market data. The [manual checklist](FACTORY_ACCEPTANCE.md) follows the normal user workflow.
- On the development Mac, 1.1 passed 57 Node tests and 1.2 passed 72, each with one Windows-only skip. The browser checks covered desktop and 375-pixel layouts. A native archive update preserved the 1.2 personal factory document.
- The 1.3 tests exercise source tracking, invalid and duplicate imports, per-location completeness, cross-market isolation, manual precedence, overbooking, known versus unknown costs, held stock and restart. The desktop smoke creates a Hunter, assigns an eligible craft, allocates a donor's material, reserves and releases it, and imports a synthetic SavedVariables file through the normal sync panel. The separate Lua harness exercises the exporter's game events and API guards.
- Each release tag triggers a matrix build. It verifies all three archives, launches each packaged app, installs a staged native update in a disposable copy and runs the addon fixtures before publishing the bundles with their SHA-256 manifest. The [release workflow](https://github.com/cnkpro/goblinworks/actions/workflows/release.yml) records individual platform results.

The final local 1.3 suite passed 97 of 98 Node tests. The Windows-only rollback test is delegated to the Windows build. Both Lua test files passed. Desktop and 375-pixel Chromium checks covered creating three profession profiles, filtered ownership, transfers and held stock. A further 15,000 generated one-tier plans exercised allocation conservation. A serialized Lua export from the synthetic Forever client also passed through the desktop importer with EU and NA characters.

### Published release results

The final release passed on Apple silicon, Intel macOS and Windows x64, including a packaged launch and native update on each platform. Windows passed all 98 Node tests, including the locked-file rollback case. The publish job ran both addon suites under Lua 5.1. All three downloaded public bundles matched the published SHA-256 manifest. The download page serves those same three archives. [Native build and test results](https://github.com/cnkpro/goblinworks/actions/runs/47533404272) · [Download Goblinworks](https://cnkpro.github.io/goblinworks/)

A separate Apple silicon test opened a 1.2 installation with a fictional character, known recipe, gold balance, favorite and a connected mock NA auction house. The app downloaded the public 1.3 archive from GitHub, applied it on quit, migrated the roster, and installed the new addon exporter in the linked game folder. Its prior market selection survived. An earlier attempt with the disposable app inside the development Documents workspace hit a staging cleanup error. The same public update succeeded from a separate local folder. Install the Mac app in a writable Applications folder as described in the tutorial.

## Game API verification

The pinned Forever 1.60.1.71309 client UI and API definitions establish the character identity, realm and region functions, gold and server clock, seven profession slots, guarded local recipe enumeration, recipe cooldowns and container records. Character-bank scans require access to purchased character-bank tabs. The [API evidence and in-game checklist](FACTORY_ADDON_API.md) identifies source paths and describes the synthetic verification. A logged-in player still needs to check an actual profession, character bank and logout or reload on their game installation.

## Limits that affect decisions

- An auction quote depends on a particular house and snapshot. Inferred sales, liquidation and recipe profit are estimates. A missing listing or insufficient verified quantity can leave an amount incomplete.
- Missing unlock or trainer data stays unknown. Manual annotations cover specializations, reputations, Legacy perks, tools, stations and unavailable game observations. A player can correct previously learned recipes or removed professions.
- SavedVariables become available after WoW writes them. The app checks its connected installation once a minute while running. The player supplies the ruleset for each newly discovered character. Mail and auction stock are manual locations. Account and guild banks are outside the character-bank scan.
- Warehouse reserves are holds on local stock. An unassigned plan can still be priced. An assigned plan uses eligible, transferable holdings and needs review if a later scan contradicts reserved quantities. The current planner supports one optional subcraft tier. Cycles and unverified multi-character internal transfers can prevent a complete quote.
- Factory exports contain the roster, holdings, observations and reservations. Moving renderer preferences, favorites and the draft or saved production plans also requires the full desktop profile backup described in the [tutorial](TUTORIAL.md).

## Version 1.4 recommendation

Start with durable production orders carrying a character, recipe ID, quantity, material allocations and a snapshot revision. Connect orders with explicit producer-to-consumer quantities. This gives reservations, transfers and external sales a common record throughout a multi-step craft.

Extend the existing producer and ingredient indexes to evaluate alternate recipes, whole batches, surplus and shared cooldowns. Test the actual Ghost Dye, Enchanted Leather and Mooncloth chains, with a bound intermediate and a partial auction book in each run. Record completion and release or consume stock in one transaction. Revisit SQLite if the resulting order and movement history outgrows the current bounded JSON document.
