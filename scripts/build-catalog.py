#!/usr/bin/env python3
"""Build a WoW Forever manufacturing catalog from public recipe and client data."""

import argparse
import csv
import json
import math
import tempfile
from pathlib import Path
from urllib.parse import urljoin
from urllib.request import Request, urlopen

AH = "https://auctionhouse.tk.gg/api/recipes"
HQ = "https://wowforeverhq.com/professions/cooking/recipes.json"
DB2 = "https://wago.tools/db2/"
BUILD = "1.60.1.71309"
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "public/assets/catalog.json"


def download(url, path):
    if not path.exists():
        req = Request(url, headers={"User-Agent": "Goblinworks/1.0"})
        with urlopen(req, timeout=60) as response:
            data = response.read()
        pending = path.with_suffix(path.suffix + ".tmp")
        pending.write_bytes(data)
        pending.replace(path)
    return path


def positive(value):
    return type(value) is int and value > 0


def load_catalog(folder, build):
    def records(table):
        path = download(f"{DB2}{table}/csv?build={build}", folder / f"{table}.csv")
        with path.open(encoding="utf-8-sig", newline="") as stream:
            yield from csv.DictReader(stream)

    feed = json.loads(download(AH, folder / "manufacturing.json").read_bytes())
    hq = json.loads(download(HQ, folder / "hq-cooking.json").read_bytes())
    hq_recipes = {r["id"]: r for r in hq["recipes"]}
    if not feed["recipes"] or not hq_recipes or hq["profession"] != "cooking":
        raise ValueError("Missing WoW Forever recipe records")

    # Blizzard's profession recipe ID is a SkillLineAbility ID, not a spell ID.
    raw_recipes = list(feed["recipes"])
    wanted = {r["id"] for r in raw_recipes}
    skill_rows = {int(r["ID"]): r for r in records("SkillLineAbility")
                  if int(r["ID"]) in wanted or int(r["Spell"]) in hq_recipes}
    abilities = {native: int(r["Spell"]) for native, r in skill_rows.items() if native in wanted}
    if wanted != set(abilities):
        raise ValueError(f"{len(wanted - abilities.keys())} recipe IDs missing from build {build}")

    # Keep HQ recipes and original spell IDs if the AH catalog drops a Cooking record.
    cooking_spells = {abilities[r["id"]] for r in raw_recipes if r["prof"] == "Cooking"}
    for spell in sorted(hq_recipes.keys() - cooking_spells):
        r = hq_recipes[spell]
        ability = r["source"]["skillLineAbilityID"]
        if ability in abilities and abilities[ability] != spell:
            raise ValueError(f"Conflicting Cooking identity for {ability}")
        abilities[ability] = spell
        raw_recipes.append({"id": ability, "name": r["name"], "prof": "Cooking", "cat": "Cooking",
                            "item": r["output"], "qty": r["quantity"],
                            "r": [[m["item"], m["count"]] for m in r["materials"]]})

    # Item-use actions have no learned recipe. Accept the mechanic only when the
    # device, effect, reagent, output and shared recovery records agree.
    tool_id = "15846"
    device_effect_ids = {row["ItemEffectID"] for row in records("ItemXItemEffect") if row["ItemID"] == tool_id}
    device = next((r for r in records("ItemEffect") if r["ID"] in device_effect_ids
                   and r["TriggerType"] == "0" and r["SpellID"] == "19566"), None)
    if not device:
        raise ValueError(f"Unverified Salt Shaker trigger in {build}")
    action_spell = int(device["SpellID"])
    reagent = next(r for r in records("SpellReagents") if int(r["SpellID"]) == action_spell)
    action_materials = [{"item": int(reagent[f"Reagent_{i}"]), "count": int(reagent[f"ReagentCount_{i}"])}
                        for i in range(8) if int(reagent[f"Reagent_{i}"]) > 0]
    spells = set(abilities.values()) | {action_spell}
    cast_times = {r["ID"]: int(r["Base"]) / 1000 for r in records("SpellCastTimes")}
    cast = {int(r["SpellID"]): cast_times.get(r["CastingTimeIndex"]) for r in records("SpellMisc")
            if r["DifficultyID"] == "0" and int(r["SpellID"]) in spells}
    cooldown_rows = {int(r["SpellID"]): r for r in records("SpellCooldowns")
                     if r["DifficultyID"] == "0" and int(r["SpellID"]) in spells}
    cooldowns = {spell: max(int(r["RecoveryTime"]), int(r["CategoryRecoveryTime"])) / 1000
                 for spell, r in cooldown_rows.items()}
    shared = {int(r["SpellID"]): int(r["Category"]) for r in records("SpellCategories")
              if r["DifficultyID"] == "0" and int(r["Category"]) > 0
              and int(cooldown_rows.get(int(r["SpellID"]), {}).get("CategoryRecoveryTime", 0)) > 0}
    focus_names = {r["ID"]: r["Name_lang"] for r in records("SpellFocusObject")}
    focus_rows = {int(r["SpellID"]): r for r in records("SpellCastingRequirements") if int(r["SpellID"]) in spells}
    tool_names = {r["ID"]: r["Name_lang"] for r in records("TotemCategory")}
    tool_rows = {int(r["SpellID"]): r for r in records("SpellTotems") if int(r["SpellID"]) in spells}

    # Effective random quantities are base +/- an integer spread. Quoting the
    # low end prevents fractional products and an overstatement of revenue.
    ranges = {}
    action_outputs = []
    for r in records("SpellEffect"):
        spell = int(r["SpellID"])
        if r["DifficultyID"] == "0" and spell in spells and r["Effect"] == "24":
            variance = float(r["Variance"])
            if spell == action_spell and variance == 0:
                action_outputs.append((int(r["EffectItemType"]), max(1, int(float(r["EffectBasePointsF"])))))
            if variance > 0:
                base = float(r["EffectBasePointsF"])
                spread = math.floor(base * variance / 2 + 0.000001)
                ranges[(spell, int(r["EffectItemType"]))] = (max(1, int(base) - spread), int(base) + spread)

    item_ids = set(feed["items"]) | set(hq["items"])
    tool_ids = {row[key] for row in tool_rows.values() for key in ("Totem_0", "Totem_1") if row[key] != "0"}
    sparse = {r["ID"]: r for r in records("ItemSparse")
              if r["ID"] in item_ids or r["ID"] in tool_ids or r["ID"] == tool_id}
    items = {}
    for key in sorted(item_ids, key=int):
        record = feed["items"].get(key) or hq["items"][key]
        icon = urljoin(HQ, record.get("icon") or "")
        icon_stem = Path(icon).stem
        items[key] = {"name": record["name"], "icon": icon if record.get("icon") else None,
                      "icon_id": int(icon_stem) if icon_stem.isdigit() else None,
                      "binding": int(sparse[key]["Bonding"]) if key in sparse else None, "vendor_price": feed["vendor"].get(key),
                      "class_name": record.get("cls"), "subclass_name": record.get("sub")}

    vendors = {item: {"unitCopper": base, "source": "AH profession vendor list and client ItemSparse"}
               for item, base in feed["vendor"].items() if item in sparse and positive(base)
               and sparse[item]["VendorStackCount"] == "1" and int(sparse[item]["BuyPrice"]) == base}
    tool = sparse[tool_id]
    if (action_outputs != [(15409, 1)] or action_materials != [{"item": 8150, "count": 1}]
            or shared.get(action_spell) != int(device["SpellCategoryID"])
            or cooldowns.get(action_spell) != int(device["CategoryCoolDownMSec"]) / 1000
            or int(tool["RequiredSkill"]) != 165 or not cast.get(action_spell)):
        raise ValueError(f"Salt Shaker records changed in build {build}. Review before publishing.")
    action = {"id": f"Action:{action_spell}", "kind": "action", "spell_id": action_spell,
              "tool_item_id": int(tool_id), "name": "Refine Deeprock Salt", "profession": "Leatherworking",
              "output_id": action_outputs[0][0], "quantity": action_outputs[0][1], "materials": action_materials,
              "seconds_per_craft": cast[action_spell], "cooldown_seconds": cooldowns[action_spell],
              "requirements": {"profession_id": 165, "min_skill": int(tool["RequiredSkillRank"]),
                               "tools": [tool["Display_lang"]], "stations": [], "cooldown_group": shared[action_spell],
                               "min_level": None, "reputation": None, "specialization": None, "acquisition": None},
              "source": f"Forever {build} · ItemXItemEffect, ItemEffect, SpellEffect and SpellReagents"}
    recipes = {}
    for source in raw_recipes:
        native = source["id"]
        spell = abilities[native]
        profession = source["prof"]
        output = source["item"] or None
        materials = [{"item": i, "count": n} for i, n in source["r"]]
        quantity = source["qty"] if output and positive(source["qty"]) else None
        bounds = ranges.get((spell, output))
        if bounds:
            quantity = bounds[0]
        if output and str(output) not in items:
            raise ValueError(f"Unknown output for {source['name']}")
        if any(str(mat["item"]) not in items or not positive(mat["count"]) for mat in materials):
            raise ValueError(f"Invalid materials for {source['name']}")
        recipe_id = f"{profession}:{spell}"
        skill = skill_rows.get(native)
        if skill and int(skill["Spell"]) != spell:
            raise ValueError(f"Different crafting spell in client skill row for {recipe_id}")
        focus = focus_rows.get(spell, {}).get("RequiresSpellFocus", "0")
        stations = [] if focus == "0" else [focus_names.get(focus)]
        tools = []
        if spell in tool_rows:
            row = tool_rows[spell]
            for slot in (0, 1):
                category, item = row[f"RequiredTotemCategoryID_{slot}"], row[f"Totem_{slot}"]
                if category != "0":
                    tools.append(tool_names.get(category))
                if item != "0":
                    tools.append(sparse.get(item, {}).get("Display_lang"))
        requirements = {"profession_id": int(skill["SkillLine"]) if skill else None,
                        "min_skill": int(skill["MinSkillLineRank"]) if skill else None,
                        "min_level": None, "specialization": None, "reputation": None,
                        "tools": tools if all(tools) else None, "stations": stations if all(stations) else None,
                        "cooldown_group": shared.get(spell), "acquisition": None}
        recipe = {"id": recipe_id, "spell_id": spell, "name": source["name"], "profession": profession,
                  "category": source["cat"], "output_id": output, "quantity": quantity, "materials": materials,
                  "seconds_per_craft": cast.get(spell), "cooldown_seconds": cooldowns.get(spell, 0),
                  "requirements": requirements}
        if bounds:
            recipe.update(yield_variable=True, yield_max=bounds[1])
        if profession == "Cooking" and spell in hq_recipes:
            recipe["forever_hq"] = True
        if recipe_id in recipes:
            prior = recipes[recipe_id]
            if any(prior[k] != v for k, v in recipe.items()):
                raise ValueError(f"Conflicting data for {recipe_id}")
            prior["api_ids"].append(native)
        else:
            recipe["api_ids"] = [native]
            recipes[recipe_id] = recipe

    return {"schema_version": 2, "build": build, "sources": {"recipes": AH, "cooking": HQ, "cooking_build": hq["build"],
            "client": DB2, "client_build": build, "auction_prices": "https://github.com/RuslanMunasipov/quest-murder-prices",
            "sales": "https://auctionhouse.tk.gg/data/"},
            "items": items, "vendors": vendors, "actions": [action], "cooldown_rules_version": f"{build}/1", "recipes": sorted(recipes.values(), key=lambda r: (r["profession"], r["name"], r["spell_id"]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", default=BUILD)
    parser.add_argument("--cache-dir", type=Path, help="Reuse downloads under this directory, partitioned by client build.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        cache = (args.cache_dir / args.build) if args.cache_dir else Path(temp)
        cache.mkdir(exist_ok=True, parents=True)
        catalog = load_catalog(cache, args.build)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.output.parent, delete=False) as out:
        json.dump(catalog, out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        out.write("\n")
    Path(out.name).chmod(0o644)
    Path(out.name).replace(args.output)
    print(f"{len(catalog['recipes']):,} recipes and {len(catalog['items']):,} items written to {args.output}")


if __name__ == "__main__":
    main()
