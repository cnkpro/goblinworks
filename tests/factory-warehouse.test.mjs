import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allocateRequirements,classifyItem,createWarehouseIndex,reverseOpportunities,valueInventory,valueInventoryGroup} from '../public/factory/warehouse.js';
import {calculatePlan,calculateWarehousePlan} from '../public/plan.js';

const realm={region:'EU',realm:'Home',ruleset:'PvP',faction:'Alliance'};
const instant='2026-02-01T10:00:00Z';
const req={min_skill:1,min_level:0,specialization:null,reputation:null,tools:[],stations:[],cooldown_group:null};
const recipe=(n,output,inputs)=>({id:'Tailoring:'+n,name:'Recipe '+n,profession:'Tailoring',output_id:output,quantity:1,materials:inputs.map(([item,count])=>({item,count})),cooldown_seconds:0,requirements:req});
const shirt=recipe(1,3,[[1,4],[2,1]]),vest=recipe(2,4,[[1,3]]),bolt=recipe(3,2,[[5,2]]);
const recipes=[shirt,vest,bolt];
const catalog={recipes,items:Object.fromEntries([1,2,3,4,5].map(i=>[i,{name:'Item '+i,binding:0,class_name:i===3?'Armor':'Trade Goods'}]))};
const quote=(price,sold=50,qty=50)=>({kind:'c',lowest:price,listed:qty,lots:[[price,qty]],sold,value:price*sold});
const market={...realm,house:'Alliance',house_id:110,snapshot_utc:instant,items:{1:quote(10),2:quote(30),3:quote(200),4:quote(100),5:quote(2)}};
const character=(id,change={})=>({...realm,id,name:id,account:'A',professions:[{name:'Tailoring',skill:1}],recipes:Object.fromEntries(recipes.map(r=>[r.id,'learned'])),...change});
const chars=[character('main'),character('bank'),character('alt'),character('visitor',{realm:'Elsewhere'})];
const entry=(id,itemId,characterId,quantity,patch={})=>({id,itemId,characterId,quantity,market:realm,source:'manual',binding:'unbound',
  location:'warehouse',acquisitionUnitCopper:null,updatedAt:instant,strategicReserve:0,...patch});
const factory=(inventory=[],reservations=[])=>({characters:chars,inventory,reservations});
const state=(lines,assignments={},extras={})=>({lines,assignments,stock:{},methods:{},...extras});
const plan=(s,doc)=>calculateWarehousePlan(s,catalog,market,'recent',doc);

