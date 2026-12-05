// Market quotes are integer copper amounts from a single matched house snapshot.
const positive = value => Number.isSafeInteger(value) && value > 0;
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const houseInfo = new Map([
  [110, ['PvP', 'Alliance']], [113, ['PvP', 'Horde']], [116, ['PvP', 'Blackwater']],
  [111, ['PvE', 'Alliance']], [114, ['PvE', 'Horde']], [117, ['PvE', 'Blackwater']],
  [119, ['RP', 'Alliance']], [120, ['RP', 'Horde']], [121, ['RP', 'Blackwater']],
  [123, ['RP-PvP', 'Alliance']], [124, ['RP-PvP', 'Horde']], [125, ['RP-PvP', 'Blackwater']],
]);

function missing(reason) {
  return {cost: null, knownCost: 0, reason, fills: [], purchased: 0};
}

/** Price the visible fills. Only a fully covered purchase receives a total cost. */
export function ingredientQuote(itemId, quantity, market, binding = null) {
  if (!nonnegative(quantity)) return missing('Invalid required quantity');
  if (quantity === 0) return {cost: 0, knownCost: 0, reason: '', fills: [], purchased: 0};
  if (bindingNote(binding)) return missing('Bound material cannot be purchased at auction');
  const item = market?.items?.[itemId];
  if (!item || !positive(item.listed)) return missing('No listing');
  if (!['i', 'c'].includes(item.kind) || !Array.isArray(item.lots)) return missing('Missing auction depth');

  const target = Math.min(quantity, item.listed);
  let remaining = target, cost = 0, lastPrice = 0;
  let indivisible = false;
  const fills = [];
  for (const lot of item.lots) {
    if (!Array.isArray(lot) || lot.length !== 2) return missing('Invalid auction lot');
    const [price, available] = lot;
    if (!positive(price) || !positive(available) || price < lastPrice) return missing('Invalid auction lot');
    lastPrice = price;
    // QMP publishes integer unit prices, not the original whole-stack buyout.
    // Multiplying a rounded unit quote by the stack size could understate spend.
    if (item.kind === 'i' && available !== 1) {
      indivisible = true;
      continue;
    }
    const take = Math.min(available, remaining);
    cost += price * take;
    if (!Number.isSafeInteger(cost)) return missing('Purchase amount exceeds supported range');
    const previous = fills.at(-1);
    if (previous?.price === price) previous.quantity += take;
    else fills.push({price, quantity: take});
    remaining -= take;
    if (remaining === 0) break;
  }
  const purchased = target - remaining;
  let reason = '';
  if (quantity > item.listed) reason = `Need ${quantity}, only ${item.listed} listed`;
  else if (purchased < quantity) reason = indivisible
    ? 'Whole-stack buyout unavailable for indivisible auction'
    : `Visible prices cover ${purchased} of ${quantity} required units`;
  return {cost: purchased === quantity ? cost : null, knownCost: cost, reason, fills, purchased};
}

function bindingNote(binding) {
  if (binding === 1) return 'Binds on pickup and cannot be sold at auction';
  if (binding != null && ![0, 2, 3].includes(binding)) return 'Bound item cannot be sold at auction';
  return '';
}

export function afterFee(unit, units, cut) {
  if (!positive(unit) || !positive(units) || !nonnegative(cut) || cut > 100) return null;
  const gross = unit * units;
  if (!Number.isSafeInteger(gross)) return null;
  // Split the division to keep the fee calculation exact even for large safe integers.
  const fee = Math.trunc(gross / 100) * cut + Math.trunc((gross % 100) * cut / 100);
  return {gross, fee, net: gross - fee};
}

