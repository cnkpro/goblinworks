const textFields = [
  "region", "ruleset", "house", "status", "recipe", "output_item", "sell_at",
  "ingredient_purchases", "pricing_notes", "snapshot_utc", "recipe_build",
];
const numberFields = [
  "crafts", "units_made", "ingredients_copper", "extra_cost_per_craft_copper",
  "crafting_total_copper", "lowest_output_ask_copper", "output_listed_units",
  "sell_unit_copper", "inferred_units_sold_24h", "inferred_mean_sale_copper",
  "gross_sale_copper", "ah_cut_pct", "ah_fee_copper", "net_proceeds_copper",
  "profit_copper", "profit_gold", "roi_pct", "profit_at_ask_copper",
  "house_id", "recipe_spell_id", "output_item_id", "yield_per_craft",
];
const expectedFields = [...textFields, ...numberFields];
const decimalFields = new Set(["profit_gold", "roi_pct"]);
const signedFields = new Set(["profit_gold", "profit_copper", "profit_at_ask_copper", "roi_pct"]);
const pricedStatuses = new Set(["profitable", "loss", "break_even"]);
const acceptedValues = {
  region: ["EU", "NA"],
  house: ["Alliance", "Horde", "Blackwater"],
  ruleset: ["PvE", "PvP", "RP", "RP-PvP"],
  status: [...pricedStatuses, "unpriced", "market_unavailable"],
  sell_at: ["ask", "recent"],
};

function* records(text) {
  let fields = [], value = "", quoted = false, closed = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') {
        value += ch;
      } else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === ",") {
      fields.push(value);
      value = "";
      closed = false;
    } else if (ch === "\n" || ch === "\r") {
      if (fields.length || value || closed) yield [...fields, value];
      if (ch === "\r" && text[i + 1] === "\n") i++;
      fields = [];
      value = "";
      closed = false;
    } else if (ch === '"' && value === "" && !closed) {
      quoted = true;
    } else {
      if (ch === '"' || closed) throw new Error("The CSV contains a malformed quoted field.");
      value += ch;
    }
  }
  if (quoted) throw new Error("The CSV ends inside a quoted field.");
  if (fields.length || value || closed) yield [...fields, value];
}

export function parseReport(text) {
  const csv = records(text);
  const first = csv.next();
  if (first.done) throw new Error("The CSV is empty.");
  const headings = first.value.map(field => field.trim());
  const columns = new Map(headings.map((name, i) => [name, i]));
  if (columns.size !== headings.length) throw new Error("The CSV has duplicate column names.");
  const missing = expectedFields.filter(name => !columns.has(name));
  if (missing.length) {
    throw new Error(`The cooking report is missing the ${missing[0]} column. Use a CSV exported by cooking_profit.py.`);
  }

  const rows = [], keys = new Set();
  for (const cells of csv) {
    const line = rows.length + 2;
    const invalid = (reason) => { throw new Error(`Row ${line}: ${reason}.`); };
    if (cells.length !== headings.length) invalid("column count differs from the header");
    const row = {};
    for (const field of textFields) row[field] = cells[columns.get(field)].trim() || null;
    for (const field of numberFields) {
      const raw = cells[columns.get(field)].trim();
      row[field] = null;
      if (!raw) continue;
      const number = Number(raw);
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(number)
        || (!decimalFields.has(field) && !Number.isSafeInteger(number))
        || (!signedFields.has(field) && number < 0)) invalid(`invalid ${field}`);
      row[field] = number;
    }
    for (const [field, values] of Object.entries(acceptedValues)) {
      if (!values.includes(row[field])) invalid(`unrecognized ${field}`);
    }
    for (const field of ["recipe", "output_item", "recipe_build", "recipe_spell_id",
      "output_item_id", "house_id", "crafts", "units_made", "yield_per_craft"]) {
      if (!row[field]) invalid(`missing ${field}`);
    }
    if (row.ah_cut_pct === null || row.ah_cut_pct > 100) invalid("invalid AH cut");
    if (row.snapshot_utc && !Number.isFinite(Date.parse(row.snapshot_utc))) invalid("invalid snapshot time");
    if (pricedStatuses.has(row.status) !== (row.profit_copper !== null)) invalid("price status and profit disagree");
    row.key = `${row.region}|${row.house_id}|${row.recipe_spell_id}`;
    if (keys.has(row.key)) invalid("duplicate recipe in this auction house");
    keys.add(row.key);
    rows.push(row);
  }
  if (!rows.length) throw new Error("The CSV contains a header but no recipes.");
  const build = rows[0].recipe_build;
  if (rows.some(row => row.recipe_build !== build)) throw new Error("The CSV contains multiple recipe builds.");
  return { rows, build };
}

export async function loadDefault() {
  const response = await fetch(new URL("assets/cooking-profits.csv", import.meta.url));
  if (!response.ok) throw new Error(`The bundled report could not be loaded (HTTP ${response.status}).`);
  return parseReport(await response.text());
}

export async function fetchPublishedReport(etag, signal) {
  const headers = etag ? { 'If-None-Match': etag } : {};
  const response = await fetch('/api/report.csv', { cache:'no-store', headers, signal });
  if (response.status === 304 && etag) return null;
  if (!response.ok) throw new Error('The published report is unavailable.');
  const text = await response.text();
  return {
    report: parseReport(text), text,
    etag: response.headers.get('ETag'),
    revision: response.headers.get('X-Report-Revision')
  };
}

