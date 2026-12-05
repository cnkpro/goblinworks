import {ingredientQuote,priceRecipe,saleQuote} from '../production.js';
import {characterMatchesMarket,evaluateEligibility} from './eligibility.js';
import {availableStock,canUseStock,reservedQuantities,hasStockConflict} from './stock.js';
export {availableStock} from './stock.js';

const tradeableItem=(catalog,id)=>[0,2,3].includes(catalog?.items[id]?.binding);
const whole=n=>Number.isSafeInteger(n)&&n>=0;
function sum(values){
  if(!values.every(whole))return null;
  const total=values.reduce((a,b)=>a+b,0);
  return whole(total)?total:null;
}
function group(map,key,value) {
  if(!map.has(key))map.set(key,[]);
  map.get(key).push(value);
}
// The packaged catalog is immutable for the life of a feed. Reuse its dependency
// index across warehouse navigation, price refreshes and personal stock edits.
const indexes=new WeakMap();
export function createWarehouseIndex(catalog) {
  if(indexes.has(catalog))return indexes.get(catalog);
  const byIngredient=new Map(),byOutput=new Map();
  for(const recipe of catalog.recipes){
    for(const id of new Set((recipe.materials||[]).map(m=>m.item)))group(byIngredient,id,recipe);
    if(recipe.output_id)group(byOutput,recipe.output_id,recipe);
  }
  const index={byIngredient,byOutput};
  indexes.set(catalog,index);
  return index;
}
export function classifyItem(itemId,catalog,index) {
  const item=catalog.items[itemId], used=index.byIngredient.has(itemId), made=index.byOutput.has(itemId);
  const labels=[];
  if(used)labels.push(made?'Intermediate components':'Raw materials');
  if(made&&!used)labels.push('Finished products');
  if(item?.class_name==='Consumable')labels.push('Consumables');
  if(item?.class_name==='Recipe')labels.push('Recipes and patterns');
  if(['Armor','Weapon','Container','Quiver','Projectile'].includes(item?.class_name))labels.push('Equipment');
  return labels;
}
export function valueInventory(entry,catalog,market,basis='recent',doc=null){
  if(doc && hasStockConflict(entry,doc))return {historical:null,replacement:null,liquidation:null,reason:'Observed shortage. Release the previous reservation and synchronize stock.'};
  const {itemId,quantity,acquisitionUnitCopper}=entry;
  const historical=whole(acquisitionUnitCopper)&&whole(quantity)&&whole(acquisitionUnitCopper*quantity)?acquisitionUnitCopper*quantity:null;
  if(!characterMatchesMarket(entry.market,market))return {historical,replacement:null,liquidation:null,reason:'Select a matching auction house.'};
  const item=catalog.items[itemId];
  const buy=ingredientQuote(itemId,quantity,market?.snapshot_utc?market:null,item?.binding);
  const sale=saleQuote(itemId,quantity,catalog,market,basis);
  const transfer=entry.binding==='unbound' && tradeableItem(catalog,itemId);
  const unavailable=!transfer?'Sale eligibility unavailable for this binding.':sale.reason;
  return {historical,replacement:item?buy.cost:null,liquidation:transfer?sale.net:null,reason:[!item?'Item absent from catalog.':buy.reason,unavailable].filter(Boolean).join(' ')};
}
// Build needs per assigned recipient before quoting the house-wide shopping list. Prefer
// each recipient's restricted goods before drawing from a lot that a second crafter needs.
export function allocateRequirements(requirements,doc,{planId=null,limits=new Map(),approved=null,catalog=null}={}){
  const people=new Map(doc.characters.map(c=>[c.id,c]));
  const entries=new Map(),left=new Map(),allocations=[];
  const reserved=reservedQuantities(doc,planId);
  for(const entry of doc.inventory||[]){
    const free=availableStock(entry,doc,planId,reserved);
    if(free>0){group(entries,entry.itemId,entry);left.set(entry.id,free);}
  }
  const cap=new Map(limits);
  const held=approved && new Map(approved.allocations.map(a=>[a.inventoryId+'|'+a.characterId,a.quantity]));
  const remaining=requirements.map(r=>({...r,missing:r.quantity}));
  function take(need,entry) {
    const key=entry.id+'|'+need.characterId;
    const take=Math.min(need.missing,left.get(entry.id)||0,cap.get(entry.itemId)??Infinity,held?(held.get(key)||0):Infinity);
    if(take<=0)return;
    need.missing-=take;left.set(entry.id,left.get(entry.id)-take);
    if(cap.has(entry.itemId))cap.set(entry.itemId,cap.get(entry.itemId)-take);
    if(held)held.set(key,held.get(key)-take);
    allocations.push({inventoryId:entry.id,characterId:need.characterId,quantity:take,ownerId:entry.characterId,itemId:entry.itemId,location:entry.location});
  }
  for(const own of [true,false]){
    for(const need of remaining){
      const c=people.get(need.characterId);
      if(!c||!whole(need.missing)||!need.missing)continue;
      const lots=entries.get(need.itemId)||[];
      const order=own?[...lots].sort((a,b)=>Number(a.binding==='unbound')-Number(b.binding==='unbound')):lots;
      for(const entry of order){
        if(!need.missing)break;
        if((entry.characterId===c.id)!==own || !canUseStock(entry,c,doc,people.get(entry.characterId)))continue;
        if(!own && catalog && !tradeableItem(catalog,entry.itemId))continue;
        take(need,entry);
      }
    }
  }
  return {allocations,remaining};
}
export function reverseOpportunities({itemId,character,doc,catalog,market,index,basis='recent',overheads={}}){
  if(!character || !characterMatchesMarket(character,market))return [];
  const usable=new Map(), reserved=reservedQuantities(doc), people=new Map(doc.characters.map(c=>[c.id,c]));
  for(const entry of doc.inventory||[]){
    if(canUseStock(entry,character,doc,people.get(entry.characterId)) && (entry.characterId===character.id || tradeableItem(catalog,entry.itemId)))group(usable,entry.itemId,entry);
  }
  const units=(id,saleable=false)=>sum((usable.get(id)||[]).filter(e=>!saleable||(e.binding==='unbound' && tradeableItem(catalog,id))).map(e=>availableStock(e,doc,null,reserved)));
  const available=units(itemId),forSale=units(itemId,true);
  return (index.byIngredient.get(itemId)||[]).map(recipe=>{
    const row=priceRecipe(recipe,catalog,market,{basis,extraCostPerCraft:overheads[recipe.id]??0});
    const needs=new Map();
    for(const m of recipe.materials)needs.set(m.item,(needs.get(m.item)||0)+m.count);
    const missing=[];
    for(const [id,required] of needs){
      const stock=units(id),short=Math.max(0,required-stock);
      if(short)missing.push({itemId:id,required,available:stock,missing:short});
    }
    const cash=sum([row.extra_cost_per_craft_copper,...missing.map(m=>ingredientQuote(m.itemId,m.missing,market?.snapshot_utc?market:null,catalog.items[m.itemId]?.binding).cost)]);
    const required=needs.get(itemId);
    const rawNet=forSale>=required?saleQuote(itemId,required,catalog,market,basis).net:null;
    const otherCosts=sum([row.extra_cost_per_craft_copper,...[...needs].filter(([id])=>id!==itemId).map(([id,q])=>ingredientQuote(id,q,market?.snapshot_utc?market:null,catalog.items[id]?.binding).cost)]);
    const difference=row.net_proceeds_copper!==null && otherCosts!==null && rawNet!==null?row.net_proceeds_copper-otherCosts-rawNet:null;
    const vsRaw=Number.isSafeInteger(difference)?difference:null;
    return {recipe,eligibility:evaluateEligibility(character,recipe),required,available,missing,cash,profit:row.profit_copper,
      proceeds:row.net_proceeds_copper,rawNet,vsRaw,demand:row.inferred_units_sold_24h};
  });
}

