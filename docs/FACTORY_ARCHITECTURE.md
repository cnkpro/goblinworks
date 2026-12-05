# Factory architecture

Goblinworks runs a sandboxed renderer at its private app origin. Electron's main process owns filesystem access. The renderer gets quotes from the existing market service, which keeps per-house snapshots and verifies deeper commodity lots before extending a quote. The Python builder supplies the master recipe catalog. The desktop bridge exports one selected market to the Lua addon. Existing favorites, market preferences and the one-tier plan use the renderer's local storage.

Factory changes extend these boundaries. Market data stays separate from personal records. Character recipe references use catalog IDs. Copper and quantities are whole numbers. An absent observation remains unknown, and price-based proceeds are estimates. Stock belonging to different markets cannot be pooled. The game writes player observations separately from the desktop's generated price snapshot.

## Decision log

| Milestone | Decision | Rationale |
| --- | --- | --- |
| 1.1 | Preserve the Electron protocol, vanilla renderer, existing quote engine, and profile keys. | Installed alpha users can update without re-entering their market, favorites, or plans. |
| 1.1 | Count only output available for external sale. | An intermediate consumed within the plan cannot also earn sale revenue. |
| 1.2 design | Use a validated, versioned JSON document with serialized writes, revisions and atomic replacement. | A personal roster is small, and a single main-process writer can enforce stock conservation without a native SQLite dependency on three builds. Reconsider SQLite for large transaction histories. |
| 1.3 design | Read bounded SavedVariables as data and merge observations by source, scope and timestamp. | A character may open only one profession or storage location before logging out. Missing observations must survive partial scans. |

## Data ownership and integration points

| Data | Authority | Interface |
| --- | --- | --- |
| Public recipes and items | Build-pinned client catalog | Packaged JSON, indexed by recipe ID, spell ID and item ID |
| Public prices and inferred sales | Desktop market service | Read-only house/status/depth routes; one market and timestamp per quote |
| Character, ownership and inventory | Local factory document | Renderer sends bounded commands to the main process. Backups and imports pass through the same validation. |
| Current personal plan | Existing renderer profile | Optional character assignments extend the saved plan. A generic plan needs no roster. |
| Addon market prices | Desktop | Snapshot.lua in the connected addon directory |
| In-game observations | WoW client | SavedVariables snapshots persisted by the game on UI reload or logout |

The warehouse must keep account/realm, region, ruleset and faction identity alongside a character's inventory. Houses are price sources; sharing a regional price source alone does not establish that physical goods can be transferred.

## Planned character contract

A profile has a stable internal `id`, a local `account` label, `name`, `region`, `realm`, `ruleset` and `faction`. Other fields include `race`, `className`, `level`, `roles`, `goldCopper`, `reputations`, `perks`, `tools`, `stations`, `cooldowns`, `lastSync` and `archived`. Profession records contain `name`, `kind`, `skill`, `maxSkill` and `specialization`. A `recipes` map tracks explicit learned and not-learned states by catalog ID. Missing keys mean unknown. User-edited fields take precedence over later game observations. UTC timestamps describe observations and cooldown expiry.

## Character milestone

The local factory API uses three explicit commands for edits, document import and restoring the previous save. Changes include the last revision observed in the renderer. The main process validates and serializes each write. On a conflict, the renderer reloads the winning state and presents the conflict before a user retries. The protocol reads JSON through a bounded stream and rejects cross-site requests to personal data. Each page uses the same factory client. The draft production plan continues to live beside favorites in the existing browser profile.

Eligibility has separate ownership, unlock and temporary constraint results. A positive result describes the requirements the catalog and character can substantiate. Absent client metadata lowers confidence and an explicit unmet condition can block a known recipe. Imported recipe IDs can outlive a catalog version.

### Saved profiles and recovery

The desktop writes `factory/profile.json` in the application's user-data folder. Successful edits keep the previous validated revision in `factory/previous.json`. Both files use same-directory temporary files and atomic replacement. Restoring an export or the previous revision is itself a reversible edit. The restore action does not change favorites, market selections or draft plans.

After a restart, a missing or damaged profile can recover automatically from a valid previous revision. Goblinworks preserves the exact damaged bytes under `factory/profile-damaged-<id>.json` before replacing the live file. If both copies are damaged, or a newer app created the profile, Goblinworks reports a read error and leaves the files intact. Version 1 is the first roster document schema.

If the primary profile is malformed and the previous save validates, the store keeps a byte-for-byte copy of the damaged document before restoring the previous save. A newer unsupported schema, an oversized file or a filesystem permission error requires attention and leaves the existing document in place.

## Warehouse and synchronization

