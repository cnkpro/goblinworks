import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFactoryStore} from '../desktop/factory/storage.mjs';
import {schemaVersion} from '../desktop/factory/validation.mjs';

const market={region:'EU',house_id:113,snapshot_utc:'2026-02-01T10:00:00Z',house:'Horde',ruleset:'PvP',items:{}};
for(const [id,p] of [[1,10],[2,50]])market.items[id]={kind:'c',lowest:p,listed:100,lots:[[p,100]],sold:100,value:p*100};
const marketKey={region:'EU',houseId:113,basis:'recent',snapshotUtc:market.snapshot_utc};
const recipe={id:'Tailoring:1',name:'Practice bolt',profession:'Tailoring',output_id:2,quantity:1,materials:[{item:1,count:3}],
  cooldown_seconds:0,requirements:{tools:[],stations:[],min_skill:1,min_level:0,specialization:null,reputation:null,cooldown_group:null}};
const catalog={recipes:[recipe],items:{1:{name:'Cloth',binding:0},2:{name:'Bolt',binding:0}}};
const owner={id:'tailor',account:'User',name:'Tailor',region:'EU',realm:'Home',ruleset:'PvP',faction:'Horde',
  professions:[{name:'Tailoring',kind:'primary',skill:1}],recipes:{[recipe.id]:'learned'}};
const inventory={id:'cloth',characterId:'tailor',itemId:1,quantity:8,location:'warehouse',source:'manual',binding:'unbound',
  strategicReserve:2,acquisitionUnitCopper:null,updatedAt:market.snapshot_utc,market:{region:'EU',realm:'Home',ruleset:'PvP',faction:'Horde'}};
const legacy={schemaVersion:2,revision:7,characters:[owner],inventory:[inventory],reservations:[],observations:[],lastSuccessfulImport:null};
const save=(id,quantity,patch={})=>({id,name:'Bolt plan',market:marketKey,request:{recipeId:recipe.id,quantity,mode:'cash',characterId:'tailor'},reserve:true,...patch});
async function setup(t){
  const userData=await mkdtemp(join(tmpdir(),'goblinworks-chain-'));
  t.after(()=>rm(userData,{force:true,recursive:true}));
  const directory=join(userData,'factory');
  await mkdir(directory);
  const bytes=JSON.stringify(legacy,null,2);await writeFile(join(directory,'profile.json'),bytes);
  const store=createFactoryStore({userData,catalog,getMarket:()=>market});
  return {directory,bytes,store,userData};
}

test('migration preserves v2 bytes, warehouse and revision; saved recipe, original quote and holds survive restart',async t=>{
  const {store,directory,bytes,userData}=await setup(t);
  const migrated=await store.read();assert.equal(migrated.schemaVersion,schemaVersion);assert.equal(migrated.revision,7);
  assert.deepEqual(migrated.chainPlans,[]);assert.equal(migrated.inventory[0].quantity,8);
  assert.equal(await readFile(join(directory,'profile-schema-2.json'),'utf8'),bytes);
  const doc=await store.change(7,'saveChain',save('plan',2));
  assert.deepEqual(doc.reservations[0].allocations,[{inventoryId:'cloth',characterId:'tailor',quantity:6}]);
  const result=doc.chainPlans[0].result;assert.equal(result.financials.cash,0);assert.equal(result.financials.historical,null);
  assert.deepEqual(result.operations.map(o=>o.type),['craft','list']);
  assert.deepEqual(await createFactoryStore({userData,catalog}).read(),doc);
  assert.deepEqual((await store.restore(doc.revision,legacy)).chainPlans,[]);
});

test('amend, duplicate, delete and release only affect physically allocated stock; no future production enters inventory',async t=>{
  const {store}=await setup(t);
  let d=await store.change(7,'saveChain',save('a',2));
  d=await store.change(d.revision,'saveChain',save('a',1));
  assert.equal(d.reservations[0].allocations[0].quantity,3);
  d=await store.change(d.revision,'saveChain',save('b',2));
  assert.equal(d.reservations.length,2);
  assert.equal(d.chainPlans[1].result.financials.cash,30);
  assert.deepEqual(d.reservations.map(h=>h.allocations[0].quantity),[3,3]);
  assert.equal(d.inventory.length,1);assert.equal(d.inventory[0].quantity,8);
  d=await store.change(d.revision,'deleteChain',{id:'a'});
  assert.deepEqual(d.reservations.map(r=>r.planId),['b']);
  d=await store.change(d.revision,'releaseChain',{id:'b'});
  assert.equal(d.reservations.length,0);assert.equal(d.chainPlans.length,1);
});

test('save recomputes the visible calculation and rejects stale books, stale revisions and forged reservations atomically',async t=>{
  const {store}=await setup(t);
  const d=await store.change(7,'saveChain',save('a',1));
  const result=structuredClone(d.chainPlans[0].result);result.allocations[0].quantity=8;
  await assert.rejects(store.change(8,'saveChain',save('a',1,{result})),{status:409});
  await assert.rejects(store.change(8,'saveChain',save('a',1,{market:{...marketKey,snapshotUtc:'2020-01-01T00:00:00Z'}})),{status:409});
  await assert.rejects(store.change(7,'deleteChain',{id:'a'}),{status:409});
  await assert.rejects(store.change(8,'reservePlan',{planId:'a'}),{status:409});
  const imported=structuredClone(d);
  imported.chainPlans[0].result.operations[0].dependsOn=['missing'];
  await assert.rejects(store.restore(8,imported),{status:400});
  const changed=structuredClone(d); changed.reservations[0].allocations[0].quantity--;
  await assert.rejects(store.restore(8,changed),{status:409});
  assert.deepEqual(await store.read(),d);
});
