#!/usr/bin/env python3
"""Find WoW Forever cooking margins for EU and North American auction houses.

Run: python3 cooking_profit.py --help                 (Python 3.9+, no dependencies)
Recipes: https://wowforeverhq.com/professions/cooking/
Hourly buyout snapshots: https://github.com/RuslanMunasipov/quest-murder-prices
Optional inferred sales: https://auctionhouse.tk.gg/data/
House IDs: https://wago.tools/db2/AuctionHouseRedirect/csv?build=1.60.1.71139
Fee measurements: https://wowfah.com/reports/wow-forever-auction-house-fees-measured

Each recipe is a separate opportunity to buy the ingredients in one house and sell
its base output there. Materials are priced from the quantities offered in the
cheapest lots. If those lots cannot establish a full cost, the row is unpriced.
A sale is modeled as a single successful posting of the batch. The posting deposit
is returned. Use the extra cost per craft to include fuel, time or relisting costs.
Forever HQ uses beta-client records. A listed recipe can be unavailable in game.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from http.client import HTTPException
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Callable, Iterable
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


# The market is identified by region and auction house ID. The ruleset field in
# Blizzard's download path alone does not distinguish these houses.
HOUSES = {
    "pvp": {"alliance": 110, "horde": 113, "blackwater": 116},
    "pve": {"alliance": 111, "horde": 114, "blackwater": 117},
    "rp": {"alliance": 119, "horde": 120, "blackwater": 121},
    "rppvp": {"alliance": 123, "horde": 124, "blackwater": 125},
}
SOURCE_REGIONS = {"eu": "eu", "na": "us"}
RULE_NAMES = {"pvp": "PvP", "pve": "PvE", "rp": "RP", "rppvp": "RP-PvP"}


def fetch_text(url: str) -> str:
    """Fetch a public file, retrying transient failures with bounded waits."""
    request = Request(url, headers={"User-Agent": "WoWForeverCooking/1.0", "Accept": "*/*"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=25) as response:
                return response.read().decode("utf-8-sig")
        except HTTPError as exc:
            if attempt == 2 or exc.code not in (408, 429, 500, 502, 503, 504):
                raise ValueError(f"HTTP {exc.code} fetching {url}") from exc
            retry_after = exc.headers.get("Retry-After", "")
            if retry_after.isdigit() and int(retry_after) > 30:
                raise ValueError(f"{url} requested a retry in {retry_after}s") from exc
            delay = int(retry_after) if retry_after.isdigit() else 2 ** attempt
        except (URLError, OSError, HTTPException) as exc:
            if attempt == 2:
                raise ValueError(f"Could not fetch {url}: {exc}") from exc
            delay = 2 ** attempt
        time.sleep(delay)
    raise RuntimeError("Unexpected end of retry loop")


def fetch_json(url: str) -> dict:
    try:
        return json.loads(fetch_text(url))
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON from {url}: {exc.msg}") from exc

RECIPE_URL = "https://wowforeverhq.com/professions/cooking/recipes.json"


@dataclass(frozen=True)
class Ingredient:
    item_id: int
    name: str
    quantity: int


@dataclass(frozen=True)
class Recipe:
    spell_id: int
    name: str
    output_id: int
    output_name: str
    yield_count: int
    materials: tuple[Ingredient, ...]


def _catalog_positive(value, field):
    if type(value) is not int or value < 1:
        raise ValueError(f"Invalid {field} in cooking catalog: {value!r}")
    return value


def _catalog_text(value, field):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"Missing {field} in cooking catalog")
    return value.strip()


def load_catalog(fetch_json):
    """Load every recipe from the Forever HQ cooking page's source records."""
    data = fetch_json(RECIPE_URL)
    if not isinstance(data, dict) or type(data.get("schema")) is not int or data["schema"] != 1:
        raise ValueError("Unsupported Forever HQ recipe schema")
    if data.get("profession") != "cooking" or data.get("skillLineID") != 185:
        raise ValueError("Expected the Cooking profession in the Forever HQ catalog")
    build = _catalog_text(data.get("build"), "client build")
    _catalog_text(data.get("scope"), "data scope")
    items = data.get("items")
    rows = data.get("recipes")
    if not isinstance(items, dict) or not items or not isinstance(rows, list) or not rows:
        raise ValueError("Missing items or recipes in the Forever HQ cooking catalog")

    item_names = {}
    for key, record in items.items():
        if not isinstance(record, dict):
            raise ValueError(f"Invalid item record {key!r} in cooking catalog")
        item_id = _catalog_positive(record.get("id"), "item ID")
        if str(item_id) != key:
            raise ValueError(f"Cooking catalog item key {key!r} disagrees with ID {item_id}")
        item_names[item_id] = _catalog_text(record.get("name"), f"name for item {key}")

    recipes = []
    seen_spells = set()
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ValueError(f"Invalid cooking recipe at record {index + 1}")
        spell_id = _catalog_positive(row.get("id"), "recipe spell ID")
        if spell_id in seen_spells:
            raise ValueError(f"Duplicate cooking recipe spell ID {spell_id}")
        seen_spells.add(spell_id)
        name = _catalog_text(row.get("name"), f"name for spell {spell_id}")
        output_id = _catalog_positive(row.get("output"), f"output ID for {name}")
        if output_id not in item_names:
            raise ValueError(f"Unknown cooking output item {output_id} in {name}")
        yield_count = _catalog_positive(row.get("quantity"), f"base yield for {name}")
        materials = row.get("materials")
        if not isinstance(materials, list) or not materials:
            raise ValueError(f"Missing ingredient list for {name}")

        ingredients = {}
        for material in materials:
            if not isinstance(material, dict):
                raise ValueError(f"Invalid ingredient record in {name}")
            item_id = _catalog_positive(material.get("item"), f"ingredient ID for {name}")
            if item_id not in item_names:
                raise ValueError(f"Unknown cooking ingredient item {item_id} in {name}")
            if item_id in ingredients:
                raise ValueError(f"Duplicate cooking ingredient item {item_id} in {name}")
            count = _catalog_positive(material.get("count"), f"quantity of item {item_id} in {name}")
            ingredients[item_id] = Ingredient(item_id, item_names[item_id], count)
        recipes.append(Recipe(spell_id, name, output_id, item_names[output_id], yield_count,
                              tuple(ingredients.values())))
    return build, recipes

