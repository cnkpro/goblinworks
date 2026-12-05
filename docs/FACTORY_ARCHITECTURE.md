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
