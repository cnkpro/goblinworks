import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,open,mkdir,readFile,rename,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {editCooldownMap,manualCooldown} from './cooldown-records.mjs';
import {changeOrder} from './order-storage.mjs';
import {changeChain} from './chains.mjs';
import {changeWarehouse,confirmTransferCatalog} from './warehouse.mjs';
import {character,editable,emptyFactory,fields,id,list,maxFactoryBytes,oneOf,problem,recipeId,requireValue,schemaVersion,validateFactory,whole} from './validation.mjs';

async function readJson(path, fallback) {
  try {
    const info=await stat(path);
    requireValue(info.isFile() && info.size<=maxFactoryBytes,'Factory file exceeds its size limit.',413);
    const bytes=await readFile(path);
    requireValue(bytes.byteLength<=maxFactoryBytes,'Factory file exceeds its size limit.',413);
    try { return JSON.parse(bytes.toString('utf8')); }
    catch { throw problem('Factory file contains malformed JSON.'); }
  } catch(error) {
    if(error.code==='ENOENT') return fallback;
    throw error;
  }
}

// The temp file lives beside its destination so the final rename is on the same volume.
async function atomicJson(path, value) {
  const serialized=JSON.stringify(value);
  requireValue(Buffer.byteLength(serialized)<=maxFactoryBytes,'Factory document exceeds its size limit.',413);
  const temp=path+'.'+randomUUID()+'.tmp';
  try {
    const writer=await open(temp,'wx',0o600);
    try { await writer.writeFile(serialized);await writer.sync(); }
    finally { await writer.close(); }
    await rename(temp,path);
  } finally { await rm(temp,{force:true}); }
}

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

function applyChange(doc,action,payload,catalog,getMarket) {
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

export function createFactoryStore({userData,catalog,getMarket,onChange}) {
  const directory=join(userData,'factory');
  const live=join(directory,'profile.json'), previous=join(directory,'previous.json');
  let current, recovery=null, queue=Promise.resolve();

  function enqueue(task) {
    const run=queue.then(task);
    queue=run.catch(()=>{});
    return run;
  }
  async function load() {
    if(current) return current;
    let raw;
    let damaged;
    try {
      raw=await readJson(live,undefined);
      if(raw!==undefined) {
        const loaded=validateFactory(raw);
        if(raw.schemaVersion!==loaded.schemaVersion) {
          // Keep original bytes and revision for each additive schema upgrade.
          const original=join(directory,'profile-schema-'+raw.schemaVersion+'.json');
          try { await copyFile(live,original,constants.COPYFILE_EXCL); }
          catch(error) { if(error.code!=='EEXIST')throw error; }
          await atomicJson(live,loaded);
        }
        current=loaded;
        return current;
      }
    } catch(error) {
      // A newer app may understand this document. Never roll it back on opening.
      if(Number.isInteger(raw?.schemaVersion) && raw.schemaVersion>schemaVersion)throw error;
      // Filesystem errors (permissions, I/O) and oversize files require user intervention.
      if(![400,409].includes(error.status))throw error;
      damaged=error;
    }
    const saved=await readJson(previous,undefined);
    if(saved===undefined) {
      if(damaged)throw damaged;
      current=emptyFactory();
      return current;
    }
    const restored=validateFactory(saved);
    const preservedFile=damaged?'profile-damaged-'+randomUUID()+'.json':null;
    if(preservedFile)await copyFile(live,join(directory,preservedFile),constants.COPYFILE_EXCL);
    await atomicJson(live,restored);
    current=restored;
    recovery={recoveredAt:new Date().toISOString(),preservedFile};
    return current;
  }
  function commit(expected,operation) {
    return enqueue(async()=>{
      const old=await load();
      // A null expectation is reserved for trusted in-process import operations.
      if(expected!==null) {
        whole(expected,'Expected revision');
        requireValue(expected===old.revision,'Factory data changed. Refresh and retry.',409);
      }
      const updated=structuredClone(old);
      const replacement=await operation(updated);
      const next=validateFactory(replacement??updated);
      next.revision=old.revision;
      if(isDeepStrictEqual(next,old))return structuredClone(old);
      next.revision=whole(old.revision+1,'Revision');
      requireValue(Buffer.byteLength(JSON.stringify(next))<=maxFactoryBytes,'Factory document exceeds its size limit.',413);
      await mkdir(directory,{recursive:true,mode:0o700});
      // If either write fails, the committed live document and in-memory revision still agree.
      await atomicJson(previous,old);
      await atomicJson(live,next);
      current=next;
      onChange?.();
      return structuredClone(current);
    });
  }
  return {
    read:()=>enqueue(async()=>structuredClone(await load())),
    revision:()=>enqueue(async()=>(await load()).revision),
    recovery:()=>structuredClone(recovery),
    change(expected,action,payload) {
      whole(expected,'Expected revision');
      return commit(expected,doc=>applyChange(doc,action,payload,catalog,getMarket));
    },
    restore(expected,document) {
      whole(expected,'Expected revision');
      return commit(expected,()=>{
        const restored=validateFactory(document);
        confirmTransferCatalog(restored,restored.reservations,catalog);
        return restored;
      });
    },
    restoreBackup(expected) {
      whole(expected,'Expected revision');
      return commit(expected,async()=>{
        const saved=await readJson(previous,null);
        requireValue(saved,'No previous factory backup is available.',404);
        return validateFactory(saved);
      });
    },
    mutate:commit,
  };
}
