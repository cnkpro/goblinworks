# Goblinworks manufacturing and operations report

## Starting point and release identity

The baseline was public Alpha 1.3, tag `v1.3.0-alpha.1`. Its later documentation commit `a3b5079` had the same application code. The baseline supported a compact planner, character profiles, learned recipe IDs, market-scoped warehouse lots and physical stock holds. It passed 97 Node tests with one platform skip on an Apple silicon Mac, two Lua suites and the Electron application smoke.

Internal Alpha 1.4 is packaged as `1.3.0-alpha.2`, and internal Alpha 1.5 as `1.3.0-alpha.4`. Both packages contain the standalone desktop app and WoW addon. The version bridge preserves previously published tags and enables the later official 1.0 launch. [Release procedure](RELEASE_TRAINS.md)

## Alpha 1.4 manufacturing

The separate manufacturing-chain view takes a desired count of finished units. It expands the verified catalog, distinguishes learned recipes from device use, applies eligible physical lots, and rounds each internal craft up using its guaranteed yield. Surplus can supply another branch. Assignments, transfers, purchases and sale intentions are explicit. Both the renderer and the desktop storage layer use the same calculation. The desktop recomputes proposed reservations against its current stock and compatible price book.

A single set of external purchases drives additional cash. Owned inputs carry separate historical, replacement and opportunity values. Only externally designated outputs receive projected sale proceeds. The original source and quote timestamp travel with the saved plan. A missing lot price can leave a total unknown. The comparison is heuristic. Very large or cyclic chains require an explicit sourcing decision.