/** Estimate one external auction posting. Disappearing listings provide inferred demand. */
export function saleQuote(itemId, units, catalog, market, basis = 'recent') {
  const item = market?.items?.[itemId], output = catalog.items[itemId];
  const house = houseInfo.get(market?.house_id)?.[1];
  const cut = house ? (house === 'Blackwater' ? 15 : 5) : null;
  const ask = positive(item?.lowest) && positive(item?.listed) ? item.lowest : null;
  const volumeValid = nonnegative(item?.sold) && nonnegative(item?.value) &&
    (item.sold === 0 ? item.value === 0 : item.value >= item.sold);
  const inferredSold = volumeValid ? item.sold : null;
  const inferredMean = inferredSold > 0 ? Math.floor(item.value / inferredSold) : null;
  const result = {unit:null,gross:null,fee:null,net:null,reason:'',ask,cut,inferredSold,inferredMean};
  if (!positive(units)) result.reason = 'External sale quantity unavailable';
  else if (!output) result.reason = 'Output item information unavailable';
  else if (bindingNote(output.binding)) result.reason = bindingNote(output.binding);
  else if (!market?.snapshot_utc) result.reason = 'Market snapshot unavailable';
  else if (cut === null) result.reason = 'Unknown auction house fee';
  else if (ask === null) result.reason = output.name + ': no output listing';
  else if (basis === 'recent' && inferredMean === null) result.reason = 'No usable inferred sales in 24h';
  else if (basis === 'recent' && inferredSold < units) result.reason = `24h inferred sales ${inferredSold} below planned output ${units}`;
  else if (basis !== 'ask' && basis !== 'recent') result.reason = 'Unknown sale price basis';
  else {
    const unit = basis === 'ask' ? ask : Math.min(ask, inferredMean);
    const amounts = afterFee(unit, units, cut);
    if (amounts) Object.assign(result, amounts, {unit});
    else result.reason = 'Sale amount exceeds supported range';
  }
  return result;
}

