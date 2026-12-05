import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildChain,compareChains} from '../public/factory/manufacturing/chain.js';
import {recipeGraph} from '../public/factory/manufacturing/graph.js';
const time='2026-03-01T10:00:00.000Z',now=Date.parse(time);
const realm={region:'EU',realm:'Fixture Realm',ruleset:'PvP',faction:'Horde'};
const requirement={min_skill:1,tools:[],stations:[],cooldown_group:null,min_level:0,reputation:null,specialization:null};
const recipe=(id,out,materials,q=1,change={})=>({id,name:id,profession:id.split(':')[0],output_id:out,materials:materials.map(([item,count])=>({item,count})),quantity:q,seconds_per_craft:2,cooldown_seconds:0,requirements:requirement,...change});
const root=recipe('Tailoring:1',1,[[2,2],[3,2],[5,1]]);
const first=recipe('Alchemy:2',2,[[4,2],[6,1]]);
const second=recipe('Tailoring:3',3,[[4,1],[6,1]]);
const third=recipe('Enchanting:4',4,[[5,1]],3,{yield_variable:true});
const alt=recipe('Alchemy:5',2,[[7,5]]);
const recipes=[root,first,second,third,alt];
const person=(id,profession,over={})=>({...realm,id,name:id,account:'A',professions:[{name:profession,skill:300}],tools:[],stations:[],recipes:Object.fromEntries(recipes.filter(r=>r.profession===profession).map(r=>[r.id,'learned'])),...over});
const chars=[person('tailor','Tailoring'),person('alch','Alchemy'),person('ench','Enchanting'),person('bank','Banker'),person('remote','Enchanting',{realm:'Elsewhere'})];
const quote=(price,qty=10000,sold=10000)=>({kind:'c',lowest:price,listed:qty,lots:[[price,qty]],sold,value:price*sold});
const catalog={recipes,items:Object.fromEntries(Array.from({length:7},(_,i)=>[i+1,{name:'Item '+(i+1),binding:0}])),vendors:{6:{unitCopper:3,source:'Verified test vendor'}}};
const market={...realm,house:'Horde',house_id:113,snapshot_utc:time,items:{1:quote(500),2:quote(60),3:quote(80),4:quote(13),5:quote(10),6:quote(9),7:quote(90)}};
const stock=(id,itemId,quantity,characterId='bank',over={})=>({id,itemId,quantity,characterId,market:realm,source:'manual',binding:'unbound',location:'warehouse',strategicReserve:0,acquisitionUnitCopper:null,...over});
const doc={characters:chars,inventory:[],reservations:[]};
const req={recipeId:root.id,quantity:1,mode:'make',choices:{},characterId:'tailor'};
const args={catalog,market,doc,plan:req,basis:'recent',now};
test('recursive multi-character bill rounds guaranteed yields, reuses surplus, prices shared leaves and counts external sales once',()=>{
  const result=buildChain({...args,overheads:{[root.id]:7},market:{...market,items:{...market.items,5:{...quote(10),lots:[[10,1],[50,20]]}}}});
  assert.deepEqual(result.blockers,[]);
  assert.equal(result.operations.filter(o=>o.recipeId===third.id).reduce((s,o)=>s+o.crafts,0),2);
  assert.ok(result.components.some(c=>c.projectedUsed===2));
  assert.deepEqual(result.shopping.map(r=>[r.itemId,r.quantity,r.cost]).sort((a,b)=>a[0]-b[0]),[[5,3,110],[6,4,12]]);
  assert.equal(result.financials.cash,129);assert.equal(result.financials.revenue,475);assert.equal(result.financials.profit,346);
  assert.ok(result.warnings.some(s=>s.includes('minimum')));assert.ok(result.transfers.length>=2);
  const seen=new Set();for(const op of result.operations){for(const id of op.dependsOn)assert.ok(seen.has(id));seen.add(op.id);}
  assert.deepEqual(result.surplus,[]);
});
test('fully owned intermediates skip upstream production; allocation respects real realms, bindings, active holds and strategic reserves',()=>{
  const other=stock('foreign',2,500,'remote',{market:{...realm,realm:'Elsewhere'}});
  const inventory=[stock('eligible',2,6,'bank',{strategicReserve:2,acquisitionUnitCopper:1}),stock('bound',2,5,'bank',{binding:'soulbound'}),other];
  const d={...doc,inventory,reservations:[{planId:'other',allocations:[{inventoryId:'eligible',quantity:2,characterId:'alch'}]}]};
  const r=buildChain({...args,doc:d});assert.deepEqual(r.allocations,[{inventoryId:'eligible',quantity:2,characterId:'tailor'}]);
  assert.ok(!r.operations.some(o=>o.recipeId===first.id));assert.equal(r.financials.historical,2);
  assert.equal(r.financials.opportunity,114);assert.equal(r.financials.economicCost,r.financials.cash+114);
  assert.ok(r.transfers.some(t=>t.stock[0]?.inventoryId==='eligible'));
});
test('economic and cash modes compare owned material against a cheaper verified vendor or sale alternative',()=>{
  const simple=recipe('Tailoring:11',1,[[6,2]]);
  const a={...args,catalog:{...catalog,recipes:[simple]},plan:{...req,recipeId:simple.id},doc:{...doc,characters:[{...chars[0],recipes:{[simple.id]:'learned'}}],inventory:[stock('dye',6,2,'tailor')]}};
  const cash=buildChain({...a,plan:{...a.plan,mode:'cash'}}),econ=buildChain({...a,plan:{...a.plan,mode:'economic'}});
  assert.equal(cash.financials.cash,0);assert.equal(cash.financials.historical,null);
  assert.equal(econ.financials.cash,6);assert.deepEqual(econ.allocations,[]);
  assert.ok(econ.financials.profit>cash.financials.profit);assert.equal(econ.financials.replacement,6);
  assert.deepEqual(compareChains(a).map(x=>x.mode),['buy','make','cash','economic']);
});
test('manual alternate producer, whole output, and only explicitly selected surplus goes to auction',()=>{
  const rr=recipe('Alchemy:20',2,[[7,1]],3);
  const a={...args,catalog:{...catalog,recipes:[...recipes,rr]},doc:{...doc,characters:chars.map(c=>c.id==='alch'?{...c,recipes:{...c.recipes,[rr.id]:'learned'}}:c)},
    plan:{...req,mode:'manual',choices:{2:{method:'make',recipeId:rr.id,characterId:'alch'}}}};
  const r=buildChain(a);assert.ok(r.operations.some(o=>o.recipeId===rr.id&&o.crafts===1));assert.equal(r.surplus[0].quantity,1);
  assert.deepEqual(r.sales.map(s=>s.itemId),[1]);
  const sell=buildChain({...a,plan:{...a.plan,sellSurplus:[2]}});assert.equal(sell.sales.find(s=>s.itemId===2).quantity,1);
});
test('cycles, retired inputs, incomplete prices and manual gathering remain visible and unpriced',()=>{
  const cycle=recipe('Alchemy:2',2,[[1,1]]);
  const a={...args,catalog:{...catalog,recipes:[root,cycle]},plan:{...req,mode:'manual',choices:{2:{method:'make',recipeId:cycle.id},1:{method:'make',recipeId:root.id}}}};
  const c=buildChain(a);assert.match(c.blockers.join(' '),/Circular/);assert.equal(c.financials.cash,null);
  assert.equal(buildChain({...a,plan:{...req,recipeId:'Retired:9'}}).financials.revenue,null);
  const g=buildChain({...args,plan:{...req,choices:{5:{method:'gather'}}}});assert.equal(g.financials.cash,null);assert.ok(g.operations.some(o=>o.type==='gather'));
  const sparse=buildChain({...args,plan:{...req,mode:'buy'},market:{...market,items:{...market.items,2:{...quote(10),lots:[[10,1]]}}}});
  assert.equal(sparse.shopping.find(r=>r.itemId===2).covered,1);assert.equal(sparse.financials.profit,null);
});
test('verified Forever device uses its actual min skill, tool, category and pinned production action',()=>{
  const real=JSON.parse(readFileSync(new URL('../public/assets/catalog.json',import.meta.url)));
  const action=real.actions.find(a=>a.tool_item_id===15846);
  const char=person('lw','Leatherworking',{professions:[{name:'Leatherworking',skill:250}],tools:['Salt Shaker'],stations:['Tanning Rack'],cooldowns:{['group:'+action.requirements.cooldown_group]:time},recipes:{'Leatherworking:19047':'learned'}});
  const r=buildChain({doc:{...doc,characters:[char]},catalog:real,market,now,plan:{recipeId:'Leatherworking:19047',quantity:2,mode:'make',characterId:'lw'}});
  assert.equal(recipeGraph(real),recipeGraph(real));assert.equal(action.id,'Action:19566');
  const op=r.operations.find(o=>o.recipeId===action.id);assert.ok(op);assert.deepEqual(op.blockers,[]);assert.equal(op.cooldownGroup,791);
});
test('a same-account physical lot preserves the warehouse transfer rules and an incomplete output cannot be sold',()=>{
  const simple=recipe('Tailoring:11',1,[[6,2]]);
  const a={...args,catalog:{...catalog,recipes:[simple],items:{...catalog.items,6:{name:'Account material',binding:0}}},
    plan:{...req,recipeId:simple.id},doc:{...doc,characters:[{...chars[0],recipes:{[simple.id]:'learned'}},chars[3]],
      inventory:[stock('linked',6,2,'bank',{binding:'account-bound'})]}};
  const r=buildChain(a);
  assert.deepEqual(r.blockers,[]);assert.equal(r.allocations[0].quantity,2);assert.equal(r.transfers.length,1);
  assert.equal(r.financials.opportunity,0);
  const restricted=buildChain({...a,catalog:{...a.catalog,items:{...a.catalog.items,6:{binding:4}}}});
  assert.deepEqual(restricted.allocations,[]);
  const broken=buildChain({...a,catalog:{...a.catalog,recipes:[{...simple,quantity:null}]}});
  assert.equal(broken.financials.revenue,null);assert.deepEqual(broken.sales,[]);
});
test('a known future cooldown is a timed dependency and an unconfirmed cooldown stays blocked',()=>{
  const future=new Date(now+7200000).toISOString();
  const cooldown={...root,cooldown_seconds:86400,requirements:{...requirement,cooldown_group:87}};
  const a={...args,catalog:{...catalog,recipes:[cooldown],actions:[]}};
  const unavailable=buildChain(a);assert.ok(unavailable.blockers.some(b=>/Cooldown readiness/.test(b)));
  const waiting=buildChain({...a,doc:{...doc,characters:chars.map(c=>c.id==='tailor'?{...c,cooldowns:{'group:87':future}}:c)}});
  assert.deepEqual(waiting.blockers,[]);assert.equal(waiting.cooldownOperations[0].readyAt,future);
});