The 1.4 local gate passed 111 Node checks with one Windows-only skip, the Lua fixtures and an Electron UI scenario. GitHub subsequently built the three native bundles, launched the packaged apps and installed an update into a disposable copy on each platform. [Alpha 1.4 native checks](https://github.com/cnkpro/goblinworks/actions/runs/47535584020)

## Alpha 1.5 operations

An approved order freezes the original bill, market snapshot, route, price basis and estimated costs. Physically held lots, remaining purchase capital and character-specific cooldown capacity constrain further commitments. Each confirmed action has its own timestamp and quantity. Listing completes the distribution workflow. Proceeds stay projected until a future sales ledger can verify a transaction.

The local scheduler orders dependencies, uses the selected time zone and gameplay windows, and accounts for known durations, transfer delay, availability and shared recovery. A calendar estimate can move as higher-priority orders or new readings arrive. A task awaiting an unconfirmed prerequisite cannot acquire an actual completion record merely through elapsed time. The desktop and addon checklist use the same schedule. Repricing keeps the approved route and comparisons separate from the original quote.

The recommendation engine bounds candidate and batch searches. Its objectives cover estimated profit, spending, stock consumption, available cooldowns and profit per active hour. The calculation considers demand coverage, current listings, recorded personal exposure, protected cash and other commitments. The opportunity and cooldown pages expose the evidence a player can inspect before approval. Inferred market activity is an input to a conservative batch limit.

## Verified Forever mechanics

- Catalog build `1.60.1.71309` contains 2,493 profession recipes, 2,704 referenced items and one explicitly verified reusable device action. Twenty-three vendor offers meet the single-unit verification rule. Vendor stock, travel time, discounts, eight multi-unit bundle offers and exact vendor locations remain unresolved.
- Twelve Alchemy recipes in this build have category 310 recovery. Depending on the action, the recovery is 600, 7,200, 82,800 or 169,200 seconds. The client also records one-hour timers on Iron to Gold and Mithril to Truesilver without verified shared-category recovery. Rule identity is tied to the client build and revision. [Spell cooldowns](https://wago.tools/db2/SpellCooldowns?build=1.60.1.71309) · [Spell categories](https://wago.tools/db2/SpellCategories?build=1.60.1.71309)
- Salt Shaker use has a 71-hour category 791 cooldown. Its spell is distinct from the engineering recipe that creates the shaker. The addon reads an enabled item cooldown only after observing the carried device. Individual profession reads, item reads and manual confirmations retain their verification times. [Device data](https://wago.tools/db2/ItemEffect?build=1.60.1.71309) · [Addon API evidence](FACTORY_ADDON_API.md)
- The catalog confirms one Rugged Hide and one Refined Deeprock Salt produce two Cured Rugged Hides. The fixture's original Bramblewood Belt recipe, spell 28474, consumes four Enchanted Leather, two Living Essence and one Cured Rugged Hide. Both the display name and output can occur in more than one recipe. Saved plans retain the exact ID.

## Reproducing the scenario

The four-character integration fixture creates an EU PvP Horde hunter with Herbalism and Skinning 300, an Alchemy 275 and Leatherworking 250 alt, a tailor/enchanter and a banker on the same fictional realm. Its prices, holdings, learned recipes and timestamps are synthetic. Recipe identities, materials, tools, cast times and yields are the packaged Forever records.

One belt uses four units of hunter-owned Rugged Leather, four bought Lesser Eternal Essence, two Living Essence, one Rugged Hide and one Deeprock Salt. The enchanter needs a Runed Truesilver Rod, the leatherworker needs access to a Tanning Rack and Salt Shaker. The plan retains one extra cured hide. The fixture expects three transfers, 870 copper in purchases and 142,500 copper in projected net sales. Buying the salt bypasses a two-hour remaining cooldown at the fixture's higher price. A second native UI scenario exercises a Ghostweave Vest plan and cross-character stock.

With the fixture's synthetic market, the two strategies produce these estimates for one belt. The selected Horde house charges a 5% sale fee.

| Strategy | Additional cash | Owned leather opportunity cost | Net external proceeds | Estimated economic profit | Active craft time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Make the salt after its cooldown | 870c | 342c | 142,500c | 141,288c | 147.5 s |
| Buy the salt now | 5,770c | 342c | 142,500c | 136,388c | 122.5 s |

Buying saves 25 seconds of active crafting and bypasses two hours of remaining cooldown at an additional 4,900 copper. Both paths still require the other purchases and transfers. The historical cost of the owned leather remains unknown.

Run `npm test` from the repository. Run both files in `tests/addon/` with Lua 5.1 or LuaJIT. Launch `npm start -- --smoke-test` to exercise the sandboxed renderer, local API and persistence in a disposable profile. For a platform bundle run `npm run package -- darwin arm64` followed by `npm run smoke -- darwin arm64`, substituting the supported platform and architecture. [Manual acceptance checklist](OPERATIONS_ACCEPTANCE.md)

## Changed files and boundaries

| Area | Implementation |
| --- | --- |
| Manufacturing and planning | `public/factory/manufacturing/`, `public/plan.js` and the plan styles |
| Operations and factory views | `public/factory/operations/` and the existing My Factory screen |
| Persistence | `desktop/factory/` handles migration, chain projections, order confirmation, gold, inventory and observations |
| Catalog and addon | `scripts/build-catalog.py`, `public/assets/catalog.json`, `addon/Goblinworks/` and `desktop/addon-bridge.mjs` |
| Verification and shipping | `tests/`, Electron smoke scenarios, workflows, updater discovery, download page and user guides |

The desktop cannot determine every character's unlock, specialization, station access or bank contents from a partial client view. The catalog has no verified yield probability distribution for its variable recipes. Depth can be insufficient and asking prices do not establish realized proceeds. The public feeds cover regional auction houses while transfer eligibility requires a compatible physical realm and binding. Game time, manual estimates, client observations and planned timestamps have different evidentiary value. Live-game verification needs a player logged in on an appropriate character.

## Alpha 1.6 recommendations

These historical proposals are deferred during Beta 1 stabilization. The current scope and outstanding checks are recorded in the [developer handoff](../agents/developer/HANDOFF.md).

1. Index acquisition sources by immutable spell and teaching item. Record a source, build, currency and availability before displaying a training or recipe purchase cost.
2. Start with two alternatives for one character and profession. Compare prerequisite investment, acquisition price, conservative demand and incremental earnings against already-known recipes. Carry unknown costs and confidence into break-even estimates.
3. Add a read-only investment preview with explicit assumptions, then link it to the existing chain planner. Test duplicate recipe names, retired sources, already learned recipes, mutually exclusive specializations and constrained auction depth.
4. Keep auction sales reconciliation for Alpha 1.7. Measuring investment return against confirmed personal proceeds needs that future ledger.

## Operational limits

A recommendation pass examines up to 120 eligible character/recipe candidates in detail and tries up to three batch sizes per candidate. Each candidate is evaluated independently. Approving one changes the stock and capital available to the next. The scheduler bounds one operation to 4,000 scheduled casts. The weekly cooldown capacity is a mechanical upper bound before gameplay windows and supply restrictions. Unknown transfer or purchase durations leave downstream finish times open.

A complete game inventory count newer than a proposed manual stock movement takes precedence. If the count already includes a movement, review the order against that inventory before proceeding. A player-entered inventory override retains precedence over a later game count for the same item and location. Manual actual-time entry requires an unambiguous local minute at a daylight-saving transition. UTC values remain in the stored order.

The public profession provider returned 2,494 source rows at the final source check. Their recipe records and vendor list matched the builder input. The public HQ cooking feed returned 128 recipes, matching its pinned cooking input. Catalog generation retains 2,493 unique profession/spell identities after consolidating aliases. [Profession source](https://auctionhouse.tk.gg/api/recipes) · [HQ cooking source](https://wowforeverhq.com/professions/cooking/recipes.json)

## Alpha 1.5 test results

The final local gate passed 133 Node checks with one Windows-only skip, both Lua suites and the desktop Electron smoke. A separate Apple silicon packaged smoke and disposable native archive replacement both succeeded. The native UI exercised a saved proposal, explicit approval, cooldown observation, session checklist, repricing, manufacture, listing and deep-linked reopening. The order journey verified stock and case-specific cooldown reconciliation after actual completions and application restart. The Operations views also received a 375-pixel viewport check. These tests used disposable profiles and synthetic prices. [Native release workflow](https://github.com/cnkpro/goblinworks/actions/workflows/release.yml)

The first 1.5 candidate exposed a Windows clock discrepancy during native testing. The released build stamps a blank confirmation time inside the desktop transaction. An explicit historical time still uses the selected time zone and must pass chronological checks. The rejected candidate tag remains in history. GitHub did not publish its bundles.

## Published release verification

All three native release jobs passed on 5 December 2026. Each built the bundle, launched the packaged desktop app and exercised the platform updater on a disposable installation. The public asset verifier downloaded each ZIP, matched its SHA-256 against both the manifest and GitHub release metadata, and inspected the executable, addon version, checklist command, tutorial and report. The live download page points to exactly these three archives. [Native build and install checks](https://github.com/cnkpro/goblinworks/actions/runs/47537133203) · [Published release](https://github.com/cnkpro/goblinworks/releases/tag/v1.3.0-alpha.4) · [Download page](https://cnkpro.github.io/goblinworks/)

A separate Apple silicon test launched the previously released Alpha 1.3 app in a disposable profile and used its updater to install the public Alpha 1.5 archive on quit. The new app reopened the same character ID, learned recipe, favorite and gold balance. It migrated the profile from schema 2 to schema 4, refreshed the connected addon and retained the selected NA Blackwater market. This test machine had exhausted GitHub’s anonymous API quota. Its test harness used the signed-in GitHub CLI solely to retrieve public release metadata. Archive downloading, checksum verification and the native app/addon installation used the shipped update paths. Normal installations use anonymous GitHub access and retry an unavailable check later.
