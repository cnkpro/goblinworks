import {characterMatchesMarket, evaluateEligibility} from '../eligibility.js';
import {sameStockMarket} from '../stock.js';

export const tradeable = item => [0,2,3].includes(item?.binding);
export const positive = n => Number.isSafeInteger(n) && n>0;
export const whole = n => Number.isSafeInteger(n) && n>=0;
export const sum = values => {
  if(!values.every(Number.isSafeInteger))return null;
  let total=0;
  for(const value of values){total+=value;if(!Number.isSafeInteger(total))return null;}
  return total;
};
export function product(a,b) { return whole(a)&&whole(b)&&whole(a*b)?a*b:null; }

const graphCache=new WeakMap();
export function recipeGraph(catalog) {
  if(graphCache.has(catalog))return graphCache.get(catalog);
  const recipes=new Map(),outputs=new Map();
  for(const recipe of [...catalog.recipes,...(catalog.actions||[])]){
    recipes.set(recipe.id,recipe);
    if(!positive(recipe.output_id)||!positive(recipe.quantity))continue;
    if(!outputs.has(recipe.output_id))outputs.set(recipe.output_id,[]);
    outputs.get(recipe.output_id).push(recipe);
  }
  const graph={recipes,outputs};
  graphCache.set(catalog,graph);
  return graph;
}

// Test permanent and location requirements separately from a known release time.
// A reusable tool action has no profession-spell ownership record.
export function producerState(character,recipe,now=Date.now()) {
  if(!character)return {blockers:['Choose a manufacturing character.'],readyAt:null,warnings:[]};
  const action=recipe.kind==='action'||recipe.id.startsWith('Action:');
  let candidate=character;
  if(action)candidate={...character,recipes:{...character.recipes,[recipe.id]:'learned'}};
  const group=recipe.requirements?.cooldown_group;
  const keys=[recipe.id,...(group!=null?['group:'+group]:[])];
  const stamps=keys.map(key=>Date.parse(candidate.cooldowns?.[key])).filter(Number.isFinite);
  const until=stamps.length?Math.max(...stamps):null;
  const readyAt=until>now?new Date(until).toISOString():null;
  if(readyAt)candidate={...candidate,cooldowns:{...candidate.cooldowns,...Object.fromEntries(keys.map(key=>[key,new Date(now).toISOString()]))}};
  const result=evaluateEligibility(candidate,recipe,{now});
  return {blockers:result.blockers,readyAt,warnings:result.warnings};
}
export function producerOptions(recipe,receiver,doc,market,catalog,now) {
  return doc.characters.filter(c=>characterMatchesMarket(c,market)&&(!receiver||c.id===receiver.id||
    sameStockMarket(c,receiver)&&tradeable(catalog.items[recipe.output_id]))).map(c=>({
    characterId:c.id,...producerState(c,recipe,now)
  }));
}
