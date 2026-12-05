import {randomUUID} from 'node:crypto';
import {canUseStock,hasStockConflict,sameStockMarket} from '../../public/factory/stock.js';
import {fields,id,instant,list,oneOf,optional,requireValue,text,unique,whole} from './values.mjs';

const locations=['bags','bank','auction','mail','warehouse'];
const bindings=['unbound','soulbound','account-bound','unknown'];
const quantityLimit=2147483647;
const count=(n,label)=>whole(n,label,quantityLimit);
const positive=(n,label)=>{
  requireValue(count(n,label)>0,label+' must be at least one.');
  return n;
};
const marketKeys=['region','realm','ruleset','faction'];
const marketOf=c=>Object.fromEntries(marketKeys.map(key=>[key,c[key]]));
const editableStock=['characterId','itemId','quantity','location','binding','acquisitionUnitCopper','strategicReserve'];

function inventoryRow(row,owners) {
  fields(row,['id',...editableStock,'source','market','updatedAt'],'Inventory');
  const owner=owners.get(id(row.characterId,'Stock owner'));
  requireValue(owner,'Inventory owner no longer exists.',409);
  fields(row.market,marketKeys,'Inventory market');
  for(const key of marketKeys)text(row.market[key],'Inventory market '+key);
  requireValue(sameStockMarket(row.market,owner),'Inventory belongs to a different market. Release or remove stock before moving a character.',409);
  const quantity=count(row.quantity,'Stock quantity'), strategicReserve=count(row.strategicReserve??0,'Strategic reserve');
  requireValue(strategicReserve<=quantity,'Strategic reserve exceeds the recorded quantity.',409);
  return {id:id(row.id,'Inventory ID'),characterId:owner.id,itemId:positive(row.itemId,'Item ID'),quantity,
    location:oneOf(row.location,locations,'storage location'),binding:oneOf(row.binding,bindings,'binding status'),
    acquisitionUnitCopper:optional(row.acquisitionUnitCopper,n=>whole(n,'Acquisition unit cost')),
    strategicReserve,market:marketOf(owner),source:oneOf(row.source,['manual','addon','confirmed'],'stock source'),updatedAt:instant(row.updatedAt,'Inventory update')};
}

function observation(row,owners) {
  fields(row,['characterId','location','observedAt','complete','conflictAt','lastCompleteAt'],'Inventory observation');
  requireValue(owners.has(id(row.characterId,'Observed character')),'Observed character no longer exists.',409);
  requireValue(typeof row.complete==='boolean','Observation completeness must be true or false.');
  const observedAt=instant(row.observedAt,'Observation time');
  const lastCompleteAt=row.lastCompleteAt==null?(row.complete?observedAt:null):instant(row.lastCompleteAt,'Last complete inventory count');
  requireValue(lastCompleteAt==null || lastCompleteAt<=observedAt,'Inventory count is newer than its last observation.');
  return {characterId:row.characterId,location:oneOf(row.location,locations,'observed location'),observedAt,
    complete:row.complete,lastCompleteAt,conflictAt:optional(row.conflictAt,n=>instant(n,'Observed stock shortage'))};
}

function reservation(plan,doc,owners,entries,used) {
  fields(plan,['id','planId','label','createdAt','allocations'],'Reservation');
  const allocations=list(plan.allocations,'Allocations',10000);
  requireValue(allocations.length>0,'A reservation needs at least one stock allocation.');
  let market;
  const result=allocations.map(row=>{
    fields(row,['inventoryId','characterId','quantity'],'Allocation');
    const entry=entries.get(id(row.inventoryId,'Inventory ID')), receiver=owners.get(id(row.characterId,'Manufacturing character ID'));
    requireValue(entry && receiver,'Reserved stock or manufacturing character no longer exists.',409);
    requireValue(canUseStock(entry,receiver,doc,owners.get(entry.characterId)),'This stock cannot be used by the selected character.',409);
    requireValue(!market || sameStockMarket(market,entry.market),'A reservation cannot combine markets.',409);
    market=entry.market;
    const quantity=positive(row.quantity,'Reserved units');
    const total=(used.get(entry.id)??0)+quantity;
    requireValue(total<=entry.quantity-entry.strategicReserve,'Insufficient available stock. Review quantities or release the active reservation.',409);
    used.set(entry.id,total);
    return {inventoryId:entry.id,characterId:receiver.id,quantity};
  });
  return {id:id(plan.id,'Reservation ID'),planId:id(plan.planId,'Plan ID'),label:text(plan.label,'Plan label'),
    createdAt:instant(plan.createdAt,'Reservation time'),allocations:result};
}

