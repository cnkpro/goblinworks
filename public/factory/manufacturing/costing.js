import {ingredientQuote,saleQuote} from '../../production.js';
import {product,sum,tradeable,whole} from './graph.js';

export function auctionQuote(catalog,market,itemId,quantity) {
  if(!tradeable(catalog.items[itemId]))return {cost:null,purchased:0,knownCost:0,reason:'Auction eligibility is unknown or restricted.'};
  return ingredientQuote(itemId,quantity,market?.snapshot_utc?market:null,catalog.items[itemId].binding);
}
export function vendorOffer(catalog,itemId) {
  const offer=catalog.vendors?.[itemId];
  return offer && whole(offer.unitCopper) && offer.source ? offer : null;
}
export function replacementCost(catalog,market,id,qty) {
  const prices=[auctionQuote(catalog,market,id,qty).cost,product(vendorOffer(catalog,id)?.unitCopper,qty)].filter(Number.isSafeInteger);
  return prices.length?Math.min(...prices):null;
}

export function financialSummary({catalog,market,basis,shopping,consumed,sales,overheads,incomplete}) {
  const held=new Map(), replacements=new Map(), historical=[];
  let unknownOpportunity=false;
  for(const {entry,quantity} of consumed){
    historical.push(product(entry.acquisitionUnitCopper,quantity));
    const id=entry.itemId;
    replacements.set(id,(replacements.get(id)||0)+quantity);
    if(entry.binding==='unbound'&&tradeable(catalog.items[id]))held.set(id,(held.get(id)||0)+quantity);
    else if(!['soulbound','account-bound'].includes(entry.binding) && catalog.items[id]?.binding!==1)unknownOpportunity=true;
  }
  const overhead=sum(overheads);
  const cash=incomplete?null:sum([overhead,...shopping.map(r=>r.cost)]);
  const opportunity=unknownOpportunity?null:sum([...held].map(([id,q])=>saleQuote(id,q,catalog,market,basis).net));
  // Replacement counts terminal inputs once. No produced intermediate is bought again.
  for(const row of shopping)replacements.set(row.itemId,(replacements.get(row.itemId)||0)+row.quantity);
  const replacement=incomplete?null:sum([...replacements].map(([id,q])=>replacementCost(catalog,market,id,q)));
  const economicCost=sum([cash,opportunity]),revenue=sum(sales.map(s=>s.net));
  const profit=Number.isSafeInteger(economicCost)?sum([revenue,-economicCost]):null;
  return {cash,historical:sum(historical),replacement,opportunity,economicCost,revenue,profit,incremental:profit,overhead};
}