| Decision | Consequence |
| --- | --- |
| Keep reservations and their stock lots in the same versioned document. | A single revision-checked commit checks quantities, strategic reserves, recipient identity, market and transferability. Releasing a plan makes its units available again. |
| Separate physical markets from auction pricing scope. | Sharing a house book permits price comparison. Transfers also need matching region, realm, ruleset, faction and compatible binding. |
| Index master recipes by their ingredient and output item IDs. | A material opens its actual direct consumers. Each selected character is evaluated using the existing ownership and eligibility engine. |
| Preserve confirmed stock when only part of a location is visible. | A complete location may become empty. A partial read records coverage and keeps previous balances. A stock count below an existing hold prompts review before the import can replace that location. |
| Map the game character explicitly on its first import. | A player chooses the realm ruleset and can link a manually named local account. The selected quote market for in-game tooltips does not assign a physical realm to imported goods. |

The desktop discovers the exact filename under account and realm/character SavedVariables directories in the linked installation. A literal-only reader accepts one `GoblinworksAccountData` assignment with strings, whole numbers, booleans and tables. It caps file size at 8 MiB, nesting at 32 and parsed values at 500,000, and rejects linked paths. Records are keyed by game account, region and character GUID. Prices never pass through this import path.

Each character, profession and inventory location has its own observation clock. Newer character facts may fill fields that have no manual override. A profession window supplies positive learned recipe IDs. A manual ownership choice pins that recipe until set back to unknown. A manual stock entry takes precedence over that character's same item and location, including different binding buckets. Historical unit cost is entered by the player. When ownership, price depth, account binding or inventory coverage is unknown, the UI keeps that uncertainty visible.

The renderer's factory document and the existing plan draft have different lifetimes. JSON export includes local character records, warehouse balances, observations and stock reservations. A full desktop profile backup also includes draft recipes, assignment settings, favorites and the market cache.

If a complete game observation falls below active holds or a strategic reserve, Goblinworks quarantines the affected synchronized location. Existing holds are preserved for review, and that location supplies no new units to other plans. Releasing or adjusting the conflicting hold lets the same saved observation reconcile on the next import.

## Alpha 1.4 decisions

Index recipes and verified device actions by output item. Each chain records its own strategy, producers, minimum output and external sale intentions. The resolver consumes physical stock once, passes guaranteed surplus forward and quotes consolidated external purchases. The operation dependency list links purchases, crafts and transfers. Releasing a plan releases its stock holds. An incomplete price or missing dependency remains visible in the calculation. The make-or-buy choice is a local heuristic and planning accuracy depends on the selected character data and snapshot.

Keep verified single-unit vendor offers in a separate catalog table. A client item buy price alone cannot establish that the material is sold by a vendor. For the curated profession feed, 23 entries agree with the client price and a vendor stack size of one. Eight bundled offers require separate whole-bundle cost and surplus handling. The planner leaves these out of its vendor choices. The catalog does not identify a vendor location or a player's discount.

Keep reusable device use separate from learned profession spells. In build 1.60.1.71309 item 15846 uses spell 19566, consumes one Deeprock Salt and produces one Refined Deeprock Salt. The tool requires Leatherworking 250. Its 25-second cast and 255,600-second category recovery come from the client tables. The engineering recipe for making the device remains separately identifiable. The builder checks the trigger, reagent, item creation effect and category linkage. [Forever client ItemEffect](https://wago.tools/db2/ItemEffect?build=1.60.1.71309) · [Profession vendor feed](https://auctionhouse.tk.gg/api/recipes)

Keep the public release history immutable. The bridge to the official 1.0 launch uses the existing updater and an explicit official release namespace. See [release versions](RELEASE_TRAINS.md).

## Alpha 1.5 decisions

Schema 4 extends previous factory documents with approved orders, capital commitments, gameplay settings, actual completion records and dated cooldown evidence. Migration retains the previous schema file. The same serialized main-process writer validates the whole revision before replacing it. The renderer requests an action with an expected revision. The desktop recomputes the original chain and verifies held units, payer balances, priority and resource availability at the point of commitment.

An order has a persistent approval, pause, cancellation or completion status. Its individual operations derive readiness, upcoming work and blockers from recorded events and the current schedule. A purchase, transfer or craft can create new physically owned stock only after explicit confirmation. An order holds the confirmed units required downstream. A later complete game observation can reconcile a confirmed quantity, while an older scan cannot reintroduce consumed materials. Each actor funds their own approved purchases or overhead.

The scheduler maps local gameplay windows onto UTC, accounting for overnight play, missing local times and repeated hours. Priority and target dates affect proposed timing. A cooldown reservation protects one character's resource, identified by a verified game category or independent action ID. Missing observations or transport durations restrict the precision of the schedule. Repricing keeps original allocations, production methods and financial assumptions intact.

The desktop owns all authorization to write the local profile and the connected addon. The addon reads an exported ready list and saves observations on the normal game boundary. It has no production execution commands. [Implementation report](OPERATIONS_REPORT.md) · [Verified addon APIs](FACTORY_ADDON_API.md)
