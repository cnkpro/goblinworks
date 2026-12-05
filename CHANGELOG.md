# Changelog

## 1.1 factory foundation

Baseline audit started from 1.1.0-alpha.4. This document records the changes and verification at each factory milestone.

- Production costs and external proceeds are audited separately when a planned item supplies another craft.
- Marketplace, plan and tooltip labels distinguish a verified listing from inferred sales and display the snapshot context.
- Catalog schema v2 adds requirement evidence to the master recipe records.
- Added packaged UI smoke coverage for Favorites → recipe detail → Production plan, changing craft quantities and entering owned stock.

## 1.2 character ownership

- Added local character profiles, account and realm identities, profession skills, and searchable learned, unlearned and unknown recipes.
- My Factory shows character opportunities and unlock requirements. Explorer filters and optional planner assignments use the same eligibility checks.
- Added revision-checked local storage with JSON export, validated restore and recovery from the previous saved document.

## 1.3 warehouse and game observations

- The warehouse records owner, item, physical market, location, binding, acquisition cost, reserved quantities, timestamp and source. An ingredient opens an indexed list of the Forever recipes that use it, with a comparison against selling the same raw units.
- Assigned production drafts draw on compatible stock, show donor-to-crafter transfers, and combine shopping needs. Named reservations protect allocated units across approved plans. Manual owned quantities and strategic reserves remain under player control.
- The addon records supported character, profession, cooldown, bag and open character-bank observations. The desktop imports saved game files on demand and checks once a minute while running. The player supplies the ruleset for each newly discovered character.
- Local profiles migrate from schema 1 to 2. Partial, duplicate, malformed and stale observations are handled separately. The overview shows recorded balances, price coverage, cooldowns and active-plan shortages.

## Alpha 1.4 — Manufacturing chains

- Plan a finished quantity across professions, including verified Salt Shaker use. Compare buying, crafting and using existing stock with opportunity cost. Carry whole-craft surplus across branches.
- Review producers, purchases, transfers, remaining restrictions and ordered operations. Save and reopen an immutable quote snapshot, or recalculate and replace stock holds.
- Schema 3 preserves older local profiles with backups. Package `1.3.0-alpha.2` introduces the updater bridge for the future official 1.0 launch.

## Alpha 1.5 — Factory operations

- Approve saved chains, reserve stock and per-character capital, and confirm actual purchasing, crafting, transfer and listing steps. Reprice an order against its original quote. The app preserves confirmed activity when an order is cancelled.
- Configure weekly play hours, time zone, unavailable dates, session length and transfer delays. Today, Upcoming and Timeline share one schedule. The cooldown portfolio shows shared groups, per-action recovery and available alternatives.
- Review explainable recommendations with demand, inventory exposure, freshness and spending limits. A linked player can read a compact ready list in game using `/goblinworks tasks`.
- Profile schema 4 imports the earlier schemas. The app and addon package is `1.3.0-alpha.3`. [Tutorial](docs/TUTORIAL.md) · [Implementation report](docs/OPERATIONS_REPORT.md)
