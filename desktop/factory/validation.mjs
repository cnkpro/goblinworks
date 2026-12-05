export const schemaVersion = 1;
export const maxFactoryBytes = 16 * 1024 * 1024;
export const emptyFactory = () => ({schemaVersion, revision:0, characters:[]});

export function problem(message, status = 400) {
  return Object.assign(new Error(message), {status});
}
export function requireValue(condition, message, status = 400) {
  if (!condition) throw problem(message,status);
}
const safeKey = key => !['__proto__','constructor','prototype'].includes(key);
export function object(value, label) {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(value)), label+' must be an object.');
  requireValue(Object.keys(value).every(safeKey),label+' contains an invalid key.');
  return value;
}
export function fields(value, allowed, label) {
  object(value,label);
  requireValue(Object.keys(value).every(k=>allowed.includes(k)),label+' contains an unsupported field.');
}
export function text(value, label, max=120) {
  requireValue(typeof value === 'string' && value.trim().length > 0 && value.length <= max &&
    !/[\x00-\x1f\x7f]/.test(value),label+' must contain valid text.');
  return value.trim();
}
export function whole(value, label, max=Number.MAX_SAFE_INTEGER) {
  requireValue(Number.isSafeInteger(value) && value>=0 && value<=max,label+' must be a nonnegative whole number.');
  return value;
}
export function list(value, label, max) {
  requireValue(Array.isArray(value) && value.length<=max,label+' must be a list within its size limit.');
  return value;
}
export function id(value, label='ID') {
  requireValue(typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value) && safeKey(value),label+' is invalid.');
  return value;
}
export function dictionary(value, label, max, convert) {
  const entries=Object.entries(object(value,label));
  requireValue(entries.length<=max,label+' exceeds the maximum number of entries.');
  return Object.fromEntries(entries.map(([k,v])=>[k,convert(v,k)]));
}
export function oneOf(value, allowed, label) {
  requireValue(allowed.includes(value),'Invalid '+label+'.');
  return value;
}
export function instant(value, label) {
  requireValue(typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)),label+' must be a UTC timestamp.');
  return new Date(value).toISOString();
}
const optional = (value,convert) => value==null?null:convert(value);
function unique(values,label) {
  requireValue(values.length===new Set(values.map(k=>k.toLowerCase())).size,label+' contains duplicate entries.');
  return values;
}
function strings(value,label,max=128) {
  return unique(list(value,label,max).map(v=>text(v,label)),label);
}
export function recipeId(value) {
  requireValue(typeof value==='string' && /^[^:\x00-\x1f]{1,60}:[1-9]\d{0,9}$/.test(value),'Invalid catalog recipe ID.');
  return value;
}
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
  'professions','goldCopper','reputations','perks','tools','stations','cooldowns'];
const characterFields = ['id',...editable,'recipes','archived','lastSync','manualFields'];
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
  fields(raw,['schemaVersion','revision','characters'],'Factory document');
  requireValue(raw.schemaVersion===schemaVersion,'Unsupported factory schema version.');
  const characters=list(raw.characters,'Characters',200).map(character);
  unique(characters.map(c=>c.id),'Character IDs');
  requireValue(new Set(characters.map(identity)).size===characters.length,'A character with this account, name and market already exists.',409);
  return {schemaVersion,revision:whole(raw.revision,'Revision'),characters};
}
