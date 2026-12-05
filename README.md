# Goblinworks

Goblinworks is a desktop crafting and auction planner for **WoW Forever**. Pick a market, compare recipes by the gold left after fees, then build a material shopping list. The app downloads public auction data directly and calculates prices on your computer. It works independently of the hosted website and requires no AI service, API key, or CSV upload.

[Download the latest release](https://github.com/cnkpro/goblinworks/releases/latest) · [First-run tutorial](docs/TUTORIAL.md) · [Data sources and credits](docs/THIRD_PARTY.md)

## Install

| Computer | Release asset | Open |
| --- | --- | --- |
| Mac with Apple silicon | `Goblinworks-1.0.0-macOS-arm64.zip` | Unzip, move **Goblinworks.app** to Applications, then open it. |
| Mac with an Intel processor | `Goblinworks-1.0.0-macOS-x64.zip` | Unzip, move **Goblinworks.app** to Applications, then open it. |
| Windows x64 | `Goblinworks-1.0.0-Windows-x64.zip` | Choose **Extract All**, move the whole Goblinworks folder to a permanent location, then open **Goblinworks.exe**. |

Release archives include their own runtime. macOS 13 or later is required. On a Mac, **Apple menu → About This Mac** identifies your chip. Choose a platform archive under **Assets**. The GitHub source archives are for developers.

This release uses ad-hoc signing on macOS and ships without Apple notarization or a Windows publisher signature. Your OS or organization may restrict first launch. Each release includes SHA-256 checksums. [Apple’s first-launch guidance](https://support.apple.com/en-us/102445) · [Microsoft’s app reputation guidance](https://support.microsoft.com/en-us/windows/security/windows-security/app-browser-control-in-the-windows-security-app)

## What you can do

- Compare **2,493 recipes in 12 professions** across 24 auction houses in EU and NA. Each region has PvP, PvE, RP, and RP-PvP markets, each with Alliance, Horde, and neutral Blackwater houses.
- Rank crafts by net profit, return on investment, gold per crafting hour, or estimated 24-hour sales volume. Inspect lot prices, crafting costs, sales assumptions, cast times, and cooldowns.
- Favorite a recipe once and compare it across markets. Combine recipes in a production plan, choose to buy or craft components, enter owned stock, and copy one shopping list.
- Browse saved market snapshots offline. A timestamp and a reason identify delayed or incomplete data. Favorites and plans are local to the desktop profile.

## Automatic price updates

At first launch Goblinworks downloads the current feeds. While it runs, it checks all houses hourly and retries pending houses about every five minutes. Each house updates independently when its price and sales timestamps match. Until then the app keeps its previous matched book. A house awaiting its first match can show a labeled preview with limited quantities.

Minimize the app to keep updating. For hands-off use, open the **Market** menu and select **Keep updating when window closes** and, optionally, **Open at login**. Fully quitting the app or turning the computer off pauses checks. On restart or wake, overdue checks resume. **Data updates → Refresh prices now** requests a scan at any time.

## Run from source

Use Node.js 24 and npm. From a terminal:

```sh
git clone https://github.com/cnkpro/goblinworks.git
cd goblinworks
npm ci
npm test
npm start
```

The desktop shell and updater are in `desktop/`. The recipe explorer and production calculations are in `public/`. The manufacturing catalog ships with each release. To rebuild that catalog from its public sources, run `python3 scripts/build-catalog.py`. Python is optional and is used only for catalog maintenance or the separate legacy cooking scanner.

## Build a release

On the target platform, use these commands with the matching platform and architecture. The macOS Apple silicon example is shown below.

```sh
npm run package -- darwin arm64
npm run smoke -- darwin arm64
```

Use `darwin x64` for Intel macOS and `win32 x64` for Windows. The GitHub release workflow builds and smoke-tests the desktop archives and attaches them with `SHA256SUMS.txt` to a matching version tag such as `v1.0.0`. To upgrade, quit Goblinworks and replace the old application with the new release. Your profile is stored separately from the executable.

Goblinworks is an independent fan project. World of Warcraft and its artwork belong to Blizzard Entertainment.