// Item IDs mapped to the Forever HQ guide's client-data icon IDs.
const icons = {
  159: 132794, 723: 134341, 724: 133952, 729: 133972, 730: 133884, 731: 135997,
  733: 133748, 769: 133970, 785: 133436, 787: 133910, 1015: 133970, 1017: 133972,
  1080: 134028, 1081: 134321, 1082: 133748, 1179: 132815, 1205: 132796, 1468: 134304,
  1475: 134339, 1645: 132789, 1708: 132799, 2251: 134321, 2447: 133939, 2452: 134184,
  2596: 132816, 2672: 133970, 2673: 134025, 2674: 134007, 2675: 133708, 2677: 133972,
  2678: 134059, 2679: 133974, 2680: 134021, 2681: 133974, 2682: 133708, 2683: 133950,
  2684: 134021, 2685: 133972, 2687: 134004, 2692: 1387643, 2886: 133972, 2888: 134004,
  2894: 132800, 2924: 133970, 3172: 134342, 3173: 134027, 3174: 134437, 3220: 134005,
  3357: 134413, 3404: 134304, 3662: 134003, 3663: 133748, 3664: 133748, 3665: 132835,
  3666: 133952, 3667: 133970, 3685: 132834, 3712: 134026, 3713: 646176, 3726: 134003,
  3727: 133974, 3728: 133970, 3729: 133748, 3730: 133970, 3731: 134027, 3818: 134193,
  3821: 134196, 4402: 134343, 4457: 133974, 4536: 133975, 4592: 133918, 4593: 133916,
  4594: 133890, 4603: 133887, 4655: 134007, 5051: 134359, 5095: 133913, 5465: 134321,
  5466: 136067, 5467: 133970, 5468: 133890, 5469: 133972, 5470: 133721, 5471: 134370,
  5472: 134024, 5473: 133952, 5474: 134016, 5476: 133891, 5477: 133748, 5478: 133748,
  5479: 133973, 5480: 134028, 5503: 134007, 5504: 134007, 5525: 134432, 5526: 134712,
  5527: 134431, 5637: 133725, 6038: 132386, 6289: 133918, 6290: 133893, 6291: 133894,
  6303: 133910, 6308: 133916, 6316: 134712, 6317: 133889, 6361: 133911, 6362: 133890,
  6522: 134299, 6657: 134302, 6887: 133887, 6888: 132834, 6889: 132832, 6890: 133969,
  7676: 132819, 7974: 134007, 8146: 134294, 8150: 133849, 8364: 133888, 8365: 133888,
  8766: 134712, 8838: 134199, 8957: 133908, 8959: 133908, 9061: 132621, 10284: 134058,
  10841: 132802, 11291: 135437, 12037: 134023, 12184: 134025, 12202: 133970, 12203: 134027,
  12204: 134026, 12205: 134007, 12206: 134007, 12207: 132834, 12208: 133970, 12209: 134003,
  12210: 134006, 12212: 132804, 12213: 134005, 12214: 132806, 12215: 132806, 12216: 134004,
  12217: 132804, 12218: 133948, 12223: 134360, 12224: 134002, 13465: 134215, 13754: 134301,
  13755: 133899, 13756: 133889, 13758: 133892, 13759: 133909, 13760: 133905, 13851: 134004,
  13888: 133900, 13889: 133906, 13890: 133890, 13893: 134300, 13927: 134301, 13928: 133899,
  13929: 133889, 13930: 133892, 13931: 132804, 13932: 133905, 13933: 132804, 13934: 134003,
  13935: 133906, 16766: 132804, 17194: 133644, 17196: 132797, 17197: 134018, 17198: 132791,
  17222: 134022, 18045: 134003, 18254: 134019, 18255: 134011, 20074: 134020, 20424: 134007,
  20452: 134020, 21023: 134021, 21024: 134026, 21071: 133906, 21072: 133906, 21153: 133907,
  21217: 133907, 232438: 133965, 238637: 134040, 238638: 134044, 238639: 133991, 238641: 237331,
  238642: 134019, 239016: 134389, 239017: 133210, 249796: 133996, 249865: 132802, 249866: 132802,
  249867: 132802, 249868: 132802, 249869: 132802, 249870: 132802, 249871: 132808, 249872: 4621577,
  249873: 4621583, 249874: 4621575, 249875: 4621586, 249876: 4621578, 250065: 237335, 250066: 350562,
  250067: 237329, 250068: 651567, 250069: 350563, 250070: 1387649, 250071: 350558, 250072: 134005,
  250073: 1387664, 250074: 134003, 250075: 237337, 250076: 350564, 250077: 1387662, 250078: 133748,
  250079: 134024, 250080: 651570, 250081: 133748, 251524: 237319, 251525: 237320, 263509: 651570,
  263512: 1508493, 267341: 133748, 272941: 135437, 274971: 461131, 274976: 133972, 279957: 2066011,
  279961: 7808148, 279974: 7808148, 279982: 629055, 286152: 133890,
};

export function iconURL(id) {
  const icon = icons[Number(id)];
  return icon ? `./assets/items/${icon}.png` : null;
}
