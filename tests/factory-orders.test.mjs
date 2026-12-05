import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFactoryStore} from '../desktop/factory/storage.mjs';
import {createObservationIndex,mergeObservation} from '../desktop/factory/observations.mjs';

const firstStamp='2026-01-01T10:00:00.000Z',realm={region:'EU',realm:'Home',ruleset:'PvP',faction:'Horde'};
const price=p=>({kind:'c',lowest:p,listed:100,lots:[[p,100]],sold:100,value:p*100});
const req={tools:[],stations:[],min_skill:1,min_level:0,specialization:null,reputation:null,cooldown_group:null};
const recipe={id:'Tailoring:1',name:'Test bolt',profession:'Tailoring',output_id:2,quantity:1,materials:[{item:1,count:3}],
  cooldown_seconds:0,seconds_per_craft:1,requirements:req};
const owner={id:'tailor',account:'User',name:'Tailor',...realm,professions:[{name:'Tailoring',kind:'primary',skill:1}],recipes:{[recipe.id]:'learned'},goldCopper:150};
const entry={id:'cloth',characterId:'tailor',itemId:1,quantity:2,location:'warehouse',source:'manual',binding:'unbound',
  strategicReserve:0,acquisitionUnitCopper:4,updatedAt:firstStamp,market:realm};
const legacy={schemaVersion:3,revision:0,characters:[owner],inventory:[entry],reservations:[],observations:[],chainPlans:[],lastSuccessfulImport:null};
async function setup(t,custom={},r=recipe){
  const catalog={recipes:[r],items:{1:{name:'Cloth',binding:0},2:{name:'Bolt',binding:0}}};
  const book={region:'EU',house_id:113,snapshot_utc:firstStamp,house:'Horde',ruleset:'PvP',items:{1:price(10),2:price(70)}};
  const userData=await mkdtemp(join(tmpdir(),'goblinworks-order-'));t.after(()=>rm(userData,{force:true,recursive:true}));
  const directory=join(userData,'factory');await mkdir(directory);const bytes=JSON.stringify({...legacy,...custom},null,2);
  await writeFile(join(directory,'profile.json'),bytes);
  const store=createFactoryStore({userData,catalog,getMarket:()=>book});let revision=0;
  async function change(action,payload){const d=await store.change(revision,action,payload);revision=d.revision;return d;}
  const save=(key='plan',quantity=2,characterId='tailor',bankerId=null)=>change('saveChain',{id:key,name:'Bolt plan',
    market:{region:'EU',houseId:113,basis:'recent',snapshotUtc:book.snapshot_utc},
    request:{id:key,recipeId:r.id,quantity,characterId,bankerId,mode:'cash'},overheads:{[r.id]:1},reserve:true});
  const approve=(key='plan',id='order')=>change('approveOrder',{id,planId:key});
  const confirm=(op,actualQuantity,actualCash=0,id='order')=>change('confirmOperation',{id,operationId:op.id,actualQuantity,actualCash});
  await store.read();assert.equal(await readFile(join(directory,'profile-schema-3.json'),'utf8'),bytes);
  return {store,save,approve,confirm,change,book,catalog,userData};
}
const held=doc=>doc.reservations.flatMap(r=>r.allocations).reduce((a,r)=>a+r.quantity,0);

