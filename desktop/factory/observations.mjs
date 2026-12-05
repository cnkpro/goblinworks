import {observeCooldown} from './cooldown-records.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {reservedQuantities} from '../../public/factory/stock.js';
import {character, normalizeKey, object, oneOf, requireValue, text, whole} from './validation.mjs';

const hash = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const bindings=['unbound','soulbound','account-bound','unknown'];
const maybeText=(v,label)=>v==null?null:text(v,label);
function positive(value,label,max=2_147_483_647) {
  whole(value,label,max);requireValue(value>0,label+' must be positive.');return value;
}
function entries(value,label,max) {
  const values=Object.entries(object(value??{},label));
  requireValue(values.length<=max,label+' exceeds its record limit.');
  return values;
}
function iso(seconds,now,expiry=false) {
  positive(seconds,'Game timestamp',9_999_999_999);
  requireValue(seconds*1000 <= now+(expiry?366*24*3600:5*60)*1000,'Game timestamp is in the future.');
  return new Date(seconds*1000).toISOString();
}
function spell(key) {requireValue(/^[1-9]\d{0,9}$/.test(key),'Invalid recipe spell ID.');return positive(Number(key),'Spell');}

export function gameObservation(account,guid,row,now) {
  text(account,'Game account');object(row,'Character observation');
  requireValue(typeof guid==='string' && /^[A-Za-z0-9-]{1,90}$/.test(guid) && row.guid===guid,'Character GUID mismatch.');
  const region=row.region==null?null:oneOf(row.region,['EU','NA'],'observed region');
  const c={key:hash([account,region,guid]),account,guid,name:text(row.name,'Character name'),realm:text(row.realm,'Realm'),region,
    faction:oneOf(row.faction,['Alliance','Horde'],'character faction'),race:maybeText(row.race,'Race'),className:maybeText(row.className,'Class'),
    level:row.level==null?null:positive(row.level,'Character level',255),goldCopper:row.goldCopper==null?null:whole(row.goldCopper,'Gold'),
    observedAt:iso(row.observedAt,now), professions:[],inventory:[],deviceCooldowns:[]};
  for (const [,p] of entries(row.professions,'Observed professions',40)) {
    object(p,'Observed profession');
    const skill=p.skill==null?null:whole(p.skill,'Skill',10000), maxSkill=p.maxSkill==null?null:whole(p.maxSkill,'Maximum skill',10000);
    requireValue(skill==null || maxSkill==null || skill<=maxSkill,'Profession skill exceeds maximum.');
    const professionName=text(p.name,'Profession');
    requireValue(!['__proto__','constructor','prototype'].includes(professionName),'Invalid profession name.');
    c.professions.push({name:professionName,skillLine:p.skillLine==null?null:positive(p.skillLine,'Skill line'),
      kind:oneOf(p.kind,['primary','secondary'],'profession type'),skill,maxSkill,specialization:maybeText(p.specialization,'Specialization'),
      observedAt:iso(p.observedAt,now),
      learned:entries(p.learned,'Learned spells',10000).map(([k,v])=>{requireValue(v===true,'Unrecognized learned state.');return spell(k);}),
      cooldowns:entries(p.cooldowns,'Observed cooldowns',10000).map(([k,v])=>{
        const at=p.cooldownObservedAt?.[k];
        return [spell(k),iso(v,now,true),at==null?null:iso(at,now)];
      })});
  }
  for(const [toolId,reading] of entries(row.deviceCooldowns,'Device cooldowns',32)) {
    c.deviceCooldowns.push({toolId:spell(toolId),verifiedAt:iso(reading.observedAt,now),nextAvailableAt:iso(reading.expiresAt,now,true)});
  }
  for(const [location,scope] of entries(row.inventory,'Inventory locations',2)) {
    oneOf(location,['bags','bank'],'observed storage location');object(scope,'Inventory observation');
    requireValue(typeof scope.complete==='boolean','Inventory completeness is missing.');
    object(scope.items,'Observed inventory items');
    const counts=new Map();
    for(const [,item] of entries(scope.items,'Observed stock',20000)) {
      object(item,'Stock entry');const itemId=positive(item.itemId,'Item ID');
      const binding=oneOf(item.binding,bindings,'stock binding'),quantity=positive(item.quantity,'Quantity',1_000_000_000);
      const key=itemId+':'+binding;
      counts.set(key,{itemId,binding,quantity:positive((counts.get(key)?.quantity||0)+quantity,'Combined quantity',1_000_000_000)});
    }
    const observedAt=iso(scope.observedAt,now);
    c.inventory.push({location,complete:scope.complete,observedAt,items:[...counts.values()]});
    if(scope.partialAt!=null) {
      const partialAt=iso(scope.partialAt,now);
      if(partialAt>observedAt)c.inventory.push({location,complete:false,observedAt:partialAt,items:[]});
    }
  }
  return c;
}

