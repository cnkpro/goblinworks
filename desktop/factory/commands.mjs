import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {editCooldownMap,manualCooldown} from './cooldown-records.mjs';
import {changeOrder} from './order-storage.mjs';
import {changeChain} from './chains.mjs';
import {changeWarehouse} from './warehouse.mjs';
import {character,editable,fields,id,list,oneOf,problem,recipeId,requireValue} from './validation.mjs';

export function findCharacter(doc,key) {
  id(key,'Character ID');
  const found=doc.characters.find(row=>row.id===key);
  requireValue(found,'Character no longer exists.',404);
  return found;
}

function hasObservation(value) {
  if(value==null) return false;
  return typeof value!=='object' || Object.keys(value).length>0;
}

export function applyChange(doc,action,payload,catalog,getMarket) {
  if(['approveOrder','confirmOperation','setOrderStatus','repriceOrder','saveOperationsSettings'].includes(action))return changeOrder(doc,action,payload,{catalog,getMarket});
  if(['releasePlan','reservePlan'].includes(action)&&doc.orders.some(o=>o.id===payload?.planId))throw problem('Manage this reservation from the production order.',409);
  if(action==='observeCooldown')return manualCooldown(doc,payload,catalog);
  if(['saveChain','releaseChain','deleteChain'].includes(action))return changeChain(doc,action,payload,{catalog,getMarket});
  if(action==='reservePlan' && doc.chainPlans.some(p=>p.id===payload?.planId))throw problem('Use the manufacturing chain to change its reservations.',409);
  if(action==='saveCharacter') {
    fields(payload,['character'],'Character settings');
    const edit=payload.character;
    fields(edit,['id',...editable],'Character edits');
    const old=edit.id===undefined?null:findCharacter(doc,edit.id);
    const next=character({...old,...edit,id:old?.id??randomUUID()});
    if(Object.hasOwn(edit,'goldCopper')&&old?.goldCopper!==next.goldCopper)next.goldUpdatedAt=new Date().toISOString();
    const pins=new Set(next.manualFields);
    for(const field of editable) {
      if(!Object.hasOwn(edit,field) || (old && isDeepStrictEqual(old[field],next[field])))continue;
      // Explicitly removing the last profession keeps the manual roster authoritative.
      // An initially empty roster still means the player has not entered professions.
      const clearedProfession=old && field==='professions' && Array.isArray(edit.professions) && old.professions.length>0;
      if(hasObservation(next[field]) || clearedProfession) pins.add(field);
      else pins.delete(field);
    }
    next.manualFields=[...pins];
    if(Object.hasOwn(edit,'cooldowns') && !isDeepStrictEqual(old?.cooldowns,next.cooldowns))editCooldownMap(doc,next,old,catalog);
    if(old) doc.characters[doc.characters.indexOf(old)]=next;
    else doc.characters.push(next);
    return;
  }
  if(action==='archiveCharacter') {
    fields(payload,['id','archived'],'Archive settings');
    requireValue(typeof payload.archived==='boolean','Archived must be true or false.');
    findCharacter(doc,payload.id).archived=payload.archived;
    return;
  }
  if(action==='deleteCharacter') {
    fields(payload,['id'],'Delete settings');
    const row=findCharacter(doc,payload.id);
    requireValue(!doc.inventory.some(entry=>entry.characterId===row.id),'Remove this character’s warehouse stock before deleting the character.',409);
    requireValue(!doc.orders.some(o=>['approved','paused'].includes(o.status)&&o.original.operations.some(s=>s.characterId===row.id||s.fromCharacterId===row.id)),
      'Cancel orders assigned to this character before deleting it.',409);
    doc.cooldownRecords=doc.cooldownRecords.filter(r=>r.characterId!==row.id);
    for(const k of Object.keys(doc.stockConfirmedAt))if(k.startsWith(row.id+':'))delete doc.stockConfirmedAt[k];
    doc.observations=doc.observations.filter(entry=>entry.characterId!==row.id);
    doc.characters.splice(doc.characters.indexOf(row),1);
    return;
  }
  if(action==='setOwnership') {
    fields(payload,['id','recipeIds','state'],'Recipe selection');
    const row=findCharacter(doc,payload.id);
    const state=oneOf(payload.state,['learned','not-learned','unknown'],'recipe ownership');
    const ids=list(payload.recipeIds,'Selected recipes',10000).map(recipeId);
    requireValue(ids.length>0,'Select at least one recipe.');
    const pins=new Set(row.manualFields);
    for(const key of ids) {
      const pin='recipes:'+key;
      if(state==='unknown') { delete row.recipes[key]; pins.delete(pin); }
      else { row.recipes[key]=state;pins.add(pin); }
    }
    row.manualFields=[...pins];
    return;
  }
  if(changeWarehouse(doc,action,payload,catalog))return;
  throw problem('Unsupported factory action.',404);
}
