import {dictionary,fields,id,instant,list,oneOf,optional,recipeId,requireValue,strings,text,unique,whole} from './values.mjs';
import {defaultSettings,operationsSettings,validateOrders} from './order-schema.mjs';
import {validateCooldownRecords} from './cooldown-records.mjs';
import {validateChains} from './chains.mjs';
import {validateWarehouse} from './warehouse.mjs';
export * from './values.mjs';
export const schemaVersion = 4;
export const maxFactoryBytes = 16 * 1024 * 1024;
export const emptyFactory = () => ({schemaVersion, revision:0, characters:[], chainPlans:[], orders:[], cooldownRecords:[], stockConfirmedAt:{}, operationsSettings:defaultSettings(), inventory:[], reservations:[], observations:[], lastSuccessfulImport:null});

const professionFields=['name','kind','skill','maxSkill','specialization'];
function profession(row) {
  fields(row,professionFields,'Profession');
  const current=optional(row.skill,n=>whole(n,'Profession skill',10000));
  const maximum=optional(row.maxSkill,n=>whole(n,'Maximum profession skill',10000));
  requireValue(current===null || maximum===null || current<=maximum,'Profession skill exceeds its maximum.');
  return {name:text(row.name,'Profession name'),kind:oneOf(row.kind,['primary','secondary'],'profession type'),
    skill:current,maxSkill:maximum,specialization:optional(row.specialization,n=>text(n,'Specialization'))};
}
export const editable = ['name','account','realm','region','ruleset','faction','race','className','level','roles',
  'professions','goldCopper','reputations','perks','tools','stations','cooldowns','gameAccount'];
const characterFields = ['id',...editable,'recipes','archived','lastSync','manualFields','gameGuid','identityObservedAt','professionObservedAt','goldUpdatedAt'];
export const normalizeKey = value => value.trim().normalize('NFC').toLowerCase();
export const identity = c => [c.account,c.region,c.realm,c.ruleset,c.faction,c.name].map(normalizeKey).join('\u001f');

export function character(row) {
  fields(row,characterFields,'Character');
  const professions=list(row.professions??[],'Professions',40).map(profession);
  unique(professions.map(p=>p.name),'Professions');
  const manualFields=strings(row.manualFields??[],'Manual fields',10000+editable.length);
  manualFields.forEach(k=>k.startsWith('recipes:')?recipeId(k.slice(8)):oneOf(k,editable,'manual field'));
  requireValue(row.archived===undefined || typeof row.archived==='boolean','Archived must be true or false.');
  return {
    goldUpdatedAt:optional(row.goldUpdatedAt,n=>instant(n,'Gold balance update')),
    gameGuid:optional(row.gameGuid,n=>id(n,'Game GUID')),gameAccount:optional(row.gameAccount,n=>text(n,'Game account')),
    identityObservedAt:optional(row.identityObservedAt,n=>instant(n,'Identity observation')),
    professionObservedAt:dictionary(row.professionObservedAt??{},'Profession observations',40,(n,k)=>{
      text(k,'Profession name');return instant(n,'Profession observation');
    }),
    id:id(row.id),account:text(row.account,'Account'),name:text(row.name,'Character name'),
    region:oneOf(row.region,['EU','NA'],'region'),realm:text(row.realm,'Realm'),
    ruleset:oneOf(row.ruleset,['PvP','PvE','RP','RP-PvP'],'ruleset'),
    faction:oneOf(row.faction,['Alliance','Horde'],'character faction'),
    race:optional(row.race,n=>text(n,'Race')),className:optional(row.className,n=>text(n,'Class')),
    level:optional(row.level,n=>whole(n,'Character level',255)),
    roles:strings(row.roles??[],'Roles',32),professions,
    goldCopper:optional(row.goldCopper,n=>whole(n,'Gold balance')),
    reputations:dictionary(row.reputations??{},'Reputations',500,(n,k)=>{
      text(k,'Reputation name');
      return optional(n,v=>whole(v,'Reputation standing',8));
    }),
    perks:strings(row.perks??[],'Legacy perks'), tools:strings(row.tools??[],'Tools',1000),
    stations:strings(row.stations??[],'Stations',1000),
    cooldowns:dictionary(row.cooldowns??{},'Cooldowns',10000,(n,k)=>{
      text(k,'Cooldown key');return optional(n,v=>instant(v,'Cooldown end'));
    }),
    recipes:dictionary(row.recipes??{},'Recipe ownership',10000,(state,k)=>{
      recipeId(k);return oneOf(state,['learned','not-learned'],'recipe ownership');
    }),
    archived:row.archived??false,lastSync:optional(row.lastSync,n=>instant(n,'Last sync')),manualFields
  };
}

export function validateFactory(raw) {
  const legacy=raw?.schemaVersion===1;
  const core=['schemaVersion','revision','characters'];
  requireValue([1,2,3,schemaVersion].includes(raw?.schemaVersion),'Unsupported factory schema version.');
  const warehouse=[...core,'inventory','reservations','observations','lastSuccessfulImport'];
  const manufacturing=[...warehouse,'chainPlans'];
  fields(raw,legacy?core:raw.schemaVersion===2?warehouse:raw.schemaVersion===3?manufacturing:[...manufacturing,'orders','operationsSettings','cooldownRecords','stockConfirmedAt'],'Factory document');
  const characters=list(raw.characters,'Characters',200).map(character);
  unique(characters.map(c=>c.id),'Character IDs');
  requireValue(new Set(characters.map(identity)).size===characters.length,'A character with this account, name and market already exists.',409);
  const links=characters.filter(c=>c.gameGuid && c.gameAccount).map(c=>[c.region,normalizeKey(c.gameAccount),c.gameGuid].join('\u001f'));
  requireValue(new Set(links).size===links.length,'This game character is already linked.',409);
  const doc={schemaVersion,revision:whole(raw.revision,'Revision'),characters,
    lastSuccessfulImport:optional(raw.lastSuccessfulImport,n=>instant(n,'Last successful import'))};
  const stock=validateWarehouse(legacy?emptyFactory():raw,doc), chainPlans=validateChains(raw.schemaVersion>=3?raw.chainPlans:[]);
  const holds=new Map(stock.reservations.map(h=>[h.planId,h]));
  for(const plan of chainPlans){
    const held=holds.get(plan.id);
    if(!held)continue;
    const key=({inventoryId,characterId,quantity})=>JSON.stringify([inventoryId,characterId,quantity]);
    const frozen=plan.result.allocations.map(key).sort(), actual=held.allocations.map(key).sort();
    requireValue(frozen.length===actual.length && actual.every((v,i)=>v===frozen[i]),'Reserved units differ from the saved chain.',409);
  }
  const updated={...doc,...stock,chainPlans};
  const latest=raw.schemaVersion===schemaVersion?raw:emptyFactory();
  updated.operationsSettings=operationsSettings(latest.operationsSettings);
  updated.cooldownRecords=validateCooldownRecords(latest.cooldownRecords);
  const owners=new Set(characters.map(c=>c.id));
  for(const record of updated.cooldownRecords)requireValue(owners.has(record.characterId),'Cooldown owner is missing.',409);
  updated.stockConfirmedAt=dictionary(latest.stockConfirmedAt,'Confirmed location activity',1000,(v,k)=>{
    const [owner,location,...extra]=k.split(':');requireValue(owners.has(owner) && !extra.length && ['bags','bank','warehouse','auction','mail'].includes(location),'Invalid stock confirmation scope.');
    return instant(v,'Last actual stock activity');
  });
  updated.orders=validateOrders(latest.orders,updated);
  return updated;
}
