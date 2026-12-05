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