test('warehouse classification and reverse index use real Forever dependencies',()=>{
  const data=JSON.parse(readFileSync(new URL('../public/assets/catalog.json',import.meta.url)));
  const index=createWarehouseIndex(data);
  assert.ok(index.byIngredient.get(8170).some(r=>r.id==='Enchanting:17181'));
  assert.ok(index.byIngredient.get(12810).some(r=>r.id==='Blacksmithing:16994'));
  assert.ok(classifyItem(8170,data,index).includes('Raw materials')||classifyItem(8170,data,index).includes('Intermediate components'));
  assert.ok(classifyItem(12810,data,index).includes('Intermediate components'));
  assert.ok(classifyItem(15054,data,index).includes('Equipment'));
});
test('historical, replacement, liquidation and cash use distinct evidence and pooled depth',()=>{
  const e=entry('a',1,'main',4,{acquisitionUnitCopper:2});
  const m={...market,items:{...market.items,1:{...quote(10,6,9),lots:[[10,3],[20,6]]}}};
  assert.deepEqual(valueInventory(e,catalog,m),{historical:8,replacement:50,liquidation:38,reason:''});
  const both=valueInventoryGroup([e,{...e,id:'b',characterId:'bank'}],catalog,m);
  assert.equal(both.replacement,130);assert.equal(both.liquidation,null);assert.equal(both.historical,16);
  assert.equal(valueInventory({...e,binding:'soulbound'},catalog,m).liquidation,null);
  assert.equal(valueInventory({...e,binding:'unknown'},catalog,m).liquidation,null);
  assert.equal(valueInventory(e,{...catalog,items:{1:{binding:null}}},m).liquidation,null);
  assert.equal(valueInventory({...e,acquisitionUnitCopper:null},catalog,m).historical,null);
  assert.equal(valueInventory(e,catalog,{...m,region:'NA'}).replacement,null);
});
test('reverse opportunity compares one actual craft with sale of the selected raw units',()=>{
  const doc=factory([entry('leather',1,'bank',6,{strategicReserve:1}),entry('held',2,'alt',8,{binding:'soulbound'})]);
  const rows=reverseOpportunities({itemId:1,character:chars[0],doc,catalog,market,index:createWarehouseIndex(catalog),basis:'recent',overheads:{[shirt.id]:7}});
  const r=rows.find(x=>x.recipe.id===shirt.id);
  assert.equal(r.available,5);assert.equal(r.required,4);assert.deepEqual(r.missing,[{itemId:2,required:1,available:0,missing:1}]);
  assert.equal(r.cash,37);assert.equal(r.proceeds,190);assert.equal(r.profit,113);assert.equal(r.rawNet,38);assert.equal(r.vsRaw,115);assert.equal(r.demand,50);
  assert.equal(r.eligibility.eligible,true);
  assert.deepEqual(reverseOpportunities({itemId:1,character:chars[0],doc,catalog,market:{...market,region:'NA'},index:createWarehouseIndex(catalog)}),[]);
});
test('allocate bound stock to its owner before competing for unbound stock, once per lot',()=>{
  const limited=factory([entry('trade',1,'main',3),entry('own',1,'main',3,{binding:'soulbound'}),entry('mail',1,'bank',3,{location:'mail'}),entry('auction',1,'bank',3,{location:'auction'})]);
  const needs=['main','alt','visitor'].map(characterId=>({characterId,itemId:1,quantity:3}));
  const {allocations,remaining}=allocateRequirements(needs,limited,{catalog});
  assert.deepEqual(allocations.map(a=>[a.inventoryId,a.characterId,a.quantity]),[['own','main',3],['trade','alt',3]]);
  assert.deepEqual(remaining.map(r=>r.missing),[0,0,3]);
  const restricted=allocateRequirements([needs[1]],limited,{catalog:{items:{1:{binding:null}}}});
  assert.equal(restricted.allocations.length,0);
});
test('mixed assigned, unassigned and foreign-realm lines use only eligible recipients',()=>{
  const doc=factory([entry('leather',1,'bank',7)]);
  const p=plan(state({[shirt.id]:1,[vest.id]:1},{[shirt.id]:'main'}),doc);
  assert.equal(p.allocations[0].quantity,4);assert.equal(p.shopping.find(m=>m.id===1).buy,3);
  assert.equal(plan(state({[shirt.id]:1},{[shirt.id]:'visitor'}),doc).allocations.length,0);
  assert.equal(plan(state({[shirt.id]:1}),doc).allocations.length,0);
  const x=plan(state({[shirt.id]:1},{[shirt.id]:'main'},{stock:{'EU:110':{1:2}}}),doc);
  assert.equal(x.allocations.length,0);assert.equal(x.shopping.find(m=>m.id===1).owned,2);
  assert.equal(x.cash,50);assert.equal(x.fullCost,70);
  const g=state({[shirt.id]:1});
  assert.equal(plan(g,doc).cash,calculatePlan(g,catalog,market,'recent').cash);
});
test('reserve only missing direct and one-tier inputs after deterministic surplus and owned components',()=>{
  const doc=factory([entry('cloth',5,'bank',20),entry('bolts',2,'main',1),entry('other',1,'main',5)]);
  const p=plan(state({[shirt.id]:2},{[shirt.id]:'main'},{methods:{2:bolt.id}}),doc);
  assert.equal(p.components.find(c=>c.id===2).runs,1);
  assert.deepEqual(Object.fromEntries(p.allocations.map(a=>[a.itemId,a.quantity])),{1:5,2:1,5:2});
  assert.equal(p.cash,30);assert.equal(p.fullCost,114);
  assert.equal(p.shopping.find(m=>m.id===5).buy,0);
});
test('reservations cap available inventory; an approved plan can only reuse the exact held lots and recipient',()=>{
  const inventory=[entry('cloth',1,'main',5,{strategicReserve:1}),entry('new',1,'bank',4)];
  const hold={planId:'p1',allocations:[{inventoryId:'cloth',characterId:'main',quantity:3}]};
  const doc=factory(inventory,[hold]);
  const selected=state({[shirt.id]:1},{[shirt.id]:'main'});
  const other=plan(selected,doc);
  assert.equal(other.allocations.find(a=>a.inventoryId==='cloth').quantity,1);
  const approved=plan({...selected,approval:'p1'},doc);
  assert.deepEqual(approved.allocations.map(a=>[a.inventoryId,a.quantity]),[['cloth',3]]);
  assert.equal(approved.shopping.find(i=>i.id===1).buy,1);
});
test('dependent chains across different assignments withhold cash and reservation approval',()=>{
  const doc=factory([entry('cloth',5,'bank',3)]);
  const p=plan(state({[bolt.id]:1,[shirt.id]:1},{[bolt.id]:'alt',[shirt.id]:'main'}),doc);
  assert.equal(p.cash,null);assert.equal(p.profit,null);assert.match(p.planningIssues.join(' '),/transfers/);
});

