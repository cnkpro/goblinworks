import {randomUUID} from 'node:crypto';
import {hasStockConflict,canUseStock,sameStockMarket} from '../../public/factory/stock.js';
import {requireValue,whole} from './values.mjs';

function marketOf(c){return {region:c.region,realm:c.realm,ruleset:c.ruleset,faction:c.faction};}
function usableAt(doc,owner,location,at){
  const scope=doc.observations.find(s=>s.characterId===owner&&s.location===location);
  requireValue(!scope?.lastCompleteAt||at>scope.lastCompleteAt,'This location already has a newer observed count. Reconcile the order before recording this action.',409);
  // Keep old/partial game scans from reintroducing materials that were just consumed.
  const key=owner+':'+location;
  requireValue(!doc.stockConfirmedAt[key]||doc.stockConfirmedAt[key]<=at,'A later manual stock movement already exists in this location.',409);
  doc.stockConfirmedAt[key]=at;
}
function addHold(doc,order,inventoryId,characterId,quantity){
  let h=doc.reservations.find(r=>r.planId===order.id);
  if(!h){h={id:randomUUID(),planId:order.id,label:order.name,createdAt:order.createdAt,allocations:[]};doc.reservations.push(h);}
  const row=h.allocations.find(a=>a.inventoryId===inventoryId&&a.characterId===characterId);
  if(row)row.quantity=whole(row.quantity+quantity,'Held units');else h.allocations.push({inventoryId,characterId,quantity});
}
function consume(doc,order,inventoryId,receiver,quantity,at){
  const h=doc.reservations.find(r=>r.planId===order.id);
  const reserved=h?.allocations.find(a=>a.inventoryId===inventoryId&&a.characterId===receiver);
  const entry=doc.inventory.find(i=>i.id===inventoryId), character=doc.characters.find(c=>c.id===receiver);
  requireValue(entry && !hasStockConflict(entry,doc) && canUseStock(entry,character,doc) && reserved?.quantity>=quantity && entry.quantity>=quantity,
    'Held inputs are missing, unavailable or in conflict with a game scan.',409);
  usableAt(doc,entry.characterId,entry.location,at);
  entry.quantity-=quantity;entry.updatedAt=at;reserved.quantity-=quantity;
  if(!reserved.quantity)h.allocations.splice(h.allocations.indexOf(reserved),1);
  if(!h.allocations.length)doc.reservations.splice(doc.reservations.indexOf(h),1);
}
// Split parallel sources of one material deterministically across individual cooldown casts.
function consumedSources(op,before,after,runs){
  const totals=new Map(),seen=new Map(),used=[];
  for(const s of op.sources)totals.set(s.itemId,(totals.get(s.itemId)||0)+s.quantity);
  for(const s of op.sources){
    const offset=seen.get(s.itemId)||0,total=totals.get(s.itemId);
    requireValue(Number.isInteger(total/runs),'Material quantities cannot be split across actual casts.',409);
    const count=Math.max(0,Math.min(offset+s.quantity,after*(total/runs))-Math.max(offset,before*(total/runs)));
    if(count)used.push({...s,quantity:count});
    seen.set(s.itemId,offset+s.quantity);
  }
  return used;
}
export function recordStock(doc,order,op,actor,{at,actualQuantity,crafts,actualCash},catalog){
  const before=order.completions.filter(e=>e.operationId===op.id).reduce((a,e)=>a+e.crafts,0);
  const runs=op.type==='craft'?op.crafts:1;
  let binding; const costs=[];
  function accountFor(entry,quantity){
    if(op.type==='list')requireValue(entry?.binding==='unbound'&&[0,2,3].includes(catalog.items[op.itemId]?.binding),
      'The item and current catalog must both permit auction listing.',409);
    costs.push(Number.isSafeInteger(entry?.acquisitionUnitCopper)?entry.acquisitionUnitCopper*quantity:null);
  }
  for(const s of consumedSources(op,before,before+crafts,runs)){
    if(s.inventoryId){
      const entry=doc.inventory.find(i=>i.id===s.inventoryId);binding=entry?.binding;
      requireValue(entry?.itemId===s.itemId && entry.characterId===(op.type==='transfer'?op.fromCharacterId:actor.id),'Allocated stock no longer matches the specified material and owner.',409);
      accountFor(entry,s.quantity);
      consume(doc,order,s.inventoryId,actor.id,s.quantity,at);
    }else{
      let need=s.quantity;
      for(const row of order.outputs.filter(o=>o.operationId===s.operationId&&o.reserved)){
        const take=Math.min(need,row.reserved);
        const entry=doc.inventory.find(i=>i.id===row.inventoryId);
        const owner=doc.characters.find(c=>c.id===entry?.characterId);
        if(op.type==='transfer')requireValue(owner?.id===op.fromCharacterId&&canUseStock(entry,actor,doc,owner)&&
          [0,2,3].includes(catalog.items[s.itemId]?.binding),'This transfer is no longer compatible.',409);
        else requireValue(owner?.id===actor.id,'An upstream item is held by another character.',409);
        requireValue(entry.itemId===s.itemId,'Confirmed upstream stock changed item.',409);
        binding=entry.binding;accountFor(entry,take);
        consume(doc,order,row.inventoryId,owner.id,take,at);row.reserved-=take;need-=take;
        if(!need)break;
      }
      requireValue(!need,'Confirmed upstream production does not cover this operation.',409);
    }
  }
  const location=op.type==='list'?'auction':'bags';
  usableAt(doc,actor.id,location,at);
  // A craft produces a new item, so it cannot inherit binding from the last reagent.
  if(!['list','transfer'].includes(op.type)||!binding){
    const code=catalog.items[op.itemId]?.binding;
    binding=code===1?'soulbound':[0,2,3].includes(code)?'unbound':'unknown';
  }
  const here=doc.inventory.filter(e=>e.characterId===actor.id&&e.location===location&&e.itemId===op.itemId);
  const manuallyCounted=here.some(e=>e.source==='manual');
  let entry=here.find(e=>e.binding===binding);
  if(!entry){
    entry={id:randomUUID(),characterId:actor.id,itemId:op.itemId,quantity:0,market:marketOf(actor),source:manuallyCounted?'manual':'confirmed',
      binding,location,acquisitionUnitCopper:null,updatedAt:at,strategicReserve:0};doc.inventory.push(entry);
  }
  requireValue(sameStockMarket(entry.market,actor) && !hasStockConflict(entry,doc),'Reconcile changed or disputed stock before confirming.',409);
  const oldCost=!entry.quantity?0:entry.acquisitionUnitCopper==null?null:entry.acquisitionUnitCopper*entry.quantity;
  const completeCosts=[oldCost,actualCash,...costs];
  const total=completeCosts.every(Number.isSafeInteger)&&op.type!=='gather'?completeCosts.reduce((a,n)=>a+n,0):null;
  entry.quantity=whole(entry.quantity+actualQuantity,'Actual stock',2_147_483_647);entry.updatedAt=at;
  entry.acquisitionUnitCopper=Number.isSafeInteger(total)&&Number.isSafeInteger(total/entry.quantity)?total/entry.quantity:null;
  const downstream=order.original.operations.flatMap(x=>x.sources).filter(s=>s.operationId===op.id).reduce((a,s)=>a+s.quantity,0);
  const produced=order.outputs.filter(o=>o.operationId===op.id).reduce((a,row)=>a+row.quantity,0);
  const reserved=Math.min(actualQuantity,Math.max(0,downstream-produced));
  if(reserved)addHold(doc,order,entry.id,actor.id,reserved);
  order.outputs.push({operationId:op.id,inventoryId:entry.id,quantity:actualQuantity,reserved});
}
export function remainingInitial(order){
  const needs=new Map(),completed=new Map();
  for(const e of order.completions)completed.set(e.operationId,(completed.get(e.operationId)||0)+e.crafts);
  for(const op of order.original.operations){
    const done=completed.get(op.id)||0,runs=op.crafts||1;
    for(const s of consumedSources(op,done,runs,runs).filter(s=>s.inventoryId)){
      const key=s.inventoryId+'|'+op.characterId;
      if(!needs.has(key))needs.set(key,{inventoryId:s.inventoryId,characterId:op.characterId,quantity:0});
      needs.get(key).quantity+=s.quantity;
    }
  }
  return [...needs.values()];
}
