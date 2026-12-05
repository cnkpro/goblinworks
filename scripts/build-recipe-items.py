#!/usr/bin/env python3
"""Map in-game recipe scrolls to the crafting spells they teach, using this catalog's build."""
import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen

PUBLIC = Path(__file__).resolve().parents[1] / "public" / "assets"


def build(catalog, cache):
    build_id = catalog["build"]
    known = {recipe["spell_id"] for recipe in catalog["recipes"]}

    def rows(name):
        path = cache / f"{name}.csv"
        if not path.exists():
            req = Request(f"https://wago.tools/db2/{name}/csv?build={build_id}",
                          headers={"User-Agent": "Goblinworks/1.1"})
            with urlopen(req, timeout=60) as response:
                data = response.read()
            if not data.lstrip(b"\xef\xbb\xbf").startswith(b"ID,"):
                raise ValueError(f"{name} did not return a client table")
            path.write_bytes(data)
        with path.open(encoding="utf-8-sig", newline="") as stream:
            yield from csv.DictReader(stream)

    # Class 9 is a recipe item. Trigger type 6 teaches the referenced spell.
    recipe_items = {int(row["ID"]) for row in rows("Item") if row["ClassID"] == "9"}
    effects = {int(row["ID"]): (int(row["TriggerType"]), int(row["SpellID"]))
               for row in rows("ItemEffect")}
    # A few scrolls use an intermediate on-use spell with Learn Spell effects.
    wrappers = defaultdict(set)
    for row in rows("SpellEffect"):
        spell = int(row["EffectTriggerSpell"])
        if row["Effect"] == "36" and row["DifficultyID"] == "0" and spell in known:
            wrappers[int(row["SpellID"])].add(spell)
    teaches = defaultdict(set)
    for row in rows("ItemXItemEffect"):
        item_id = int(row["ItemID"])
        if item_id not in recipe_items:
            continue
        trigger, spell = effects.get(int(row["ItemEffectID"]), (None, None))
        if trigger == 6 and spell in known:
            teaches[item_id].add(spell)
        elif trigger == 0 and spell in wrappers:
            teaches[item_id].update(wrappers[spell])
    # A scroll granting multiple recipes has no single craft profit.
    single = {item: next(iter(targets)) for item, targets in sorted(teaches.items()) if len(targets) == 1}
    if not single:
        raise ValueError("No matching recipe scrolls in the selected build")
    return single


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=PUBLIC / "catalog.json")
    parser.add_argument("--output", type=Path, default=PUBLIC / "recipe-items.json")
    parser.add_argument("--cache-dir", type=Path, help="Reuse client tables saved under a build subdirectory.")
    args = parser.parse_args()
    catalog = json.loads(args.catalog.read_text())
    with TemporaryDirectory() as temporary:
        cache = (args.cache_dir or Path(temporary)) / catalog["build"]
        cache.mkdir(parents=True, exist_ok=True)
        mapping = build(catalog, cache)
    args.output.write_text(json.dumps(mapping, separators=(",", ":")) + "\n")
    print(f"{len(mapping):,} recipe items mapped for build {catalog['build']}.")
