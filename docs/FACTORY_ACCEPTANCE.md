# Factory acceptance checks

Use a disposable desktop profile and a mock game folder for destructive tests, backup restores or synthetic imports. Preserve the player's existing installation.

## 1.1 audit

| Area | How to check |
| --- | --- |
| Explorer and favorites | Choose one region, ruleset and house. Star a recipe, open Favorites, change houses, reload the app and confirm the same recipe stays starred. |
| Recipe details | Compare one craft and a batch. Read the selected sale basis, inferred demand, snapshot time, ingredient fills, fees and overhead. Distinguish an unavailable quote from zero copper. |
| Planner | Add two crafts with a shared reagent. Increase the quantity past the first five lots. Enter owned stock, switch a component from Buy to Make, and compare the shopping list, after-fee proceeds and surplus. |
| Internal use | Plan a component alongside a recipe that uses it. Check the external sale quantity, material purchases and proceeds. Review any reported ambiguous dependency. |
| Cache and refresh | Reopen with the network disconnected. Check the retained snapshot; reconnect and refresh. Check unavailable or pending houses independently. |
| Addon | In the disposable game folder install the addon, change the linked house and check the exported snapshot. In a logged-in client open a profession, hover a recipe and reload. |
| Installation and updates | Extract the native package. Use Help → Software updates. Use the native release smoke on each runner to test replacing a disposable installation and preserving its user files. |

Automated evidence lives in tests/ and the native release workflow. An offline Lua harness can check exported text and event behavior. It cannot observe an actual logged-in WoW session.

The 1.1 browser regression also exercised legacy Favorites migration, profession/material search, batch size, cast time and overhead edits, desktop and 375-pixel layouts, CSV export/import and restoring the market scope. These checks used synthetic prices and a disposable browser profile.

On the development Mac, 57 Node tests passed with one Windows-only skip. The Lua harness, desktop and narrow-window Chromium checks, packaged macOS arm64 launch and staged native self-update passed. GitHub Actions performs the other native archive checks for each release tag.

## 1.2 character ownership

1. Open My Factory. On EU PvP Horde, create a Hunter (Herbalism 300, Skinning 300), an Alchemy/Leatherworking manufacturer, and a Tailoring/Enchanting character. Give the profiles different skills and record a tool or station for a selected recipe. Add a same-name profile on another realm or market.
2. Within each profile, find a recipe by name or profession. Record learned and not-learned states and return one recipe to unknown. Check the known counts, progression and opportunity lists. An empty market snapshot should leave financial results unpriced.
3. In Market Explorer compare the personal filters with All recipes. Inspect a detail panel, assign an eligible crafter and reopen the saved plan. Switch market and check the available characters. An unassigned recipe should still be plannable.
4. Export the document, change a character, and restore the export. Try a malformed document and confirm existing profiles survive. Restart the app. Archive a character and verify it drops from assignment choices, then unarchive or delete the test profile.

The milestone touches the desktop factory store, request handler and startup, the My Factory page and modules, Explorer and planner controls, package metadata, tests and user documentation. No verified trainer list is available for this build. Ownership can be set explicitly in bulk.

The tagged 1.1 release workflow passed on Apple silicon, Intel macOS and Windows x64, including a packaged launch and installed update on all three.

The 1.2 suite passed 72 Node tests on Apple silicon with one Windows-only skip. The Lua suite and desktop smoke passed. The smoke created a fictional Hunter through the UI, restored their recipes and exercised a character-specific plan. A packaged native self-update preserved the factory document and reopened the replacement app.

## 1.3 warehouse, production and saved observations

1. Use the fictional EU PvP Horde profiles above. Give the banker and manufacturer different amounts of Rugged Leather, including an unbound lot and an owner-bound lot. Record an acquisition cost on one lot and leave the other unknown. Add a strategic reserve. Repeat with a same-name character on another market.
2. Open Warehouse. Filter by character, profession and location. Select Rugged Leather, compare its raw sale with a Rugged Armor Kit and Enchanted Leather, and inspect required quantities, other inputs, cash, ownership, demand and eligibility. Use a matched auction book to exercise priced figures. Missing observations or auction volume should produce an explanation or incomplete result.
3. Assign an eligible crafter and add a recipe to Production plan. Compare the buy quantities and donor instructions against the reusable stock. Supply a manual quantity override, switch back to warehouse stock, and copy the shopping list.
4. Name and reserve the planned stock. Save the approved plan, start a second draft, and check its available units. Release the first plan to free the units. Repeat with bound stock and a donor on another realm. Restart the app before releasing and check the same holds remain.
5. Connect a test WoW Forever installation through **WoW addon**. With the new addon enabled, open your own profession and character bank, then type `/reload` or log out. Open My Factory's synchronization panel. Choose the newly discovered character's ruleset and compare imported totals against the game. Repeat with the bank closed or a profession filter active. Previously unseen records and manual edits should survive. [In-game acceptance steps and API evidence](FACTORY_ADDON_API.md)
6. Export a JSON backup, restore it on a disposable profile, and check that stock, owners, observations and reservations appear. Restore a 1.2 roster to verify migration. Use the full desktop profile backup when moving saved production drafts as well.

Known limits include direct material search, one optional subcraft tier, manual mail and auction inventory, and estimates of auction sales. Named reservations represent holds on stock. Finishing a craft or posting an auction in the game still requires a subsequent inventory observation or a manual adjustment.

Both 1.2 native Mac builds and the Windows x64 build passed their GitHub archive-launch and installed-update tests. A synthetic 1.3 Lua client observation was serialized and read back by the actual desktop importer, including repeated import, EU/NA isolation, a partial location, recipe ownership, gold and cooldowns.

1.3 local verification passed 97 Node tests with one Windows-only skip, both Lua suites, and isolated desktop and 375-pixel browser flows. A stock discrepancy quarantines that location until resolved, preventing another plan from reserving stale units. The last confirmed count remains visible. Repeated and delayed observations have separate tests.

The published 1.3 release passed native launch and installed-update tests on Apple silicon, Intel macOS and Windows x64. Windows passed all 98 Node tests. A disposable 1.2 Mac app then downloaded the actual public 1.3 release. Its saved roster, learned recipe, gold, favorites and NA addon market survived the upgrade, and the linked addon acquired its new character exporter. [GitHub Actions results](https://github.com/cnkpro/goblinworks/actions/runs/47533404272)