_LOTS_BASE = "https://github.com/RuslanMunasipov/quest-murder-prices/releases/download/current"


@dataclass(frozen=True)
class LotQuote:
    """A current unit ask and the cheapest published lots, in copper and units."""

    kind: str
    lowest: int
    listed: int
    lots: tuple[tuple[int, int], ...]


def _read_lot_quote(fields, location):
    # qmp v1 columns: kind, item ID, lowest, p25, median, units, lot count, lots.
    if len(fields) != 8:
        raise ValueError(f"Expected eight auction fields at {location}")
    try:
        lowest, p25, median, listed, count = map(int, fields[2:7])
        lots = []
        for pair in fields[7].split(","):
            price, units = map(int, pair.split("x"))
            lots.append((price, units))
    except ValueError as exc:
        raise ValueError(f"Invalid auction price or quantity at {location}") from exc

    if (not 0 < lowest <= p25 <= median or not 0 < count <= listed
            or not 0 < len(lots) <= count or lots[0][0] != lowest):
        raise ValueError(f"Inconsistent auction summary at {location}")
    previous = lowest
    units_seen = 0
    for price, units in lots:
        if price < previous or units < 1:
            raise ValueError(f"Invalid or unsorted cheapest lots at {location}")
        units_seen += units
        previous = price
    # Each unseen lot must contain at least one unit.
    if units_seen + count - len(lots) > listed or (len(lots) == count and units_seen != listed):
        raise ValueError(f"Lot quantities disagree with total listed at {location}")
    return LotQuote(fields[0], lowest, listed, tuple(lots))