/** Calculate one recipe using asking prices or asking prices capped by 24-hour inferred sales. */
export function priceRecipe(recipe, catalog, market, {
  crafts = 1, basis = 'recent', secondsPerCraft, extraCostPerCraft = 0,
} = {}) {
  const marketId = market?.house_id ?? null;
  const [ruleset, house] = houseInfo.get(marketId) ?? [null, null];
  const cut = house === null ? null : house === 'Blackwater' ? 15 : 5;
  const region = market?.region ?? null;
  const output = catalog.items[recipe.output_id];
  const requestedUnits = recipe.quantity * crafts;
  const units = positive(recipe.quantity) && positive(crafts) && positive(requestedUnits) ? requestedUnits : null;
  const rawTime = secondsPerCraft ?? recipe.seconds_per_craft;
  const seconds = Number.isFinite(rawTime) && rawTime > 0 ? rawTime : null;
  const cooldown = Number.isFinite(recipe.cooldown_seconds) && recipe.cooldown_seconds >= 0 ? recipe.cooldown_seconds : null;
  const craftingSeconds = seconds !== null && positive(crafts) ? seconds * crafts : null;
  const row = {
    key: `${region}|${marketId}|${recipe.id}`, recipe_id: recipe.id, profession: recipe.profession,
    recipe_spell_id: recipe.spell_id, recipe: recipe.name, recipe_build: catalog.build, category: recipe.category,
    output_item: output?.name ?? null, output_item_id: recipe.output_id, region, ruleset, house, house_id: marketId,
    snapshot_utc: market?.snapshot_utc ?? null, crafts, units_made: units, yield_per_craft: recipe.quantity,
    yield_variable: recipe.yield_variable === true, sell_at: basis, price_basis: basis, ah_cut_pct: cut,
    extra_cost_per_craft_copper: nonnegative(extraCostPerCraft) ? extraCostPerCraft : null,
    status: 'unpriced', pricing_notes: '', ingredient_purchases: '', ingredients_copper: null,
    crafting_total_copper: null, lowest_output_ask_copper: null, output_listed_units: null,
    sell_unit_copper: null, inferred_units_sold_24h: null, inferred_mean_sale_copper: null,
    gross_sale_copper: null, ah_fee_copper: null, net_proceeds_copper: null, profit_copper: null,
    profit_gold: null, roi_pct: null, profit_at_ask_copper: null, seconds_per_craft: seconds,
    cooldown_seconds: cooldown, crafting_seconds: craftingSeconds, profit_per_hour_copper: null,
    active_profit_per_hour_copper: null, gold_per_hour: null,
  };
  const notes = [];
  if (!recipe.output_id) notes.push('Direct service with no auctionable item output');
  else if (!output) notes.push('Output item information unavailable');
  const bound = bindingNote(output?.binding);
  if (bound) notes.push(bound);
  if (recipe.output_id && !positive(recipe.quantity)) notes.push('Output yield unavailable');
  if (!positive(crafts)) notes.push('Craft quantity must be a positive whole number');
  if (cut === null) notes.push('Unknown auction house fee');
  if (!nonnegative(extraCostPerCraft)) notes.push('Invalid extra cost per craft');
  if (!market?.items || !market.snapshot_utc) {
    notes.push(market?.reason || 'Awaiting a matched auction price and sales snapshot');
    row.status = 'market_unavailable';
  }

  let total = 0, allMaterialsPriced = Array.isArray(recipe.materials) && recipe.materials.length > 0 && positive(crafts);
  if (!recipe.materials?.length) notes.push('Required materials unavailable');
  const purchases = [];
  for (const m of recipe.materials || []) {
    const name = catalog.items[m.item]?.name ?? `Item ${m.item}`;
    const need = m.count * crafts;
    const label = `${need}x ${name} [${m.item}]`;
    let quote = missing('Missing required material amount');
    if (positive(m.count) && positive(crafts)) {
      quote = ingredientQuote(m.item, need, market, catalog.items[m.item]?.binding);
    }
    if (quote.cost === null || row.status === 'market_unavailable') {
      allMaterialsPriced = false;
      purchases.push(label);
      if (row.status !== 'market_unavailable') notes.push(`${name}: ${quote.reason}`);
    } else {
      total += quote.cost;
      const fills = quote.fills.map(f => `${f.quantity}@${f.price}c`).join(' + ');
      purchases.push(`${label} = ${fills} (${quote.cost}c)`);
    }
  }
  row.ingredient_purchases = purchases.join(' | ');
  if (allMaterialsPriced && nonnegative(total)) {
    row.ingredients_copper = total;
    const withExtra = total + extraCostPerCraft * crafts;
    if (nonnegative(extraCostPerCraft) && nonnegative(withExtra)) row.crafting_total_copper = withExtra;
  }
  if (row.status === 'market_unavailable' || !output || bound || units === null) {
    row.pricing_notes = notes.join(' | ');
    return row;
  }

  const sale = saleQuote(recipe.output_id,units,catalog,market,basis);
  row.lowest_output_ask_copper = sale.ask;
  row.output_listed_units = sale.ask !== null ? market.items[recipe.output_id].listed : null;
  row.inferred_units_sold_24h = sale.inferredSold;
  row.inferred_mean_sale_copper = sale.inferredMean;
  const ask = afterFee(sale.ask, units, cut);
  if (ask && row.crafting_total_copper !== null) row.profit_at_ask_copper = ask.net - row.crafting_total_copper;
  if (sale.reason) notes.push(sale.reason);
  if (sale.net !== null) {
    row.sell_unit_copper = sale.unit;
    row.gross_sale_copper = sale.gross;
    row.ah_fee_copper = sale.fee;
    row.net_proceeds_copper = sale.net;
    if (row.crafting_total_copper !== null) {
      const profit = sale.net - row.crafting_total_copper;
      row.status = profit > 0 ? 'profitable' : profit < 0 ? 'loss' : 'break_even';
      row.profit_copper = profit;
      row.profit_gold = profit / 10000;
      row.roi_pct = row.crafting_total_copper > 0 ? 100 * profit / row.crafting_total_copper : null;
      if (craftingSeconds > 0) {
        row.active_profit_per_hour_copper = profit * 3600 / craftingSeconds;
        if (cooldown !== null) {
          row.profit_per_hour_copper = profit * 3600 / (craftingSeconds + crafts * cooldown);
          row.gold_per_hour = row.profit_per_hour_copper / 10000;
        }
      }
    }
  }
  row.pricing_notes = notes.join(' | ');
  return row;
}
