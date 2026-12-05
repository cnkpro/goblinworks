import test from 'node:test';
import assert from 'node:assert/strict';
import {listedRecipes} from '../public/factory/knowledge.js';
import {characterOpportunities} from '../public/factory/opportunities.js';
import {priceRecipe} from '../public/production.js';
import {dashboardNumbers} from '../public/factory/dashboard.js';

const requirements={min_skill:10,min_level:null,reputation:null,specialization:null,tools:[],stations:[],cooldown_group:null};
const recipe=(id,name,out)=>({id:'Cooking:'+id,spell_id:id,profession:'Cooking',name,output_id:out,quantity:1,materials:[{item:1,count:2}],cooldown_seconds:0, requirements});
const known=recipe(10,'Soup',2), missing=recipe(11,'More soup',3), unrecorded=recipe(12,'Stew',4);
const cooldown={...recipe(13,'Daily stew',5),cooldown_seconds:3600};
const catalog={recipes:[known,missing,unrecorded,cooldown],items:Object.fromEntries([1,2,3,4,5].map(n=>[n,{name:'Item '+n,binding:0}]))};
const market={region:'EU',house_id:110,snapshot_utc:'2026-03-01T10:00:00Z',items:Object.fromEntries([1,2,3,4,5].map(n=>{
  const price=n===1?10:100;
  return [n,{kind:'c',lowest:price,listed:10,sold:10,value:price*10,lots:[[price,10]]}];
}))};
const character={id:'a',region:'EU',ruleset:'PvP',faction:'Alliance',professions:[{name:'Cooking',skill:50}],recipes:{
  [known.id]:'learned',[missing.id]:'not-learned',[cooldown.id]:'learned','Cooking:999':'learned'
}};

test('recipe directory retains unmatched IDs and distinguishes retired records from the current catalog',()=>{
  const list=listedRecipes(catalog,character);
  assert.equal(list.length,5);
  assert.ok(list.find(r=>r.id==='Cooking:999').retired);
  assert.equal(list.find(r=>r.id===known.id),known);
});

test('opportunity groups use checked eligibility, pricing engine overheads, and explicitly unlearned recipes',()=>{
  const overheads={[known.id]:13};
  const result=characterOpportunities(character,catalog,market,{overheads});
  assert.equal(result.known.length,2);
  assert.equal(result.profitable.length,2);
  assert.deepEqual(result.eligible.map(r=>r.recipe.id),[known.id]);
  assert.equal(result.eligible[0].row.profit_copper,priceRecipe(known,catalog,market,{extraCostPerCraft:13}).profit_copper);
  assert.deepEqual(result.cooldowns.map(r=>r.recipe.id),[cooldown.id]);
  assert.deepEqual(result.missing.map(r=>r.recipe.id),[missing.id]);
  assert.equal(characterOpportunities(character,catalog,{...market,region:'NA'}).profitable.length,0);
  assert.equal(characterOpportunities(character,catalog,null).known.length,2);
  assert.equal(characterOpportunities(character,catalog,null).profitable.length,0);
});


test('dashboard preserves unknown gold and groups inventory on one market before testing inferred demand',()=>{
  const owner={...character,goldCopper:0,name:'One',account:'A',realm:'Home',roles:[],cooldowns:{}};
  const alt={...owner,id:'b',name:'Two',goldCopper:null,region:'NA',recipes:{}};
  const entry=id=>({id,itemId:2,characterId:owner.id,quantity:7,binding:'unbound',acquisitionUnitCopper:null,
    market:{region:'EU',ruleset:'PvP',faction:'Alliance',realm:'Home'},strategicReserve:0,location:'warehouse'});
  const book={...market,house:'Alliance',ruleset:'PvP'};
  const doc={characters:[owner,alt],inventory:[entry('x'),entry('y')],reservations:[]};
  const output=dashboardNumbers(doc,catalog,{markets:[book]}, {basis:'recent'});
  assert.equal(output.gold,0);assert.equal(output.balances,1);
  assert.equal(output.missingBooks,1);assert.equal(output.known,3);
  assert.equal(output.liquidation,null);assert.equal(output.incomplete,1);
  assert.equal(output.lastMarket,Date.parse(market.snapshot_utc));
  const withDraft=dashboardNumbers(doc,catalog,{markets:[book]}, {basis:'ask',scope:{region:'EU',ruleset:'PvP',house:'Alliance'},
    plan:{lines:{[known.id]:1},assignments:{},stock:{},methods:{}}});
  assert.equal(withDraft.liquidation,1330);assert.equal(withDraft.missing[0].buy,2);
});