test('approval holds stock once and separate gold budgets; actual purchase/craft/list moves goods once, preserves estimate and restart',async t=>{
  const {store,save,approve,confirm,change,book,userData,catalog}=await setup(t);
  await save();let d=await approve();const [p,c,l]=d.orders[0].original.operations;
  assert.equal(held(d),2);assert.equal(d.reservations[0].planId,'order');assert.equal(d.orders[0].commitments[0].amount,42);
  await assert.rejects(approve(),{status:409});
  await assert.rejects(confirm(c,2,2),{status:409});await assert.rejects(confirm(p,4,50),{status:409});
  d=await confirm(p,4,39);assert.equal(d.characters[0].goldCopper,111);assert.equal(held(d),6);
  assert.deepEqual(d.orders[0].commitments,[{characterId:'tailor',amount:2}]);assert.equal(d.inventory.find(e=>e.location==='bags').source,'confirmed');
  const original=structuredClone(d.orders[0].original);
  book.snapshot_utc='2026-01-02T10:00:00.000Z';book.items[1]=price(20);
  d=await change('repriceOrder',{id:'order',snapshotUtc:book.snapshot_utc});
  assert.deepEqual(d.orders[0].original,original);assert.equal(d.orders[0].latest.result.financials.cash,82);
  d=await confirm(c,2,2);assert.equal(held(d),2);assert.equal(d.inventory.filter(e=>e.itemId===1).reduce((n,e)=>n+e.quantity,0),0);
  d=await confirm(l,2);assert.equal(d.orders[0].status,'completed');assert.equal(held(d),0);
  assert.equal(d.inventory.find(e=>e.location==='auction').quantity,2);assert.equal(d.characters[0].goldCopper,109);
  assert.deepEqual(d.orders[0].original,original);assert.equal(d.orders[0].completions.length,3);
  assert.deepEqual(await createFactoryStore({userData,catalog}).read(),d);
  await assert.rejects(confirm(l,2),{status:409});
  const forged=structuredClone(d);forged.orders[0].completions[0].crafts=2;
  await assert.rejects(store.restore(d.revision,forged));
});

test('cash cannot be pooled or double-committed; pause preserves obligations and cancel releases only remaining commitments',async t=>{
  const {save,approve,confirm,change}=await setup(t,{characters:[{...owner,goldCopper:52},{...owner,id:'rich',name:'Rich',goldCopper:10000}]});
  await save();await change('saveOperationsSettings',{settings:{protectedCopper:10}});let d=await approve();
  const buy=d.orders[0].original.operations[0];
  await save('second',1);await assert.rejects(approve('second','second-order'),/confirmed gold/);
  d=await change('setOrderStatus',{id:'order',status:'paused'});assert.equal(d.orders[0].commitments[0].amount,42);
  await assert.rejects(confirm(buy,4,40),/not active/);
  await change('setOrderStatus',{id:'order',status:'approved'});d=await confirm(buy,4,40);
  d=await change('setOrderStatus',{id:'order',status:'cancelled'});assert.equal(held(d),0);
  assert.deepEqual(d.orders[0].commitments,[]);assert.equal(d.inventory.find(e=>e.location==='bags').quantity,4);
  assert.equal(d.characters[0].goldCopper,12);assert.equal(d.characters[1].goldCopper,10000);
});

test('confirmed transfers use actual sender and recipient; stale scans cannot restore used units or duplicate new inventory',async t=>{
  const characters=[owner,{...owner,id:'other',name:'Other'}], inventory=[{...entry,characterId:'other',location:'bags',quantity:6,source:'addon'}];
  const {store,save,approve,confirm,catalog}=await setup(t,{characters,inventory});
  await save();let d=await approve();
  const [send,craft,list]=d.orders[0].original.operations;
  assert.equal(send.type,'transfer');d=await confirm(send,6);
  assert.equal(d.inventory.find(e=>e.id==='cloth').quantity,0);
  assert.equal(d.inventory.find(e=>e.characterId==='tailor').quantity,6);
  const index=createObservationIndex(catalog), character=d.characters[0];
  const observation=(stamp,quantity)=>({guid:'guid',observedAt:stamp,name:'Tailor',realm:'Home',region:'EU',faction:'Horde',professions:[],
    inventory:[{location:'bags',complete:true,observedAt:stamp,items:[{itemId:1,binding:'unbound',quantity}]}]});
  const stats={warnings:[],recipesImported:0,inventoryImported:0,professionsImported:0};
  const apply=(doc,obs)=>mergeObservation(doc,doc.characters.find(o=>o.id===character.id),obs,index,stats,Date.now());
  const stale=structuredClone(d);
  apply(stale,observation(firstStamp,2));assert.equal(stale.inventory.find(i=>i.characterId==='tailor').quantity,6);
  const fresh=new Date(Date.now()+1000).toISOString();
  apply(stale,observation(fresh,6));assert.equal(stale.inventory.filter(e=>e.characterId==='tailor').length,1);
  assert.equal(stale.inventory.find(i=>i.characterId==='tailor').source,'addon');
  const bad=structuredClone(d);apply(bad,observation(fresh,2));assert.ok(bad.observations.find(s=>s.conflictAt));
  assert.equal(bad.inventory.find(i=>i.characterId==='tailor').quantity,6);
  d=await confirm(craft,2,2);d=await confirm(list,2);assert.equal(d.orders[0].status,'completed');assert.equal((await store.read()).revision,d.revision);
});