// Quote like quantities together so neither visible buying depth nor inferred sales
// volume can be reused by an account summary built from several character stacks.
export function valueInventoryGroup(entries,catalog,market,basis='recent',doc=null){
  if(!entries.length)return {historical:null,replacement:null,liquidation:null,liquidationKnown:null,incomplete:0};
  const lots=new Map();
  let conflicted=0;
  for(const entry of entries){
    if(doc && hasStockConflict(entry,doc))conflicted++;
    else group(lots,entry.itemId,entry);
  }
  const liquidation=[],replacement=[],historical=[];
  let incomplete=conflicted;
  for(const [id,rows] of lots){
    for(const e of rows)historical.push(whole(e.acquisitionUnitCopper)?e.acquisitionUnitCopper*e.quantity:null);
    const matches=rows.filter(e=>characterMatchesMarket(e.market,market)),saleable=matches.filter(e=>e.binding==='unbound' && tradeableItem(catalog,id));
    const qty=sum(matches.map(e=>e.quantity)),forSale=sum(saleable.map(e=>e.quantity));
    const sale=forSale?saleQuote(id,forSale,catalog,market,basis).net:0;
    if(sale===null||saleable.length!==rows.length)incomplete++;
    liquidation.push(sale);
    replacement.push(matches.length===rows.length&&catalog.items[id]?ingredientQuote(id,qty,market?.snapshot_utc?market:null,catalog.items[id].binding).cost:null);
  }
  return {historical:conflicted?null:sum(historical),replacement:conflicted?null:sum(replacement),liquidation:incomplete?null:sum(liquidation),
    liquidationKnown:sum(liquidation.map(v=>v??0)),incomplete};
}
