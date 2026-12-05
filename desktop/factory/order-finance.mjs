import {saleQuote} from '../../public/production.js';
import {auctionQuote,financialSummary,vendorOffer} from '../../public/factory/manufacturing/costing.js';
import {product,sum} from '../../public/factory/manufacturing/graph.js';
import {requireValue,whole} from './values.mjs';

export const openOrder=o=>['approved','paused'].includes(o.status);
export function pricedBasket(result,overheads,catalog,market){
  const purchased=new Map(),prices={};
  for(const op of result.operations){
    if(op.type==='craft'){prices[op.id]=product(overheads[op.recipeId]??0,op.crafts);continue;}
    if(op.type!=='purchase'){prices[op.id]=0;continue;}
    const key=op.method+':'+op.itemId, old=purchased.get(key)??{units:0,cost:0};
    const units=old.units+op.quantity;
    const cost=op.method==='vendor'?product(units,vendorOffer(catalog,op.itemId)?.unitCopper):auctionQuote(catalog,market,op.itemId,units).cost;
    prices[op.id]=cost==null||old.cost==null?null:cost-old.cost;
    purchased.set(key,{units,cost});
  }
  return prices;
}

export function remainingCash(order){
  const payers=new Map(), completed=new Map();
  for(const e of order.completions)completed.set(e.operationId,(completed.get(e.operationId)||0)+e.crafts);
  for(const op of order.original.operations){
    const total=order.stepCosts[op.id],runs=op.type==='craft'?op.crafts:1;
    const done=completed.get(op.id)||0;
    const remaining=op.type==='craft'?product(total/runs,runs-done):done?0:total;
    requireValue(remaining!=null,'Invalid remaining capital.');
    if(remaining>0)payers.set(op.characterId,whole((payers.get(op.characterId)||0)+remaining,'Committed capital'));
  }
  return [...payers].map(([characterId,amount])=>({characterId,amount}));
}
export function checkCapital(doc,order){
  for(const {characterId,amount} of order.commitments){
    const character=doc.characters.find(c=>c.id===characterId && !c.archived);
    const others=sum(doc.orders.filter(o=>openOrder(o)&&o.id!==order.id).flatMap(o=>o.commitments.filter(c=>c.characterId===characterId).map(c=>c.amount)));
    requireValue(others!==null && character?.goldCopper!=null && amount<=character.goldCopper-doc.operationsSettings.protectedCopper-others,
      'Insufficient confirmed gold for '+(character?.name||'the assigned character')+' after protected and committed capital.',409);
  }
}
export function repriceBasket(order,catalog,book){
  const result=structuredClone(order.original);
  const prices=pricedBasket(result,order.overheads,catalog,book);
  result.market.snapshot=book.snapshot_utc;
  const oldSaleWarnings=new Set(result.sales.filter(s=>s.net===null).map(s=>s.reason));
  result.warnings=result.warnings.filter(w=>!oldSaleWarnings.has(w));
  for(const row of result.shopping){
    const steps=result.operations.filter(op=>op.type==='purchase'&&op.itemId===row.itemId&&op.method===row.method);
    for(const op of steps)op.estimatedCash=prices[op.id];
    row.cost=sum(steps.map(op=>prices[op.id]));
    if(row.method==='auction'){
      const q=auctionQuote(catalog,book,row.itemId,row.quantity);row.reason=q.reason||'Repriced against current auction depth.';row.covered=q.purchased;
    }
    if(row.cost===null){
      const reason=(catalog.items[row.itemId]?.name||'Item '+row.itemId)+': '+(row.reason||'Quote unavailable.');
      result.blockers.push(reason);for(const op of steps)op.blockers.push(reason);
    }
  }
  result.sales=result.sales.map(({itemId,quantity})=>({itemId,quantity,...saleQuote(itemId,quantity,catalog,book,order.market.basis)}));
  result.warnings=[...new Set([...result.warnings,...result.sales.filter(s=>s.net===null).map(s=>s.reason)])];
  result.financials=financialSummary({catalog,market:book,basis:order.market.basis,shopping:result.shopping,consumed:order.inputStock,sales:result.sales,
    overheads:result.operations.filter(op=>op.type==='craft').map(op=>prices[op.id]),incomplete:result.operations.some(op=>['wait','gather'].includes(op.type))});
  return result;
}
