import {characterLabel} from './factory/eligibility.js';
import { iconURL } from './data.js';
import { icon } from './icons.js';
import {afterFee} from './production.js';
import {basisLabel, snapshotLabel} from './provenance.js';

const symbols = {
  book: '<path d="M3 4.5c2.8-.9 6-.4 9 1.4 3-1.8 6.2-2.3 9-1.4v14c-2.8-.9-6-.4-9 1.4-3-1.8-6.2-2.3-9-1.4z"/><path d="M12 6v14"/>',
  bookmark: '<path d="M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5v16L12 17l-5.5 3.5z"/>',
  pot: '<path d="M3 11h18M5 11l1.5 7.5h11L19 11M8 7c-1-2 2-2.5 1-4m4 5c-1-2 2-2.5 1-4"/>',
  chart: '<path d="M4 20h17M6 17v-4m5 4V9m5 8v-6M3 10l5-4 4 1 7-5"/>',
};
const svg = key => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[key]}</svg>`;
const escapeText = text => String(text ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const number = new Intl.NumberFormat('en');
const num = n => Number.isFinite(n) ? number.format(n) : '—';

export function coins(amount, signed = false) {
  if (!Number.isFinite(amount)) return '<span class="rd-missing" aria-label="Unavailable">—</span>';
  const total = Math.round(Math.abs(amount));
  const parts = [[Math.floor(total / 10000), 'g'], [Math.floor(total / 100) % 100, 's'], [total % 100, 'c']]
    .filter(([value]) => value > 0);
  if (!parts.length) parts.push([0, 'c']);
  const prefix = amount < 0 ? '−' : signed && amount > 0 ? '+' : '';
  return `<span class="rd-money">${prefix}${parts.map(([value, unit]) =>
    `<span class="rd-denom">${num(value)}<small>${unit}</small></span>`).join(' ')}</span>`;
}

export function picture(id, catalog, className = 'rd-pic', profession = '') {
  const local = iconURL(id);
  const remote = catalog?.items?.[id]?.icon;
  const url = local || (typeof remote === 'string' && remote.startsWith('https://render.worldofwarcraft.com/') ? remote : null);
  return `<span class="${className}">${icon(profession==='Cooking'?'pot':'hammer')}${url ? `<img alt="" loading="lazy" decoding="async" src="${escapeText(url)}">` : ''}</span>`;
}

export function figures(row, basis) {
  if (row.price_basis || row.sell_at === basis) return {unit:row.sell_unit_copper, gross:row.gross_sale_copper, fee:row.ah_fee_copper, profit:row.profit_copper};
  const totalCost = row.crafting_total_copper;
  if (basis === 'ask') {
    const unit = row.lowest_output_ask_copper;
    const sale = afterFee(unit,row.units_made,row.ah_cut_pct);
    const gross = sale?.gross ?? null, fee = sale?.fee ?? null;
    const profit = sale && Number.isSafeInteger(totalCost) ? sale.net-totalCost : null;
    return { unit, gross, fee, profit };
  }
  if (row.sell_at === 'recent') return {unit:row.sell_unit_copper, gross:row.gross_sale_copper, fee:row.ah_fee_copper, profit:row.profit_copper};
  return {unit:null, gross:null, fee:null, profit:null};
}

function ingredient(entry, catalog) {
  const parsed = /^(\d+)x (.+?) \[(\d+)\](?: = (.+?) \((\d+)c\))?$/.exec(entry);
  if (!parsed) return `<li class="rd-ingredient rd-raw">${escapeText(entry)}</li>`;
  const [, count, name, id, fills, total] = parsed;
  const prices = (fills || '').split(' + ').map(part => {
    const fill = /^(\d+)@(\d+)c$/.exec(part);
    return fill ? `${num(Number(fill[1]))} × ${coins(Number(fill[2]))}` : escapeText(part);
  }).filter(Boolean).join(' + ');
  return `<li class="rd-ingredient">${picture(Number(id), catalog)}
    <div><span class="rd-ingredient-name">${escapeText(name)}</span>
    <div class="rd-lot">${prices || `${num(Number(count))} required`}</div></div>
    <div class="rd-ingredient-total">${coins(total === undefined ? null : Number(total))}</div></li>`;
}

function pricingNotes(row, basis, priced) {
  if (priced) return '';
  const notes = (row.pricing_notes || '').split(' | ').filter(Boolean);
  if (basis === 'recent' && row.sell_at !== 'recent') notes.push('This report contains asking prices only.');
  const relevant = !row.price_basis && basis === 'ask' ? notes.filter(note => !/24h|sales (feed|snapshot)/i.test(note)) : notes;
  if (!relevant.length) relevant.push('This snapshot has incomplete pricing for the selected batch.');
  return `<ul class="rd-notes">${relevant.map(note => `<li>${escapeText(note)}</li>`).join('')}</ul>`;
}

function elapsed(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds>=3600) return num(seconds/3600)+' h';
  if (seconds>=60) return num(seconds/60)+' min';
  return num(seconds)+' s';
}

function line(label, value, sub = '') {
  return `<div class="rd-line"><dt>${label}${sub ? `<small>${sub}</small>` : ''}</dt><dd>${value}</dd></div>`;
}

function factoryDetail(characters,recipe) {
  if (!characters) return '';
  const count=characters.filter(({result})=>result.eligible===true).length;
  const known=characters.filter(({result})=>result.learned===true).length;
  const rows=characters.map(({character,result})=>{
    const profession=character.professions.find(p=>p.name===recipe.profession);
    const skill=profession ? recipe.profession+' '+(profession.skill??'?')+' / '+(profession.maxSkill??'?') : '';
    const status=result.eligible===true?'Eligible on recorded requirements':result.learned===true?'Learned':result.learned===false?'Not learned':'Ownership unknown';
    return '<li><strong>'+escapeText(characterLabel(character))+'</strong><p>'+escapeText([status,skill].filter(Boolean).join(' · '))+'</p>'+
      [result.permanent.length?'Unlocks · '+result.permanent.join(' '):'',result.temporary.length?'Production · '+result.temporary.join(' '):''].filter(Boolean).map(reason=>'<p>'+escapeText(reason)+'</p>').join('')+'</li>';
  }).join('');
  const warnings=[...new Set(characters.flatMap(({result})=>result.warnings))];
  return '<details class="rd-market rd-factory"><summary>My factory · '+known+' learned · '+count+' eligible</summary>'+
    (rows?'<ul class="rd-owners">'+rows+'</ul>':'<p class="rd-footnote">No active characters in this auction house. Add a profile in My Factory.</p>')+
    warnings.map(w=>'<p class="rd-footnote">'+escapeText(w)+'</p>').join('')+'</details>';
}
export function renderDetail(container, row, {saved = false, onToggle, basis = 'recent', catalog, recipe, onAdd, onTime, onOverhead, timingOverride, pending, limitedDepth, imported, characters} = {}) {
  const restore = container.contains(document.activeElement) && document.activeElement.matches('.rd-bookmark');
  const sameRecipe = container.dataset.rdKey === row?.key;
  const activityOpen = sameRecipe && container.querySelector('.rd-market:not(.rd-timing):not(.rd-factory)')?.open;
  const factoryOpen = sameRecipe && container.querySelector('.rd-factory')?.open;
  const assigned = sameRecipe && container.querySelector('.rd-assignee')?.value;
  const timingOpen = sameRecipe && container.querySelector('.rd-timing')?.open;
  const active=sameRecipe && container.contains(document.activeElement)?document.activeElement:null;
  const draftClass=['rd-extra','rd-seconds','rd-assignee'].find(cls=>active?.classList.contains(cls));
  const draftValue=active?.value;
  container.dataset.rdKey = row?.key ?? '';
  if (!row) {
    container.innerHTML = `<section class="rd-panel"><div class="rd-eyebrow">${svg('book')} Recipe details</div><p class="rd-empty">Select a recipe to see its costs and estimated profit.</p></section>`;
    return;
  }
  const {unit, gross, fee, profit} = figures(row, basis);
  const tone = profit > 0 ? 'gain' : profit < 0 ? 'loss' : 'neutral';
  const roi = Number.isFinite(profit) && row.crafting_total_copper > 0 ? 100 * profit / row.crafting_total_copper : null;
  const ingredients = (row.ingredient_purchases || '').split(' | ').filter(Boolean);
  const extra = Number.isFinite(row.crafts) && Number.isFinite(row.extra_cost_per_craft_copper) ? row.crafts * row.extra_cost_per_craft_copper : null;
  const negative = amount => Number.isFinite(amount) ? -amount : null;
  const crafts = `${num(row.crafts)} ${row.crafts === 1 ? 'craft' : 'crafts'}`;
  const batch = `${crafts} · ${num(row.units_made)} ${row.units_made === 1 ? 'unit' : 'units'}`;
  const label = saved ? 'Remove from favorites' : 'Add to favorites';
  const model = basisLabel(basis);
  const snapshot = snapshotLabel(row.snapshot_utc,{pending,limited:limitedDepth,imported});
  const costEvidence = !Number.isSafeInteger(row.ingredients_copper) ? 'Ingredient prices incomplete' :
    imported ? 'Ingredient costs from the report' : 'Verified ingredient listing prices';
  const means = Number.isFinite(unit) ? `${num(row.units_made)} × ${coins(unit)}` : '';
  container.innerHTML = `<section class="rd-panel" aria-label="Recipe details">
    <div class="rd-heading"><div class="rd-eyebrow">${svg('book')} Recipe details</div>
    <button class="rd-bookmark" type="button" aria-label="${label}" aria-pressed="${saved}" title="${label}">${icon('star')}</button></div>
    <div class="rd-identity">${picture(row.output_item_id,catalog,'rd-pic',row.profession)}<div><h3>${escapeText(row.recipe)}</h3>
    <p>${[row.profession,row.region,row.ruleset,row.house].filter(Boolean).map(escapeText).join(' · ')}</p></div></div>
    ${row.output_item && row.output_item !== row.recipe ? `<p class="rd-output">Produces ${escapeText(row.output_item)}</p>` : ''}
    <p class="rd-data-note">${escapeText(snapshot)} · ${model}</p>
    <div class="rd-profit rd-${tone}">
      <div class="rd-profit-line"><span>Estimated profit</span>${Number.isFinite(roi) ? `<span class="rd-roi">${roi > 0 ? '+' : ''}${roi.toLocaleString('en', {maximumFractionDigits:1})}% ROI</span>` : ''}</div>
      <strong>${Number.isFinite(profit) ? coins(profit, true) : 'Unpriced'}</strong>
      <div class="rd-batch">${batch}${row.yield_variable ? ' · minimum yield' : ''}</div>
    </div>
    ${factoryDetail(characters,recipe)}
    ${characters && (assigned || characters.some(({result})=>result.eligible===true))?`<label class="rd-time">Assign craft to<select class="rd-assignee"><option value="">Unassigned</option>${assigned&&!characters.some(({character,result})=>character.id===assigned && result.eligible===true)?'<option disabled selected value="'+escapeText(assigned)+'">Previous assignment unavailable</option>':''}${characters.filter(({result})=>result.eligible===true).map(({character})=>'<option value="'+escapeText(character.id)+'" '+(character.id===assigned?'selected':'')+'>'+escapeText(characterLabel(character))+'</option>').join('')}</select></label>`:''}
    ${onAdd?`<button class="rd-add" type="button">${icon('plus')} Add to production plan</button>`:''}
    <div class="rd-section"><h4>Cost breakdown</h4>
    <dl class="rd-lines">${line('Estimated gross sale', coins(gross), means)}
    ${line(`Auction fee <span class="rd-fraction">(${num(row.ah_cut_pct)}%)</span>`, coins(negative(fee)))}
    ${line('Crafting cost', coins(negative(row.crafting_total_copper)), costEvidence + (extra > 0 ? ` · Includes ${coins(extra)} extra cost` : ''))}</dl>
    ${onOverhead?`<label class="rd-time rd-overhead">Extra cost per craft <span class="rd-copper"><input class="rd-extra" type="number" step="1" min="0" max="1000000000" inputmode="numeric" aria-label="Extra cost per craft in copper" value="${row.extra_cost_per_craft_copper||0}">c</span></label>`:''}
    ${pricingNotes(row, basis, Number.isFinite(profit))}</div>
    <div class="rd-section"><h4>Ingredients</h4>
    ${ingredients.length ? `<ul class="rd-ingredients">${ingredients.map(entry=>ingredient(entry,catalog)).join('')}</ul>` : '<p class="rd-footnote">Ingredient prices unavailable for this snapshot.</p>'}</div>
    ${onTime ? `<details class="rd-market rd-timing"${timingOpen ? ' open' : ''}><summary>${icon('clock')} Production speed</summary>
      <dl class="rd-lines">${line('Profit per hour',coins(row.profit_per_hour_copper,true),'Includes repeat-craft cooldowns')}
      ${row.cooldown_seconds>0 ? line('Active crafting profit/hour',coins(row.active_profit_per_hour_copper,true)) + line('Cooldown',elapsed(row.cooldown_seconds)) : ''}
      ${line('Active batch time',elapsed(row.crafting_seconds))}</dl>
      <label class="rd-time">Seconds per craft<input class="rd-seconds" type="number" step="any" min="0.001" max="86400" placeholder="${Number.isFinite(recipe?.seconds_per_craft)?recipe.seconds_per_craft:'Enter time'}" value="${escapeText(timingOverride)}"></label>
      <p class="rd-footnote">${Number.isFinite(recipe?.seconds_per_craft) ? 'Client cast time · '+num(recipe.seconds_per_craft)+' s. Clear your override to use this value.' : 'Enter a measured time to calculate gold per hour.'}</p>
    </details>` : ''}
    <details class="rd-market"${activityOpen ? ' open' : ''}><summary>${svg('chart')} Market activity</summary>
      <dl class="rd-lines">${line('Sale estimate basis', model)}${line('Lowest asking price', coins(row.lowest_output_ask_copper))}
      ${line('Units listed', num(row.output_listed_units))}${line('Inferred sales (24h)', num(row.inferred_units_sold_24h))}
      ${line('Inferred mean price (24h)', coins(row.inferred_mean_sale_copper))}</dl>
    </details>
  </section>`;
  if(factoryOpen && container.querySelector('.rd-factory')) container.querySelector('.rd-factory').open=true;
  const toggle = container.querySelector('.rd-bookmark');
  toggle.addEventListener('click', () => onToggle?.(row));
  container.querySelector('.rd-add')?.addEventListener('click',()=>onAdd?.(container.querySelector('.rd-assignee')?.value||''));
  const overhead=container.querySelector('.rd-extra');
  overhead?.addEventListener('change',()=>{
    if (!overhead.validity.valid) {overhead.reportValidity();return;}
    onOverhead?.(Number(overhead.value));
  });
  const seconds=container.querySelector('.rd-seconds');
  seconds?.addEventListener('change',()=>{
    if (!seconds.validity.valid) {seconds.reportValidity();return;}
    onTime?.(seconds.value===''?null:Number(seconds.value));
  });
  if (draftClass) {
    const field=container.querySelector('.'+draftClass);
    if(field){field.value=draftValue;field.focus({preventScroll:true});}
  }
  if (restore) toggle.focus({preventScroll:true});
}