def load_lots(region: str, house_id: int, wanted_ids: Iterable[int],
              fetch_text: Callable[[str], str]) -> tuple[int, dict[int, LotQuote]]:
    """Read one GitHub house snapshot, retaining buyout quotes for the requested IDs."""
    if region not in SOURCE_REGIONS or type(house_id) is not int or house_id < 1:
        raise ValueError(f"Invalid auction market {region!r}, house {house_id!r}")
    source_region = SOURCE_REGIONS[region]
    url = f"{_LOTS_BASE}/{source_region}-{house_id}.txt"
    lines = fetch_text(url).splitlines()
    if not lines or lines[0].strip() != "#qmp 1":
        raise ValueError(f"Unsupported Quest Murder Prices snapshot at {url}")
    wanted = set(wanted_ids)
    headers = {}
    quotes = {}
    for line_number, raw in enumerate(lines[1:], 2):
        line = raw.strip()
        if not line:
            continue
        key, equals, value = line.partition("=")
        if equals:
            if key in headers:
                raise ValueError(f"Duplicate snapshot header {key!r} in {url}")
            headers[key] = value
            continue
        fields = line.split()
        if len(fields) < 2 or fields[0] not in ("c", "i") or not fields[1].isdigit():
            raise ValueError(f"Invalid auction row at {url}, line {line_number}")
        item_id = int(fields[1])
        if item_id in wanted:
            location = f"{source_region} house {house_id}, item {item_id}, line {line_number}"
            if item_id in quotes:
                # Individual and commodity lots follow different purchase rules.
                raise ValueError(f"Duplicate auction rows for {location}")
            quotes[item_id] = _read_lot_quote(fields, location)
    if headers.get("region") != source_region or headers.get("house") != str(house_id):
        raise ValueError(f"Snapshot market differs from requested {source_region} house {house_id}")
    timestamp = headers.get("snapshot", "")
    if not timestamp.isdigit() or int(timestamp) < 1:
        raise ValueError(f"Missing or invalid auction snapshot timestamp in {url}")
    return int(timestamp), quotes

def load_sales(region: str, house_id: int, snapshot: int, wanted_ids: Iterable[int],
               fetch_json: Callable[[str], dict]) -> dict[int, tuple[int, int]]:
    """Get 24-hour inferred sales (units, copper) from the matching house snapshot.

    The open market API documents the units and compact field layout at
    https://auctionhouse.tk.gg/data/. It returns one market-wide JSON per house.
    """
    if region not in SOURCE_REGIONS:
        raise ValueError(f"Unknown sales region {region!r}. Expected eu or na.")
    if type(snapshot) is not int or snapshot <= 0:
        raise ValueError(f"Invalid price snapshot timestamp {snapshot!r}")
    key = f"{SOURCE_REGIONS[region]}-2-{house_id}"
    data = fetch_json(f"https://auctionhouse.tk.gg/api/m/{key}")
    if (not isinstance(data, dict) or not isinstance(data.get("house"), dict)
            or data["house"].get("key") != key):
        raise ValueError(f"Sales feed for {key} returned the wrong market")
    if type(data.get("t")) is not int or data["t"] != snapshot * 1000:
        raise ValueError(f"Sales snapshot for {key} differs from its price snapshot")

    fields = data.get("f")
    items = data.get("items")
    if (not isinstance(items, list) or not isinstance(fields, list)
            or fields.count("vol24") != 1 or fields.count("value24") != 1):
        raise ValueError(f"Sales feed for {key} lacks its item table or sales columns")
    units_column = fields.index("vol24")
    value_column = fields.index("value24")
    wanted = set(wanted_ids)
    sales = {}
    for item in items:
        if not isinstance(item, dict) or type(item.get("id")) is not int:
            raise ValueError(f"Invalid item in sales feed for {key}")
        item_id = item["id"]
        if item_id not in wanted:
            continue
        values = item.get("o")
        if not isinstance(values, list) or len(values) <= max(units_column, value_column):
            raise ValueError(f"Missing sales columns for item {item_id} in {key}")
        units, value = values[units_column], values[value_column]
        if any(n is not None and (type(n) is not int or n < 0) for n in (units, value)):
            raise ValueError(f"Invalid sales data for item {item_id} in {key}")
        if units is not None and value is not None and (units == value == 0 or 0 < units <= value):
            sales[item_id] = (units, value)
    return sales