export function createObservationIndex(catalog) {
  const bySpell=new Map(), bySkill=new Map();
  for(const r of catalog.recipes) {
    if(r.requirements?.profession_id)bySkill.set(r.requirements.profession_id,r.profession);
    if(!bySpell.has(r.spell_id))bySpell.set(r.spell_id,[]);
    bySpell.get(r.spell_id).push(r);
  }
  return {bySpell,bySkill,tools:new Map((catalog.actions??[]).map(r=>[r.tool_item_id,r]))};
}
const same = (left,right) => normalizeKey(left)===normalizeKey(right);
export function findMapped(doc,obs) {
  const candidates=doc.characters.filter(c=>c.gameGuid===obs.guid && c.gameAccount && same(c.gameAccount,obs.account) && (!obs.region || obs.region===c.region));
  return candidates.length===1?candidates[0]:null;
}
export function attachCharacter(doc,obs,mapping) {
  const region=obs.region||mapping.region;
  oneOf(region,['EU','NA'],'character region');
  if(obs.region && mapping.region)requireValue(obs.region===mapping.region,'Region conflicts with the game observation.');
  const ruleset=oneOf(mapping.ruleset,['PvP','PvE','RP','RP-PvP'],'realm ruleset');
  const matches=c=>same(c.name,obs.name) && same(c.realm,obs.realm) && c.faction===obs.faction && c.region===region && c.ruleset===ruleset;
  const existing=mapping.characterId?doc.characters.find(c=>c.id===mapping.characterId):doc.characters.find(c=>same(c.account,obs.account)&&matches(c));
  requireValue(!mapping.characterId||existing,'Selected character is missing.');
  if(existing) {
    requireValue(!existing.archived && matches(existing) && !existing.gameGuid,'Choose an active, unlinked character with the same name, realm, faction and market.',409);
  }
  const owner=existing||character({id:randomUUID(),account:obs.account,name:obs.name,realm:obs.realm,region,ruleset,faction:obs.faction});
  owner.gameGuid=obs.guid;owner.gameAccount=obs.account;
  if(!existing)doc.characters.push(owner);
  return owner;
}