export function validateWarehouse(raw,doc) {
  const owners=new Map(doc.characters.map(c=>[c.id,c]));
  const inventory=list(raw.inventory,'Inventory',40000).map(row=>inventoryRow(row,owners));
  unique(inventory.map(row=>row.id),'Inventory IDs');
  const entries=new Map(inventory.map(row=>[row.id,row]));
  const scope=row=>[row.characterId,row.location,row.itemId].join(':');
  const observed=inventory.filter(e=>e.source!=='manual');
  unique(observed.map(e=>scope(e)+':'+e.binding),'Synchronized inventory lots');
  const manual=new Set(inventory.filter(row=>row.source==='manual').map(scope));
  requireValue(!inventory.some(row=>row.source!=='manual' && manual.has(scope(row))),
    'Inventory contains overlapping manual and synchronized quantities for the same item and location.',409);
  const observations=list(raw.observations,'Inventory observations',1000).map(row=>observation(row,owners));
  unique(observations.map(row=>row.characterId+':'+row.location),'Observed locations');
  const used=new Map();
  const reservations=list(raw.reservations,'Reservations',1000).map(row=>reservation(row,doc,owners,entries,used));
  unique(reservations.map(row=>row.id),'Reservation IDs');
  unique(reservations.map(row=>row.planId),'Reserved plans');
  return {inventory,observations,reservations};
}

export function confirmTransferCatalog(doc, plans, catalog) {
  const entries=new Map(doc.inventory.map(row=>[row.id,row]));
  for(const plan of plans) {
    for(const allocation of plan.allocations) {
      const row=entries.get(allocation?.inventoryId);
      if(row && row.characterId!==allocation.characterId) {
        requireValue([0,2,3].includes(catalog?.items?.[row.itemId]?.binding),
          'The catalog cannot confirm that this item may transfer to another character.',409);
      }
    }
  }
}

// A newer complete game scan can prove that previously reserved units have gone missing.
// Existing obligations remain visible until released. Increasing or reassigning them requires reconciliation.
function confirmObservedAvailability(doc, plan, existing) {
  const entries=new Map(doc.inventory.map(row=>[row.id,row]));
  const held=new Map();
  const key=row=>JSON.stringify([row.inventoryId,row.characterId]);
  for(const row of existing?.allocations??[])held.set(key(row),(held.get(key(row))??0)+row.quantity);
  for(const row of plan.allocations) {
    const entry=entries.get(row?.inventoryId);
    if(!entry || !hasStockConflict(entry,doc))continue;
    const k=key(row), free=held.get(k)??0;
    requireValue(positive(row.quantity,'Reserved units')<=free,
      'A game scan found a stock shortage. Release the affected reservations and import again.',409);
    held.set(k,free-row.quantity);
  }
}

export function changeWarehouse(doc,action,payload,catalog) {
  if(action==='saveInventory') {
    fields(payload,['entry'],'Inventory settings');
    const edit=payload.entry;
    fields(edit,['id',...editableStock],'Inventory edits');
    const old=edit.id===undefined?null:doc.inventory.find(row=>row.id===id(edit.id));
    requireValue(edit.id===undefined || old,'Inventory entry no longer exists.',404);
    const next={binding:'unknown',...old,...edit,id:old?.id??randomUUID(),source:'manual',updatedAt:new Date().toISOString()};
    const owner=doc.characters.find(c=>c.id===next.characterId);
    requireValue(owner && !owner.archived,'Select an active inventory owner.',409);
    if(old) {
      requireValue(sameStockMarket(old.market,owner),'An existing stock entry cannot move to another market.',409);
      const reserved=doc.reservations.some(plan=>plan.allocations.some(row=>row.inventoryId===old.id));
      requireValue(!reserved || ['characterId','itemId','location','binding'].every(k=>next[k]===old[k]),'Release this reservation before changing the allocated item, owner or location.',409);
    }
    const overridden=doc.inventory.filter(row=>row.source!=='manual' && row.characterId===next.characterId &&
      row.itemId===next.itemId && row.location===next.location);
    const replacedIds=new Set(overridden.map(row=>row.id));
    requireValue(!doc.reservations.some(plan=>plan.allocations.some(a=>replacedIds.has(a.inventoryId))),
      'Release reservations on synchronized stock before overriding its count.',409);
    doc.inventory=doc.inventory.filter(row=>row===old || !replacedIds.has(row.id));
    next.market=marketOf(owner);
    if(old) doc.inventory[doc.inventory.indexOf(old)]=next;
    else doc.inventory.push(next);
    return true;
  }
  if(action==='deleteInventory') {
    fields(payload,['id'],'Remove stock');
    const index=doc.inventory.findIndex(row=>row.id===id(payload.id));
    requireValue(index>=0,'Inventory entry no longer exists.',404);
    doc.inventory.splice(index,1);
    return true;
  }
  if(action==='reservePlan') {
    fields(payload,['planId','label','allocations'],'Reserve plan');
    const planId=id(payload.planId,'Plan ID');
    const existing=doc.reservations.find(plan=>plan.planId===planId);
    const plan={...payload,planId,id:existing?.id??randomUUID(),createdAt:existing?.createdAt??new Date().toISOString()};
    list(plan.allocations,'Allocations',10000);
    confirmTransferCatalog(doc,[plan],catalog);
    confirmObservedAvailability(doc,plan,existing);
    if(existing) doc.reservations[doc.reservations.indexOf(existing)]=plan;
    else doc.reservations.push(plan);
    return true;
  }
  if(action==='releasePlan') {
    fields(payload,['planId'],'Release plan');
    const planId=id(payload.planId,'Plan ID');
    doc.reservations=doc.reservations.filter(row=>row.planId!==planId);
    return true;
  }
  return false;
}
