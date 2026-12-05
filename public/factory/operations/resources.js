import {producerState} from '../manufacturing/graph.js';
export const groupFor=recipe=>recipe?.requirements?.cooldown_group!=null?'group:'+recipe.requirements.cooldown_group:recipe?.id;
export const timedRecipe=recipe=>recipe?.cooldown_seconds>0||recipe?.requirements?.cooldown_group!=null;
export const cooldownKey=(recipe,characterId)=>JSON.stringify([characterId,groupFor(recipe)]);
const stamp=s=>typeof s==='string'?Date.parse(s):NaN;
function newer(a,b){
  return !b||a.verifiedAt>b.verifiedAt||a.verifiedAt===b.verifiedAt&&a.nextAvailableAt>b.nextAvailableAt;
}
export function latestCooldowns(records=[]){
  const found=new Map();
  for(const record of records){
    const key=JSON.stringify([record.characterId,record.groupKey]);
    if(newer(record,found.get(key)))found.set(key,record);
  }
  return [...found.values()];
}
export function cooldownState(doc,character,recipe,now){
  const groupKey=groupFor(recipe);
  let evidence;
  for(const r of doc.cooldownRecords||[])if(r.characterId===character?.id&&r.groupKey===groupKey&&newer(r,evidence))evidence=r;
  const legacy=[character?.cooldowns?.[recipe.id],character?.cooldowns?.[groupKey]].map(stamp).filter(Number.isFinite);
  const next=evidence?stamp(evidence.nextAvailableAt):legacy.length?Math.max(...legacy):NaN;
  const readyAt=Number.isFinite(next)?new Date(next).toISOString():null;
  const status=readyAt==null?'unknown':next<=now?'ready':'cooling';
  const synced=character&&readyAt?{...character,cooldowns:{...character.cooldowns,[recipe.id]:readyAt,[groupKey]:readyAt}}:character;
  const ability=producerState(synced,recipe,now);
  return {groupKey,status,readyAt,source:evidence?.source||(legacy.length?'legacy':null),verifiedAt:evidence?.verifiedAt||null,
    confidence:evidence?.confidence||(legacy.length?'limited':'unknown'),blockers:ability.blockers,warnings:ability.warnings};
}