test('unknown shared cooldown blocks overlapping orders; per-cast confirmation spends one recipe and records actual use',async t=>{
  const timed={...recipe,cooldown_seconds:86400,requirements:{...req,cooldown_group:7}};
  const {save,approve,confirm,change}=await setup(t,{inventory:[{...entry,quantity:12}]},timed);
  await save();let d=await approve();const op=d.orders[0].original.operations[0];
  await save('second');await assert.rejects(approve('second','other'),/competing cooldown/);
  await assert.rejects(confirm(op,1,1),/cooldown|Verify this character/i);
  await change('observeCooldown',{characterId:'tailor',recipeId:recipe.id,nextAvailableAt:firstStamp});
  d=await confirm(op,1,1);assert.equal(d.inventory.find(i=>i.id==='cloth').quantity,9);
  assert.equal(d.orders[0].completions[0].crafts,1);assert.equal(d.cooldownRecords[0].source,'completion');
  assert.equal(Date.parse(d.cooldownRecords[0].nextAvailableAt)-Date.parse(d.cooldownRecords[0].lastUsedAt),86400000);
  await assert.rejects(confirm(op,1,1),/cooldown|Verify this character/i);
});

test('actual overruns fit the total budget, protected gold and remaining overhead; known variable yields have a verified ceiling',async t=>{
  const variable={...recipe,yield_variable:true,yield_max:3};
  const {save,change,confirm,store}=await setup(t,{},variable);
  await save();await change('saveOperationsSettings',{settings:{protectedCopper:100}});
  let d=await change('approveOrder',{id:'order',planId:'plan',budgetCopper:55});
  const [purchase,craft,list]=d.orders[0].original.operations;
  await assert.rejects(confirm(purchase,4,54),/approved total/);
  await assert.rejects(confirm(purchase,4,51),/protected or committed/);
  await assert.rejects(confirm(purchase,4,49),/committed gold/);
  d=await confirm(purchase,4,48);assert.equal(d.characters[0].goldCopper,102);
  await assert.rejects(confirm(craft,7,2),/maximum yield/);
  d=await confirm(craft,6,2);assert.equal(d.characters[0].goldCopper,100);
  assert.equal(held(d),2);assert.equal(d.inventory.find(e=>e.location==='bags'&&e.itemId===2).quantity,6);
  d=await confirm(list,2);assert.equal(held(d),0);
  assert.equal(d.inventory.find(e=>e.itemId===2&&e.location==='bags').quantity,4);
  assert.deepEqual(await store.read(),d);
});

test('binding rules override a mismatched auction quote and saved orders cannot list bound output',async t=>{
  const {save,approve,confirm,change,catalog,store}=await setup(t,{inventory:[{...entry,quantity:6}]});
  await save();let d=await approve();
  const [craft,list]=d.orders[0].original.operations;
  catalog.items[2].binding=1;
  d=await confirm(craft,2,2);
  assert.equal(d.inventory.find(e=>e.itemId===2).binding,'soulbound');
  await assert.rejects(confirm(list,2),/permit auction listing/);
  assert.deepEqual(await store.read(),d);
  await change('setOrderStatus',{id:'order',status:'cancelled'});
  d=await save('bound',1);
  const result=d.chainPlans.find(p=>p.id==='bound').result;
  assert.equal(result.financials.revenue,0);assert.deepEqual(result.sales,[]);
  assert.equal(result.operations.some(op=>op.type==='list'),false);
  assert.match(result.warnings.join(' '),/stay with the crafter/);
});

test('blank actual time is assigned by the desktop transaction, explicit local time uses the selected timezone',async()=>{
  const {actualCompletion}=await import('../public/factory/operations/display.js');
  const data=new FormData();data.set('quantity','2');data.set('at','');
  assert.deepEqual(actualCompletion(data,'Europe/Amsterdam'),{actualQuantity:2});
  data.set('at','2026-07-26T14:30');data.set('cash','0');
  assert.deepEqual(actualCompletion(data,'Europe/Amsterdam'),{actualQuantity:2,actualCash:0,at:'2026-07-26T12:30:00.000Z'});
});