test('a known bound intermediate can be used by the same verified character',()=>{
  const bound={...catalog,items:{...catalog.items,2:{...catalog.items[2],binding:1}}};
  const s=state({[bolt.id]:1,[shirt.id]:1},{[bolt.id]:'main',[shirt.id]:'main'});
  const p=calculateWarehousePlan(s,bound,market,'recent',factory());
  assert.deepEqual(p.planningIssues,[]);assert.equal(p.proceeds,190);assert.equal(p.cash,44);
  assert.equal(calculatePlan({...s,assignments:{}},bound,market,'recent').cash,null);
});

test('a later observed shortage quarantines stale addon valuations, availability and reservations',()=>{
  const entryA=entry('a',1,'main',4,{source:'addon',location:'bags',acquisitionUnitCopper:2});
  const entryB=entry('b',1,'main',1,{acquisitionUnitCopper:2});
  const doc={...factory([entryA,entryB]),observations:[{characterId:'main',location:'bags',complete:false,conflictAt:instant}]};
  const item=valueInventory(entryA,catalog,market,'recent',doc);
  assert.equal(item.liquidation,null);assert.equal(item.replacement,null);assert.match(item.reason,/shortage/);
  const grouped=valueInventoryGroup([entryA,entryB],catalog,market,'recent',doc);
  assert.equal(grouped.liquidation,null);assert.equal(grouped.liquidationKnown,10);assert.equal(grouped.historical,null);
  assert.deepEqual(plan(state({[shirt.id]:1},{[shirt.id]:'main'}),doc).allocations.map(a=>a.inventoryId),['b']);
});
test('warehouse components replacing a subcraft release reagent demand already met by an explicit output',()=>{
  const yarn={...recipe(8,3,[[1,1]]),quantity:2},lace=recipe(9,4,[[3,2]]),coat=recipe(10,5,[[3,1],[4,3]]);
  const recipes=[yarn,lace,coat],data={...catalog,recipes};
  const known=Object.fromEntries(recipes.map(r=>[r.id,'learned']));
  const doc={...factory([entry('owned-lace',4,'main',3),entry('spare-yarn',3,'main',3)]),characters:[character('main',{recipes:known})]};
  const s=state({[yarn.id]:1,[coat.id]:1},{[yarn.id]:'main',[coat.id]:'main'},{methods:{4:lace.id}});
  const p=calculateWarehousePlan(s,data,market,'ask',doc);
  assert.deepEqual(p.allocations.map(a=>[a.inventoryId,a.quantity]),[['owned-lace',3]]);
  assert.equal(p.shopping.some(m=>m.id===3),false);
  assert.equal(p.components.find(c=>c.id===4).runs,0);
});