COLUMNS = (
    "region", "ruleset", "house", "status", "recipe", "output_item", "crafts", "units_made",
    "ingredients_copper", "extra_cost_per_craft_copper", "crafting_total_copper",
    "lowest_output_ask_copper", "output_listed_units", "sell_at", "sell_unit_copper",
    "inferred_units_sold_24h", "inferred_mean_sale_copper", "gross_sale_copper",
    "ah_cut_pct", "ah_fee_copper", "net_proceeds_copper", "profit_copper", "profit_gold",
    "roi_pct", "profit_at_ask_copper", "ingredient_purchases", "pricing_notes",
    "snapshot_utc", "house_id", "recipe_spell_id", "output_item_id", "yield_per_craft",
    "recipe_build",
)


def ingredient_purchase(ingredient, crafts, quote):
    """Return full purchase cost, an auditable fill description, and any issue."""
    needed = ingredient.quantity * crafts
    label = f"{needed}x {ingredient.name} [{ingredient.item_id}]"
    if quote is None:
        return None, label, f"{ingredient.name}: no listing"
    if needed > quote.listed:
        return None, label, f"{ingredient.name}: need {needed}, only {quote.listed} listed"

    remaining = needed
    total = 0
    fills = {}
    for unit_price, available in quote.lots:
        if quote.kind == "i" and available != 1:
            return None, label, f"{ingredient.name}: indivisible auction stack"
        take = min(available, remaining)
        total += take * unit_price
        fills[unit_price] = fills.get(unit_price, 0) + take
        remaining -= take
        if not remaining:
            detail = " + ".join(f"{n}@{p}c" for p, n in fills.items())
            return total, f"{label} = {detail} ({total}c)", ""
    visible = needed - remaining
    return None, label, f"{ingredient.name}: prices visible for {visible} of {needed} units"


def evaluate(recipe, quotes, sales, options, cut, market_issue="", sales_issue=""):
    crafts = options.crafts
    units = crafts * recipe.yield_count
    extra = options.craft_cost * crafts
    row = {
        "recipe": recipe.name, "recipe_spell_id": recipe.spell_id,
        "output_item": recipe.output_name, "output_item_id": recipe.output_id,
        "crafts": crafts, "yield_per_craft": recipe.yield_count, "units_made": units,
        "extra_cost_per_craft_copper": options.craft_cost, "sell_at": options.sell_at,
        "ah_cut_pct": cut, "status": "unpriced", "profit_copper": None,
    }
    if market_issue:
        row["status"] = "market_unavailable"
        row["pricing_notes"] = market_issue
        return row

    issues = []
    purchases = []
    ingredient_cost = 0
    for ingredient in recipe.materials:
        cost, detail, issue = ingredient_purchase(ingredient, crafts, quotes.get(ingredient.item_id))
        purchases.append(detail)
        if issue:
            issues.append(issue)
        else:
            ingredient_cost += cost
    row["ingredient_purchases"] = " | ".join(purchases)
    if not issues:
        row["ingredients_copper"] = ingredient_cost
        row["crafting_total_copper"] = ingredient_cost + extra

    output = quotes.get(recipe.output_id)
    if output is None:
        issues.append(f"{recipe.output_name}: no output listing")
    else:
        row["lowest_output_ask_copper"] = output.lowest
        row["output_listed_units"] = output.listed
        if "crafting_total_copper" in row:
            gross_ask = output.lowest * units
            row["profit_at_ask_copper"] = gross_ask - gross_ask * cut // 100 - row["crafting_total_copper"]

    sell_unit = output.lowest if output else None
    if options.sell_at == "recent":
        sell_unit = None
        observed = sales.get(recipe.output_id)
        if sales_issue:
            issues.append(sales_issue)
        elif observed is None or observed[0] == 0:
            if observed is not None:
                row["inferred_units_sold_24h"] = observed[0]
            issues.append("no usable inferred sales in 24h")
        else:
            sold, value = observed
            mean_price = value // sold
            row.update(inferred_units_sold_24h=sold, inferred_mean_sale_copper=mean_price)
            if sold < units:
                issues.append(f"24h inferred sales {sold} below planned output {units}")
            elif output:
                sell_unit = min(output.lowest, mean_price)

    if sell_unit is not None:
        gross = units * sell_unit
        fee = gross * cut // 100
        net = gross - fee
        row.update(sell_unit_copper=sell_unit, gross_sale_copper=gross,
                   ah_fee_copper=fee, net_proceeds_copper=net)
        if "crafting_total_copper" in row:
            total_cost = row["crafting_total_copper"]
            profit = net - total_cost
            status = "profitable" if profit > 0 else "loss" if profit < 0 else "break_even"
            row.update(status=status, profit_copper=profit, profit_gold=format_gold(profit),
                       roi_pct=f"{100 * profit / total_cost:.2f}")
    row["pricing_notes"] = " | ".join(issues)
    return row


