# Goblinworks

Goblinworks helps you find profitable WoW Forever crafts and plan what to buy or make. Use it in your browser, or install the desktop app and its included addon to see estimates in your profession window and recipe tooltips.

**[Open Goblinworks or download the desktop app + addon](https://cnkpro.github.io/goblinworks/)**

Choose **Open web app**, pick an auction house and profession, and select a recipe to see its ingredient costs and expected profit. Star a recipe to save it or choose **Add to production plan** for a shopping list. The web app opens without an account. Favorites, draft plans and manually entered factory records stay in your browser profile. Factory export and import let you move your factory records between devices. The desktop app connects to the game for automatic character imports and in-game prices. [Browser guide](https://cnkpro.github.io/goblinworks/app/guide.html)

The current alpha bundles the desktop app and WoW addon in one download. Install it once to receive future fixes from GitHub. If you already use version 1.0.0 or alpha.1–alpha.3, quit the old app and replace it once to enable automatic updates. [Latest release notes and checksums](https://github.com/cnkpro/goblinworks/releases/latest)

## Get your first in-game estimate

1. **Download and open the app.** Choose your computer on the download page. On macOS 13 or later, unzip the download, move **Goblinworks.app** to **Applications**, and open it. On Windows x64, choose **Extract All**, move the entire **Goblinworks** folder to a permanent location, and open **Goblinworks.exe**. If you’re unsure which Mac download to pick, **Apple menu → About This Mac** shows your chip or Intel processor.
2. **Connect your game.** In the desktop app, open **WoW addon** and choose your **Region**, **Auction house**, and **Sale estimate**. Click **Install and connect…** and select your game’s `_forever_` folder or its `Interface/AddOns` folder. Goblinworks installs the bundled addon and writes prices for that market.
3. **Open a recipe.** Restart WoW after the first installation. At character selection, enable **Goblinworks** in **AddOns**. Enter the world and select a recipe in the profession window to see **Goblinworks estimated profit per craft**. After later desktop price updates, type `/reload` in game to read the new figures.

The download includes the app, its runtime, and the addon for WoW Forever 1.60.1 (interface 16001). Prices come directly from public auction feeds. You can use the app without an AI account, API key, or CSV upload. [First-run tutorial](docs/TUTORIAL.md) · [Data sources and credits](docs/THIRD_PARTY.md)

The macOS build uses ad-hoc signing and lacks Apple notarization. The Windows build is unsigned. Your OS or organization may restrict first launch. Each release includes SHA-256 checksums. [Apple’s first-launch guidance](https://support.apple.com/en-us/102445) · [Microsoft’s app reputation guidance](https://support.microsoft.com/en-us/windows/security/windows-security/app-browser-control-in-the-windows-security-app)

## What you can do

- Compare **2,493 recipes in 12 professions** across 24 auction houses in EU and NA. Each region has PvP, PvE, RP, and RP-PvP markets, each with Alliance, Horde, and neutral Blackwater houses.
- Rank crafts by net profit, return on investment, gold per crafting hour, or estimated 24-hour sales volume. Inspect lot prices, crafting costs, sales assumptions, cast times, and cooldowns.
- Favorite a recipe once and compare it across markets. Combine recipes in a production plan, choose to buy or craft components, enter owned stock, and copy one shopping list.
- Price a batch across multiple auction lots. The planner automatically checks deeper commodity listings and shows which quantities have confirmed prices when a quote is incomplete.
- Browse saved market snapshots offline. A timestamp and a reason identify delayed or incomplete data. Favorites and plans are local to the desktop profile.

For multi-step work, open **Production plan → Manufacturing chain**. Choose a finished quantity and producers, compare buying and making intermediate goods, then save the chain or reserve its physical ingredients. [Manufacturing tutorial](docs/TUTORIAL.md) · [Acceptance checklist](docs/OPERATIONS_ACCEPTANCE.md)

**My Factory → Operations** turns a saved chain into a production order. Choose your play windows, inspect cooldowns, review recommendations, and follow the character checklist. Confirm the purchases, transfers, crafting and listings you performed. A later price snapshot can update the forecast alongside the original. For a linked game character, type `/goblinworks tasks` after reloading the addon. [Operations tutorial](docs/TUTORIAL.md) · [Implementation and test report](docs/OPERATIONS_REPORT.md)

## Factory development

The foundation audit covers purchasing depth, internally consumed outputs, and the difference between inferred sales and a confirmed ingredient quote. The catalog records requirement evidence from the client build and leaves unresolved fields unknown. [Factory roadmap](docs/FACTORY_ROADMAP.md) · [Architecture and decisions](docs/FACTORY_ARCHITECTURE.md) · [Acceptance checks](docs/FACTORY_ACCEPTANCE.md) · [Changelog](CHANGELOG.md)

## Your in-game market

A tooltip quotes one craft, including its whole output and the extra crafting cost you entered for that recipe. It displays the selected market, price basis, and snapshot time. Type `/goblinworks` in chat to see which snapshot the game loaded.

You can browse other houses in the desktop explorer while your addon keeps its own market. To change it, open **WoW addon**, change the selection, click **Save market**, and type `/reload` in WoW. The [tutorial](docs/TUTORIAL.md) also covers manual installation from the bundled files.

## Automatic price updates

For the public web app, GitHub Actions checks every house hourly and schedules retries for delayed houses at five-minute intervals. This runs even when everyone’s browser is closed. An open dashboard picks up each published snapshot automatically. Use the displayed timestamps to check freshness. GitHub may delay scheduled jobs and disables schedules in public repositories after 60 days without repository activity. Maintainers can run or re-enable the publisher from the Actions tab. [Market publisher](https://github.com/cnkpro/goblinworks/actions/workflows/download-page.yml) · [GitHub schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

At first launch Goblinworks downloads the current feeds. While it runs, it checks all houses hourly and retries pending houses about every five minutes. Each house updates independently when its price and sales timestamps match. Until then the app keeps its previous matched book. A house awaiting its first match can show a labeled preview with limited quantities.

Minimize the app to keep updating. For hands-off use, open the **Market** menu and select **Keep updating when window closes** and, optionally, **Open at login**. Fully quitting the app or turning the computer off pauses checks. On restart or wake, overdue checks resume. **Data updates → Refresh prices now** requests a scan at any time.

## Automatic app and addon updates

Starting with **1.1.0-alpha.4**, the installed app checks GitHub at startup and hourly while running. It downloads the correct package for your computer and verifies its SHA-256 checksum. A ready update installs on your next full quit, or you can select **Restart and update**. When the updated app opens, it updates the addon in your connected WoW Forever folder. If WoW is already open, type `/reload` in game. Favorites, plans, and the selected addon market live in your profile.

If you have alpha.3 or earlier, quit Goblinworks and replace it once with the current download. On Windows, keep the full extracted folder together. Choose a location you can write to on either platform. **Help → Software updates…** shows the installed version, checks for a fix on demand, and reports download or installation problems. Alpha users receive newer prereleases and stable releases. Stable versions receive stable releases.

## My Factory

Open **My Factory → Characters** to add a character and its professions. Record the recipes you know under **Known recipes**, then use the character filters in Market Explorer or assign a craft in Production plan. Characters with the same name can belong to different realms or accounts. The default unassigned plan still works without a roster.

The desktop app stores your factory profile locally. Use My Factory to export or restore the JSON document. Back up the entire desktop profile to include market settings, favorites and the current planning draft as well. See the [factory acceptance guide](docs/FACTORY_ACCEPTANCE.md) for a walkthrough.

### Warehouse and character sync

In **My Factory → Warehouse**, select an owned material such as Rugged Leather to see which recipes consume it, what each craft still needs and how its result compares with selling the leather. Assign a crafter to apply compatible stock to a production plan. Name the plan to reserve stock across drafts.

After connecting the addon, open a profession and your character bank in WoW. Type `/reload` or log out to save observations. Open the synchronization panel in My Factory and choose the ruleset for each new character. Goblinworks checks for subsequent saved observations once a minute while it runs. You can also enter characters, bags, bank, mail, auctions and warehouse items manually. [Tutorial](docs/TUTORIAL.md) · [Factory release report](docs/FACTORY_REPORT.md) · [Verified game interfaces](docs/FACTORY_ADDON_API.md)

## Maintaining Goblinworks

Alpha 1.5 is feature-frozen as the project prepares for Beta 1. The repository agreement assigns work to Development, QA and Game Data. The engineering handoff records the shipped baselines and open readiness checks. [Repository agreement](AGENTS.md) · [Engineering handoff](agents/developer/HANDOFF.md)

## Run from source

Use Node.js 24 and npm. From a terminal:

```sh
git clone https://github.com/cnkpro/goblinworks.git
cd goblinworks
npm ci
npm test
npm start
```

The desktop shell and updater are in `desktop/`. The recipe explorer and production calculations are in `public/`. The manufacturing catalog ships with each release. To rebuild that catalog from its public sources, run `python3 scripts/build-catalog.py`. Run `python3 scripts/build-recipe-items.py` after rebuilding the catalog to refresh the mapping from recipe scrolls to crafting spells. The installed app includes both files.

## Build a release

On the target platform, use these commands with the matching platform and architecture. The macOS Apple silicon example is shown below.

```sh
npm run package -- darwin arm64
npm run smoke -- darwin arm64
```

Use `darwin x64` for Intel macOS and `win32 x64` for Windows. The GitHub release workflow builds each platform bundle, tests installation into a disposable copy, and publishes the three ZIPs and `SHA256SUMS.txt` on a matching version tag such as `v1.1.0-alpha.4`. The app updater reads these assets directly from the public GitHub release.

## License

The Goblinworks desktop code, addon code, and original documentation use the [MIT License](LICENSE). Third-party fonts, game artwork, data, and runtime components retain their respective terms. [Third-party notices](docs/THIRD_PARTY.md)

Goblinworks is an independent fan project. World of Warcraft and its artwork belong to Blizzard Entertainment.
