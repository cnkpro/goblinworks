# Manufacturing catalog

Catalog schema 2 adds recipe requirements and item classifications. The catalog contains 2,499 unique recipes and 2,716 items. Its client-table baseline is Forever build 1.60.1.71309, with recipe updates recorded separately in `sources.recipe_updates`. A recipe retains its existing `Profession:spellID` identity. Factory profiles store that identity so a catalog update can mark an entry retired while preserving ownership history.

## December 2026 recipe update

The December 13 catalog update corrects the materials for 221 existing recipes. The Auction House profession feed, retrieved December 13, agrees with 195 of those corrections. For the other 26, the feed still has the older Alchemy ingredients. The catalog uses Blizzard's December 11 hotfix values, cross-checked against thott.bot's build 1.60.1.71346 game-file evidence through December 13 at 03:41 UTC. The December 8 entry in Blizzard's notes also records the reputation recipe cost reductions. [Blizzard's December 8–11 hotfix notes](https://worldofwarcraft.blizzard.com/en-us/news/24315281/wow-forever-hotfixes-december-11-2026) · [thott.bot](https://thott.bot/) · [Auction House recipe feed](https://auctionhouse.tk.gg/api/recipes)

| Recipe spell | Verified ingredient change |
| --- | --- |
| Flask of the Titans (`17635`) | Gromsblood 30 → 20 and Stonescale Oil 10 → 6. |
| Elixir of Sages (`1250787`) | Dreamfoil 4 → 3 and Crystal Vial (`8925`) replaces Imbued Vial (`18256`). |
| Enriched Thorium Breastplate (`1252344`) | Heavy Thorium Bar 24 → 16. |
| Black Cord (`1257447`) | Bolt of Mageweave 28 → 8, Magenta Dye 6 → 3, Cerulean Dye 4 → 2, and Black Pearl 12 → 6. |
| Runecloth Bag (`18405`) | Magenta Dye and Cerulean Dye removed. |
| Pincer Bites (`1270635`) | Mild Spices (`2678`) replaces Simple Flour (`10284`). |
| SAF-T Tabs (`1266893`) | Linen Cloth (`2589`) replaces Linen Cloak (`2570`). |

The same game-file snapshot provides the reagents, outputs, skill requirements and teaching relationships for six new ritual recipes, spells `1277779`–`1277784` and teaching items `266132`–`266137` in the same order. Their in-game acquisition, cast times and cooldowns are unverified. The catalog records the three confirmed stations and the six bind-on-pickup reagents. [thott.bot](https://thott.bot/)

Direct Wago CSV access for 1.60.1.71346 returned HTTP 403. The client-table build and cooldown version continue to describe the 1.60.1.71309 baseline. Preserve these recipe corrections when regenerating from the profession feed until its values and teaching items match the newer evidence. Use the guaranteed minimum for variable Engineering yields. For example, Big Bronze Bomb still makes two to four, while the feed gives three. [Build-pinned SpellReagents export](https://wago.tools/db2/SpellReagents/csv?build=1.60.1.71346) · [thott.bot](https://thott.bot/)

## Evidence and unknowns

| Field | Meaning and evidence |
| --- | --- |
| `requirements.profession_id`, `min_skill` | Numeric skill line and minimum rank from the recipe's matching SkillLineAbility row. 2,477 recipes declare rank 1. The minimum does not establish how to learn the recipe. |
| `tools` | Required tool categories or individual tools from SpellTotems. Names come from TotemCategory and ItemSparse. A character can record satisfying the named tool category. The catalog does not enumerate every interchangeable item. |
| `stations` | Required spell focuses from SpellCastingRequirements joined to SpellFocusObject. A recorded station indicates access declared by the player. The desktop cannot observe their proximity in the game. |
| `cooldown_group` | Numeric category when SpellCooldowns declares positive category recovery and SpellCategories identifies the group. Twelve records share group 310. The existing per-recipe `cooldown_seconds` is a duration. Character-specific observations determine remaining time. |
| `min_level`, `specialization`, `reputation` | Reserved for verified unlock requirements. Null in this build. Character-level requirements cannot be inferred from output item level or the spell's scaling level. |
| `acquisition` | Reserved for a list of verified sources. Null means the builder has no complete acquisition record. SkillLineAbility.AcquireMethod alone does not establish a trainer source. The separate recipe-scroll map still connects known teaching items to spells for tooltips. |
| `item.class_name`, `subclass_name` | Item class and subclass supplied by the profession feed, or null when missing. |
| `item.binding` | Numeric ItemSparse.Bonding value for the output or reagent. The binding status of a specific owned item is a separate observation. |

A tool or station list with no entries means that the consulted client tables declare no such gate. An unresolved ID yields null. A null requirement in a legacy or current record means unknown. Keep it separate from an explicit zero, an empty constraint list, and a player's statement that they have the prerequisite. Future sources can populate the reserved fields without changing recipe IDs. Sources for unlocks, stations, or tools describe recipes. A learned recipe belongs to a character.

The builder reads build-pinned client tables and the public recipe and ingredient feeds. Its `--cache-dir` option reuses the inputs under a directory named for the build. Cross-checks fail the build on conflicting data for a shared identity. [Client database tables](https://wago.tools/db2/) · [Auction House recipe feed](https://auctionhouse.tk.gg/api/recipes) · [Forever HQ Cooking](https://wowforeverhq.com/professions/cooking/recipes.json)

## Verified example chains

| Material | Craft | Consumer |
| --- | --- | --- |
| Two Ghost Mushrooms (8845), one Purple Dye and one Crystal Vial | Ghost Dye (`Alchemy:11473`) produces two of item 9210 at a Fermenter. | Ghostweave Vest (`Tailoring:18416`) uses four Ghost Dye along with cloth, silk and thread. |
| One Rugged Leather (8170) and one Lesser Eternal Essence (16202) | Enchanted Leather (`Enchanting:17181`) produces one of item 12810 with a Runed Truesilver Rod. | Arcanite Reaper (`Blacksmithing:16994`) uses Enchanted Leather. Rugged Armor Kit (`Leatherworking:19058`) is an alternate direct use of five Rugged Leather. |
| Two Felcloth (14256) | Mooncloth (`Tailoring:18560`) produces one of item 14342 at a Moonwell, with a recorded 342,000-second cooldown. | Mooncloth Bag (`Tailoring:18445`) uses one Mooncloth, four bolts of Runecloth, one Rune Thread, and three types of dye. |

These are dependencies from the packaged catalog. Cash, demand and profitability require an actual selected market snapshot. Verify the examples and schema with `node --test tests/factory-catalog.test.mjs`.

The catalog includes a build-pinned `cooldown_rules_version`. Positive category recovery together with a positive SpellCategories category verifies a shared category. Independent spell recovery remains recipe-specific when no shared category is established. Source data for reusable device actions is under `actions`, and the separately verified single-unit buy offers are under `vendors`. [Examples and evidence](OPERATIONS_REPORT.md)