def format_gold(copper):
    sign = "-" if copper < 0 else ""
    gold, fraction = divmod(abs(copper), 10_000)
    return f"{sign}{gold}.{fraction:04d}"


def format_coins(copper):
    gold, remainder = divmod(abs(copper), 10_000)
    silver, coins = divmod(remainder, 100)
    return f"{gold}g {silver:02d}s {coins:02d}c"


def scan_house(region, ruleset, faction, house_id, recipes, build, wanted_ids, options):
    snapshot_utc = market_issue = sales_issue = ""
    quotes, sales = {}, {}
    try:
        snapshot, quotes = load_lots(region, house_id, wanted_ids, fetch_text)
        snapshot_utc = datetime.fromtimestamp(snapshot, timezone.utc).isoformat(timespec="seconds")
        age = time.time() - snapshot
        if age < -300 or age > 3600 * options.max_age_hours:
            raise ValueError(f"snapshot {snapshot_utc} is outside the permitted age")
    except (ValueError, OSError, OverflowError) as exc:
        market_issue = str(exc)
    if not market_issue and options.sell_at == "recent":
        try:
            sales = load_sales(region, house_id, snapshot, wanted_ids, fetch_json)
        except (ValueError, OSError) as exc:
            sales_issue = str(exc)

    cut = options.cut_pct
    if cut is None:
        cut = 15 if faction == "blackwater" else 5
    info = {"region": region.upper(), "ruleset": RULE_NAMES[ruleset], "house": faction.title(),
            "house_id": house_id, "snapshot_utc": snapshot_utc, "recipe_build": build}
    rows = []
    for recipe in recipes:
        row = evaluate(recipe, quotes, sales, options, cut, market_issue, sales_issue)
        rows.append({**info, **row})
    rows.sort(key=lambda r: (r["profit_copper"] is None, -(r["profit_copper"] or 0), r["recipe"]))
    return rows, market_issue, sales_issue


def print_market(rows, issue, top):
    first = rows[0]
    market = f"{first['region']} {first['ruleset']} {first['house']}"
    if issue:
        print(f"{market}: {issue}", file=sys.stderr)
    profitable = [r for r in rows if r["status"] == "profitable"]
    priced = sum(r["profit_copper"] is not None for r in rows)
    print(f"{market}  |  {len(profitable)} profitable, {priced}/{len(rows)} priced  |  "
          f"{first['snapshot_utc'] or 'snapshot unavailable'}")
    for row in profitable[:top]:
        print(f"  {row['recipe']:<32} {format_coins(row['profit_copper']):>16} profit"
              f"  ({row['roi_pct']}% ROI, {row['units_made']} made)")


