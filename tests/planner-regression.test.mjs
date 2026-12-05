import test from 'node:test';
import assert from 'node:assert/strict';
import {calculatePlan} from '../public/plan.js';
import {ingredientQuote,priceRecipe} from '../public/production.js';

const ore=501, rivet=502, resin=503, ingot=601, bracket=602;
const recipe=(id,name,out,quantity,materials)=>({id,name,profession:'Workshop',spell_id:Number(id.split(':')[1]),
  output_id:out,quantity,materials:materials.map(([item,count])=>({item,count}))});
const smelt=recipe('Workshop:701','Glasssteel Ingot',ingot,1,[[ore,1]]);
const fit=recipe('Workshop:702','Workshop Bracket',bracket,2,[[rivet,3],[resin,2]]);
const catalog={recipes:[smelt,fit],items:{
  [ore]:{name:'Glasssteel Ore'},[rivet]:{name:'Practice Rivet'},[resin]:{name:'Sealing Resin'},
  [ingot]:{name:smelt.name},[bracket]:{name:fit.name}
}};
const commodity=(lots,listed,sold,value)=>({kind:'c',lowest:lots[0][0],lots,listed,sold,value});
const fiveSingles=price=>Array.from({length:5},()=>[price,1]);
// Synthetic book: hundreds of units listed, with only the first five lots priced.
const market={region:'NA',house_id:111,snapshot_utc:'2024-06-01T10:00:00.000Z',items:{
  [ore]:commodity(fiveSingles(140),400,60,9000),
  [rivet]:commodity(fiveSingles(80),200,100,8200),
  [resin]:commodity([[6,40]],100,120,720),
  [ingot]:commodity([[1000,3]],30,60,66000),
  [bracket]:commodity([[270,12]],80,20,5000)
}};
const state={lines:{[smelt.id]:18,[fit.id]:1},stock:{},methods:{}};
const replaceOre=item=>({...market,items:{...market.items,[ore]:item}});

test('partially quoted materials preserve confirmed spend and separate the rest of the batch budget',()=>{
  const plan=calculatePlan(state,catalog,market,'recent');
  const material=plan.shopping.find(m=>m.id===ore);
  assert.equal(material.covered,5);assert.equal(material.buy,18);assert.equal(material.knownCost,700);
  assert.equal(material.cost,null);assert.equal(material.assumedUnit,140);
  assert.equal(plan.cash,null);assert.equal(plan.fullCost,null);assert.equal(plan.profit,null);
  assert.equal(plan.cashKnown,952);assert.equal(plan.fullCostKnown,952);
  assert.equal(plan.cashEstimate,2772);assert.equal(plan.fullCostEstimate,2772);
  assert.equal(plan.proceeds,17575);assert.equal(plan.profitEstimate,14803);
  assert.equal(priceRecipe(smelt,catalog,market,{crafts:18}).crafting_total_copper,null);
  assert.equal(priceRecipe(smelt,catalog,market,{crafts:1}).crafting_total_copper,140);
});

test('verified additional tiers replace estimates with exact totals, including marginal price changes',()=>{
  const expanded=replaceOre(commodity([[140,5],[180,5],[245,40]],400,60,9000));
  const plan=calculatePlan(state,catalog,expanded,'recent');
  const expected=140*5+180*5+245*8+252;
  assert.equal(plan.cash,expected);assert.equal(plan.cashKnown,expected);assert.equal(plan.cashEstimate,expected);
  assert.equal(plan.profit,17575-expected);assert.equal(plan.profitEstimate,plan.profit);
  const twoLevels=replaceOre(commodity([[140,2],[180,3]],400,60,9000));
  const shallow=calculatePlan(state,catalog,twoLevels,'recent');
  assert.equal(shallow.cashEstimate,252+140*2+180*16);
  assert.equal(shallow.shopping.find(m=>m.id===ore).assumedUnit,180);
});