export function mergeObservation(doc,c,obs,index,stats,now) {
  if(c.archived){stats.warnings.push(c.name+' is archived.');return;}
  if((obs.region && c.region!==obs.region)||!same(c.realm,obs.realm)||!same(c.name,obs.name)||c.faction!==obs.faction) {
    stats.warnings.push(c.name+' has a changed game identity. Its stored market was preserved.');return;
  }
  let changed=false;
  const pins=new Set(c.manualFields);
  if(!c.identityObservedAt || obs.observedAt>c.identityObservedAt) {
    for(const key of ['level','race','className'])if(obs[key]!=null && !pins.has(key))c[key]=obs[key];
    if(obs.goldCopper!=null && !pins.has('goldCopper') && (!c.goldUpdatedAt||obs.observedAt>c.goldUpdatedAt)){
      c.goldCopper=obs.goldCopper;c.goldUpdatedAt=obs.observedAt;
    }
    c.identityObservedAt=obs.observedAt;changed=true;
  }
  for(const p of obs.professions) {
    const name=index.bySkill.get(p.skillLine)||p.name;
    c.professionObservedAt??={};
    const recipe=spellId=>index.bySpell.get(spellId)?.find(r=>same(r.profession,name));
    for(const [spellId,until,verifiedAt] of p.cooldowns) {
      const r=recipe(spellId);
      if(verifiedAt && r?.cooldown_seconds>0 && (!pins.has('cooldowns') ||
          doc.cooldownRecords.some(row=>row.characterId===c.id && row.recipeId===r.id))) {
        changed=observeCooldown(doc,c,r,{verifiedAt,nextAvailableAt:until,source:'addon-recipe'})||changed;
      }
    }
    if(c.professionObservedAt[name]>=p.observedAt)continue;
    const existing=c.professions.find(v=>same(v.name,name));
    if(!pins.has('professions')) {
      const row={...existing,name,kind:p.kind};
      for(const field of ['skill','maxSkill','specialization'])if(p[field]!=null)row[field]=p[field];
      if(existing)c.professions[c.professions.indexOf(existing)]=row;else c.professions.push(row);
    }
    for(const spellId of p.learned) {
      const r=recipe(spellId);if(!r || pins.has('recipes:'+r.id))continue;
      if(c.recipes[r.id]!=='learned'){c.recipes[r.id]='learned';stats.recipesImported++;}
    }
    if(!pins.has('cooldowns')) {
      const groups=new Map();
      for(const [spellId,until,verifiedAt] of p.cooldowns) {
        const r=recipe(spellId);if(!r)continue;
        const id=r.requirements?.cooldown_group;
        if(verifiedAt && r.cooldown_seconds>0)continue;
        // An older addon recorded no per-recipe scan time. Seed legacy values
        // once, and never let this partial observation supersede a dated one.
        if(doc.cooldownRecords.some(v=>v.characterId===c.id && (v.recipeId===r.id || id!=null && v.groupKey==='group:'+id)))continue;
        if(c.cooldowns[r.id]==null || c.cooldowns[r.id]<until)c.cooldowns[r.id]=until;
        if(id!=null && (!groups.has(id)||groups.get(id)<until))groups.set(id,until);
      }
      for(const [id,until] of groups)if((c.cooldowns['group:'+id]??'')<until)c.cooldowns['group:'+id]=until;
    }
    c.professionObservedAt[name]=p.observedAt;stats.professionsImported++;changed=true;
  }
  for(const reading of obs.deviceCooldowns||[]) {
    const action=index.tools.get(reading.toolId);
    if(action && (!pins.has('cooldowns') || doc.cooldownRecords.some(r=>r.characterId===c.id && r.recipeId===action.id)))
      changed=observeCooldown(doc,c,action,{...reading,source:'addon-item'})||changed;
  }
  for(const scope of obs.inventory) {
    const confirmedAt=doc.stockConfirmedAt?.[c.id+':'+scope.location];
    if(confirmedAt && scope.observedAt<=confirmedAt)continue;
    const old=doc.observations.find(s=>s.characterId===c.id && s.location===scope.location);
    const lastCompleteAt=old?.lastCompleteAt??(old?.complete?old.observedAt:null);
    if(scope.complete) {
      if((old?.conflictAt && scope.observedAt<old.conflictAt) || (lastCompleteAt && scope.observedAt<=lastCompleteAt))continue;
    } else if(old && scope.observedAt<=old.observedAt)continue;
    const latest=(!old || scope.observedAt>=old.observedAt)?scope.observedAt:old.observedAt;
    const summary={characterId:c.id,location:scope.location,observedAt:latest,
      lastCompleteAt:scope.complete?scope.observedAt:lastCompleteAt,
      conflictAt:scope.complete?null:(old?.conflictAt??null),complete:scope.complete && scope.observedAt===latest};
    const saveCoverage=()=>{
      if(old)doc.observations[doc.observations.indexOf(old)]=summary;else doc.observations.push(summary);
      changed=true;
    };
    // Two partial scans may see different stacks. Combining their counts could
    // manufacture stock. Keep the last complete balance and record only coverage.
    if(!scope.complete){saveCoverage();continue;}
    const holds=reservedQuantities(doc);
    const here=doc.inventory.filter(e=>e.characterId===c.id && e.location===scope.location);
    const manual=new Set(here.filter(e=>e.source==='manual').map(e=>e.itemId));
    const visible=new Map(scope.items.filter(e=>!manual.has(e.itemId)).map(e=>[e.itemId+':'+e.binding,e]));
    const retained=[];
    let conflict=false, count=0;
    for(const entry of here.filter(e=>e.source!=='manual')) {
      const key=entry.itemId+':'+entry.binding, seen=visible.get(key);
      visible.delete(key);
      const quantity=seen?.quantity||0;
      const held=holds.get(entry.id)||0;
      if(quantity<entry.strategicReserve+held){conflict=true;break;}
      if(quantity)retained.push({...entry,source:'addon',quantity,updatedAt:scope.observedAt});
      if(quantity!==entry.quantity || seen)count++;
    }
    if(conflict) {
      const covered=old||{characterId:c.id,location:scope.location,observedAt:scope.observedAt,complete:false};
      covered.conflictAt=scope.observedAt;
      if(!old)doc.observations.push(covered);
      stats.warnings.push(c.name+' '+scope.location+' stock fell below a reservation or reserve. Release it and import again.');
      continue;
    }
    const market={region:c.region,realm:c.realm,ruleset:c.ruleset,faction:c.faction};
    for(const item of visible.values()) {
      retained.push({id:hash([c.id,scope.location,item.itemId,item.binding]),characterId:c.id,...item,location:scope.location,
        market,updatedAt:scope.observedAt,source:'addon',acquisitionUnitCopper:null,strategicReserve:0});
      count++;
    }
    doc.inventory=doc.inventory.filter(e=>!(e.characterId===c.id && e.location===scope.location && e.source!=='manual')).concat(retained);
    saveCoverage();stats.inventoryImported+=count;
  }
  if(changed) {
    const stamps=[c.lastSync,c.identityObservedAt,...Object.values(c.professionObservedAt||{}),
      ...doc.observations.filter(s=>s.characterId===c.id).map(s=>s.observedAt)].filter(Boolean);
    c.lastSync=stamps.sort().at(-1);doc.lastSuccessfulImport=new Date(now).toISOString();
  }
}
