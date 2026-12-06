# Factory milestones

The starting point is release 1.1.0-alpha.4 and main commit 6cf60d2. The only post-tag change was a README update. The working tree was clean. GitHub had no open issues or pull requests at inspection. Baseline verification on Apple silicon passed 46 Node tests and the Lua tooltip suite. One native Windows rollback test runs on Windows.

| Milestone | User outcome | Acceptance gate |
| --- | --- | --- |
| 1.1 | Trust the cost, sales assumptions and source of a quote. | Exercise existing market, favorites, planner, addon and updater paths. Test internal consumption, incomplete data and catalog evidence. |
| 1.2 | Track characters and learned recipes, filter by eligibility, and assign crafts. | Create distinct character profiles, check eligibility, restart with the same profile, export and restore. |
| 1.3 | Use local warehouse stock, find recipes for a material, reserve quantities and import supported character observations. | Verify market isolation, transfers, conservation under concurrent reservations, partial scans and failure recovery. |

Each milestone is committed and tested separately. Public builds use the repository's tagged native release workflow. User-facing instructions and acceptance records are updated with each milestone. Recursive order optimization and realized auction accounting are deferred.

### 1.1 changed files

Pricing and internal use are in `public/production.js` and `public/plan.js`. Quote context is shared by the renderer and reflected in the addon export. The catalog builder and packaged catalog carry requirement evidence. Desktop smoke tests now exercise a real recipe through Explorer, Favorites and Plan on a disposable profile. The detailed catalog and pricing notes and the acceptance checklist supplement the existing tutorial.

### 1.2 changed files

`desktop/factory/` owns schema validation, backups, revisions and local HTTP commands. The renderer client and character, ownership, opportunity and eligibility modules live in `public/factory/`. The standalone `factory.html` document shares navigation and styling with the existing explorer. The plan retains its existing storage key with an optional assignment map. Unit, local-protocol, packaged UI and native updater smokes exercise the new data.

### 1.3 changed files

`desktop/factory/` contains the storage migration, warehouse commands, SavedVariables discovery, constrained parser and merge. `addon/Goblinworks/CharacterExport.lua` supplies the opposite direction to the existing price snapshot. `public/factory/` provides the warehouse, indexed material search, valuations, overview and sync controls. `public/plan.js` integrates stock and reservations with the existing planner. Packaging, addon copy/upgrade checks, full desktop smoke coverage and the tutorial cover both app and addon. See the [milestone report](FACTORY_REPORT.md) for what was verified and the next design choices.

## Alpha 1.4 and 1.5 baseline

The published 1.3 alpha and main commit a3b5079 have the same application code. The later commit recorded release verification. There were no open issues at inspection. The baseline passed 97 Node tests with one Windows-only skip on the development Mac, both Lua suites and the Electron desktop smoke. The existing compact planner expands one chosen subcraft tier, shares auction depth and reserves physical stock. It saves drafts in renderer storage. Its factory document schema 2 stores characters, exact warehouse lots, holds and observed cooldown expiry.

Alpha 1.4 adds a separate recursive chain calculation and a portable saved plan before Alpha 1.5 turns approved calculations into operations. The compact planner stays available. A release-train migration must bridge the existing semantically higher alpha versions and the already-published historical v1.0.0 tag to a future official 1.0.0.

### Alpha 1.4 delivery

`public/factory/manufacturing/` owns the recursive graph, cost calculation and chain controls. `desktop/factory/` owns durable saved plans and revision-checked reservations. The builder, catalog and factory tests cover verified sourcing. The updater, release workflow and [versioning procedure](RELEASE_TRAINS.md) bridge the alpha and official trains. The [acceptance checklist](OPERATIONS_ACCEPTANCE.md) covers the player workflow.

The 1.4 local gate passed 111 Node checks with one Windows-only skip, both Lua fixtures and the Electron UI smoke. The four-character integration fixture checked a synthetic 870 copper spend and 142,500 copper projected external proceeds for one Bramblewood Belt, alongside three transfers and one surplus Cured Rugged Hide.

### Alpha 1.5 delivery

`public/factory/operations/` owns scheduling, weekly windows, cooldown capacity, recommendation ranking and the linked operational views. `desktop/factory/order-*.mjs` owns atomic approvals, stock and money events, repricing and snapshot validation. The addon, observation importer and main-process bridge share timestamped information. The public download remains one app-and-addon bundle per platform. [Implementation report, limitations and Alpha 1.6 recommendations](OPERATIONS_REPORT.md)

The earlier roadmap proposed acquisition costs and break-even estimates for Alpha 1.6, personal transactions for 1.7, market intelligence for 1.8, farming economics for 1.9 and account-wide optimization for 2.0. Those proposals are deferred during the Alpha 1.5 feature freeze. The product owner sets scope for Beta 1. [Current maintenance handoff](../agents/developer/HANDOFF.md)

Alpha 1.5 shipped as `v1.3.0-alpha.4` after Windows native testing exposed a cross-process timestamp discrepancy in the initial candidate. The final build passed native installation and updater checks on Intel Mac, Apple silicon and Windows x64, followed by public archive verification and a disposable Alpha 1.3 upgrade. [Release verification](OPERATIONS_REPORT.md#published-release-verification)
