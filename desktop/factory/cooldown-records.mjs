import {fields,id,instant,list,oneOf,optional,recipeId,requireValue,whole} from './values.mjs';

const sources=['addon-recipe','addon-item','manual','completion'];
export function validateCooldownRecords(rows) {
  const keys=new Set();
  return list(rows,'Cooldown observations',50000).map(raw=>{
    fields(raw,['characterId','recipeId','groupKey','lastUsedAt','durationSeconds','nextAvailableAt','source','verifiedAt','confidence'],'Cooldown record');
    const characterId=id(raw.characterId), action=recipeId(raw.recipeId), key=characterId+'|'+action;
    requireValue(!keys.has(key),'Duplicate cooldown observation.');keys.add(key);
    requireValue(raw.groupKey===action || /^group:[1-9]\d{0,9}$/.test(raw.groupKey),'Invalid cooldown group.');
    const verifiedAt=instant(raw.verifiedAt,'Cooldown observation time');
    const lastUsedAt=optional(raw.lastUsedAt,d=>instant(d,'Last actual use'));
    requireValue(!lastUsedAt || lastUsedAt<=verifiedAt,'Last confirmed use is later than the observation.');
    return {characterId,recipeId:action,groupKey:raw.groupKey,lastUsedAt,
      durationSeconds:whole(raw.durationSeconds,'Recovery duration',31536000),verifiedAt,
      nextAvailableAt:instant(raw.nextAvailableAt,'Next availability'),source:oneOf(raw.source,sources,'cooldown source'),
      confidence:oneOf(raw.confidence,['observed','player-confirmed'],'verification confidence')};
  });
}
export function observeCooldown(doc,character,recipe,{verifiedAt,nextAvailableAt,source,lastUsedAt=null}) {
  const durationSeconds=recipe?.cooldown_seconds;
  if(!Number.isSafeInteger(durationSeconds)||durationSeconds<=0)return false;
  const groupKey=recipe.requirements?.cooldown_group==null?recipe.id:'group:'+recipe.requirements.cooldown_group;
  const records=doc.cooldownRecords;
  const related=records.filter(r=>r.characterId===character.id && r.groupKey===groupKey);
  const old=related.find(r=>r.recipeId===recipe.id);
  const [next]=validateCooldownRecords([{characterId:character.id,recipeId:recipe.id,groupKey,
    lastUsedAt:lastUsedAt??(old?.lastUsedAt<=verifiedAt?old.lastUsedAt:null),durationSeconds,nextAvailableAt,verifiedAt,source,
    confidence:source.startsWith('addon-')?'observed':'player-confirmed'}]);
  // One observation of a shared group supersedes older observations. At equal
  // timestamps keep the later expiry when simultaneous readings disagree.
  if(related.some(r=>r.verifiedAt>next.verifiedAt || r.verifiedAt===next.verifiedAt &&
    (r.nextAvailableAt>next.nextAvailableAt || r.nextAvailableAt===next.nextAvailableAt && r.recipeId===recipe.id &&
      (r.source===source || !source.startsWith('addon-')))))return false;
  if(old)records[records.indexOf(old)]=next;
  else records.push(next);
  for(const row of related)character.cooldowns[row.recipeId]=next.nextAvailableAt;
  character.cooldowns[groupKey]=character.cooldowns[recipe.id]=next.nextAvailableAt;
  return true;
}
export function manualCooldown(doc,payload,catalog) {
  fields(payload,['characterId','recipeId','nextAvailableAt'],'Manual cooldown');
  const character=doc.characters.find(c=>c.id===id(payload.characterId)&&!c.archived);
  const key=recipeId(payload.recipeId);
  const recipe=[...catalog.recipes,...(catalog.actions||[])].find(r=>r.id===key);
  requireValue(character && recipe?.cooldown_seconds>0,'Choose an active character and catalog cooldown.');
  const verifiedAt=new Date().toISOString(), nextAvailableAt=instant(payload.nextAvailableAt,'Next availability');
  requireValue(Date.parse(nextAvailableAt)<=Date.parse(verifiedAt)+366*86400000,'Availability exceeds one year.');
  observeCooldown(doc,character,recipe,{verifiedAt,nextAvailableAt,source:'manual'});
}

// Character settings also supports the Alpha 1.2 free-form expiry editor.
// Reconcile changed keys so that the portfolio and compact plan see the same evidence.
export function editCooldownMap(doc,character,old,catalog) {
  const prior=old?.cooldowns??{}, next={...character.cooldowns};
  const known=[...(catalog?.recipes||[]), ...(catalog?.actions||[])].filter(r=>r.cooldown_seconds>0);
  const changes=new Set([...Object.keys(prior),...Object.keys(next)].filter(k=>prior[k]!==next[k]));
  if(!changes.size)return;
  const verifiedAt=new Date().toISOString();
  const byGroup=new Map();
  for(const recipe of known) {
    const group=recipe.requirements?.cooldown_group==null?recipe.id:'group:'+recipe.requirements.cooldown_group;
    if(!changes.has(recipe.id)&&!changes.has(group))continue;
    if(!byGroup.has(group))byGroup.set(group,[]);
    byGroup.get(group).push(recipe);
  }
  for(const [group,recipes] of byGroup){
    const changedRecipe=recipes.find(r=>changes.has(r.id) && next[r.id]!=null);
    const chosen=changedRecipe??recipes.find(r=>character.recipes[r.id]==='learned')??recipes[0];
    const available=changedRecipe?next[changedRecipe.id]:changes.has(group)?next[group]:null;
    if(available){
      observeCooldown(doc,character,chosen,{verifiedAt,nextAvailableAt:available,source:'manual'});
      for(const row of recipes)if(Object.hasOwn(character.cooldowns,row.id))character.cooldowns[row.id]=available;
    }else{
      doc.cooldownRecords=doc.cooldownRecords.filter(r=>r.characterId!==character.id||r.groupKey!==group);
      delete character.cooldowns[group];
      for(const r of known)if(r.id===group||'group:'+r.requirements?.cooldown_group===group)delete character.cooldowns[r.id];
    }
  }
}