test('owned inventory and overhead separate cash needed from replacement value',()=>{
  const inputs={...state,stock:{'NA:111':{[ore]:13}},overheads:{[smelt.id]:4}};
  const plan=calculatePlan(inputs,catalog,market,'recent');
  assert.equal(plan.cash,952+72);assert.equal(plan.cashEstimate,plan.cash);
  assert.equal(plan.fullCost,null);assert.equal(plan.fullCostKnown,952);assert.equal(plan.fullCostEstimate,2772);
  assert.equal(plan.profitEstimate,17575-2772-72);
  const raw=plan.shopping.find(m=>m.id===ore);
  assert.equal(raw.covered,5);assert.equal(raw.replacementCovered,5);
  assert.equal(raw.reason,'');assert.match(raw.replacementReason,/5 of 18/);
});

test('insufficient listings, bound reagents and indivisible stacks never become projected full costs',()=>{
  const shortage=replaceOre(commodity(fiveSingles(140),5,60,9000));
  let p=calculatePlan(state,catalog,shortage,'recent');
  assert.equal(p.cash,null);assert.equal(p.cashKnown,952);assert.equal(p.cashEstimate,null);assert.equal(p.profitEstimate,null);
  assert.match(p.shopping.find(m=>m.id===ore).reason,/only 5 listed/);
  const bulk=replaceOre({...market.items[ore],kind:'i',lots:[[140,10],[155,1]]});
  p=calculatePlan(state,catalog,bulk,'recent');
  assert.equal(p.cashKnown,252+155);assert.equal(p.cashEstimate,null);
  const bound={...catalog,items:{...catalog.items,[ore]:{name:'Bound ore',binding:1}}};
  p=calculatePlan({...state,stock:{'NA:111':{[ore]:18}}},bound,market,'recent');
  assert.equal(p.cash,252);assert.equal(p.fullCost,null);assert.equal(p.fullCostEstimate,null);
  assert.match(p.shopping.find(m=>m.id===ore).replacementReason,/Bound material/);
  assert.equal(priceRecipe(smelt,bound,market).crafting_total_copper,null);
  const boundOutput={...catalog,items:{...catalog.items,[bracket]:{name:fit.name,binding:1}}};
  const leftoverListing={...market,items:{...market.items,[bracket]:commodity([[245,1]],5,0,0)}};
  const unusable=calculatePlan({...state,lines:{[fit.id]:1}},boundOutput,leftoverListing,'recent');
  assert.equal(unusable.cash,252);assert.equal(unusable.proceeds,null);
  assert.match(unusable.lines[0].saleReason,/Binds on pickup/);
  const absent=calculatePlan(state,catalog,replaceOre(undefined),'recent');
  assert.equal(absent.cashKnown,252);assert.equal(absent.cashEstimate,null);
});

test('sales limits apply to recipes sharing output while other proceeds remain visible',()=>{
  const second=recipe('Workshop:703','Alternate Ingot',ingot,1,[[resin,1]]);
  const recipes={...catalog,recipes:[...catalog.recipes,second]};
  const inputs={...state,lines:{[smelt.id]:31,[second.id]:31,[fit.id]:1}};
  const recent=calculatePlan(inputs,recipes,market,'recent');
  assert.equal(recent.proceeds,null);assert.equal(recent.proceedsKnown,475);assert.equal(recent.demandOK,false);
  assert.equal(recent.lines[0].proceeds,null);assert.match(recent.lines[0].saleReason,/62 exceeds 60/);
  assert.equal(recent.profitEstimate,null);
  assert.ok(calculatePlan(inputs,recipes,market,'ask').proceeds>475);
});

test('retired recipes and unusable auction records retain independent known amounts',()=>{
  const p=calculatePlan({...state,lines:{[fit.id]:1,'Missing:1':1}},catalog,market,'recent');
  assert.equal(p.cash,null);assert.equal(p.cashKnown,252);assert.equal(p.cashEstimate,null);
  assert.equal(p.proceedsKnown,475);assert.equal(p.lines[1].proceeds,null);assert.ok(p.lines[1].saleReason);
  const malformed=replaceOre(commodity([[140,1],[0,9]],100,60,9000));
  const quote=ingredientQuote(ore,5,malformed);
  assert.equal(quote.cost,null);assert.equal(quote.knownCost,0);assert.equal(quote.purchased,0);
});