def write_csv(path, rows):
    """Atomically replace the report only after the CSV has been written."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8",
                                newline="", delete=False) as handle:
            temporary = Path(handle.name)
            writer = csv.DictWriter(handle, fieldnames=COLUMNS)
            writer.writeheader()
            writer.writerows(rows)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def options_from_cli():
    parser = argparse.ArgumentParser(
        description="Rank WoW Forever cooking recipes in each selected auction house.",
        epilog="Each row is a separate opportunity. Profit assumes a single successful sale "
               "of the base yield. CSV monetary amounts are copper unless marked as gold. "
               "A partial source failure returns exit code 1 and identifies affected rows.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter)
    parser.add_argument("--region", choices=("eu", "na"), help="limit scan to one region")
    parser.add_argument("--ruleset", choices=tuple(HOUSES), help="limit scan to one ruleset")
    parser.add_argument("--house", choices=("alliance", "horde", "blackwater"),
                        help="limit scan to one faction or the neutral Blackwater house")
    parser.add_argument("--crafts", type=int, default=1, help="crafts of each recipe to price")
    parser.add_argument("--craft-cost", type=int, metavar="COPPER", default=0,
                        help="extra cost per craft, in addition to ingredients")
    parser.add_argument("--cut-pct", type=int, metavar="PERCENT",
                        help="override the default 5%% faction / 15%% Blackwater sale cut")
    parser.add_argument("--sell-at", choices=("ask", "recent"), default="ask",
                        help="ask uses the cheapest output listing; recent caps that price "
                             "at the 24h mean inferred sale price and requires enough 24h "
                             "volume for the batch; the CSV always includes profit at ask")
    parser.add_argument("--max-age-hours", type=int, default=6,
                        help="oldest auction snapshot to use for pricing")
    parser.add_argument("--top", type=int, default=3, help="profitable rows printed per house")
    parser.add_argument("--csv", type=Path, default=Path("cooking-profits.csv"),
                        help="path for the full report with every recipe in every selected house")
    options = parser.parse_args()
    if options.crafts < 1 or options.max_age_hours < 1:
        parser.error("--crafts and --max-age-hours must be positive")
    if min(options.craft_cost, options.top) < 0:
        parser.error("--craft-cost and --top must be nonnegative")
    if options.cut_pct is not None and not 0 <= options.cut_pct <= 100:
        parser.error("--cut-pct must be in the range 0 to 100")
    return options


def main():
    options = options_from_cli()
    build, recipes = load_catalog(fetch_json)
    wanted_ids = {r.output_id for r in recipes}
    wanted_ids.update(m.item_id for r in recipes for m in r.materials)
    print(f"Forever HQ build {build}: {len(recipes)} recipes. Batch: {options.crafts} craft(s)."
          f" Extra cost: {options.craft_cost}c/craft. Sale basis: {options.sell_at}.")
    rows = []
    failures = 0
    available = 0
    for region in ([options.region] if options.region else SOURCE_REGIONS):
        for ruleset, houses in HOUSES.items():
            if options.ruleset and options.ruleset != ruleset:
                continue
            for faction, house_id in houses.items():
                if options.house and options.house != faction:
                    continue
                batch, market_issue, sales_issue = scan_house(
                    region, ruleset, faction, house_id, recipes, build, wanted_ids, options)
                failures += bool(market_issue or sales_issue)
                available += not market_issue
                print_market(batch, market_issue or sales_issue, options.top)
                rows.extend(batch)
    if not available:
        raise ValueError("No current auction snapshots were available. No CSV was written.")
    write_csv(options.csv, rows)
    print(f"Wrote {len(rows):,} rows to {options.csv}.")
    return int(bool(failures))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError) as error:
        sys.exit(f"Error: {error}")
