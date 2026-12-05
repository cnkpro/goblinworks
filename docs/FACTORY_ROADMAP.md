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
