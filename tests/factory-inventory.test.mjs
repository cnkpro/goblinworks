import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFactoryStore} from '../desktop/factory/storage.mjs';
import {schemaVersion} from '../desktop/factory/validation.mjs';
import {availableStock,canUseStock} from '../public/factory/stock.js';

async function temporary(t) {
  const dir=await mkdtemp(join(tmpdir(),'goblinworks-stock-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
const catalog={items:{8170:{binding:0}}};
const base={account:'Fixture',name:'Forester',region:'EU',realm:'Fixture Realm',ruleset:'PvP',faction:'Horde'};
const price={itemId:8170,quantity:10,location:'bags',binding:'unbound',acquisitionUnitCopper:null,strategicReserve:2};
async function setup(t) {
  const userData=await temporary(t);
  const store=createFactoryStore({userData,catalog});
  const first=await store.change(0,'saveCharacter',{character:base});
  const owner=first.characters[0];
  const second=await store.change(1,'saveCharacter',{character:{...base,name:'Tanner'}});
  const recipient=second.characters[1];
  const doc=await store.change(2,'saveInventory',{entry:{...price,characterId:owner.id}});
  return {store,userData,owner,recipient,doc,entry:doc.inventory[0]};
}
const reserve=(entry,recipient,quantity,planId='fixture')=>({planId,label:'Rugged Leather',allocations:[
  {inventoryId:entry.id,characterId:recipient.id,quantity}]});

test('opening a v1 roster migrates it atomically, preserves the original, and supports importing old exports',async t=>{
  const dir=await temporary(t);
  await mkdir(join(dir,'factory'));
  const v1={schemaVersion:1,revision:13,characters:[{...base,id:'p1',recipes:{'Tailoring:18560':'learned'},goldCopper:0}]};
  const text=JSON.stringify(v1,null,2);
  await writeFile(join(dir,'factory','profile.json'),text);
  const store=createFactoryStore({userData:dir});
  const doc=await store.read();
  assert.equal(doc.schemaVersion,schemaVersion);assert.equal(doc.revision,13);
  assert.equal(doc.characters[0].goldCopper,0);assert.equal(doc.characters[0].gameGuid,null);
  assert.deepEqual(doc.characters[0].recipes,v1.characters[0].recipes);
  assert.deepEqual(doc.observations,[]);assert.equal(doc.lastSuccessfulImport,null);
  assert.equal(await readFile(join(dir,'factory','profile-schema-1.json'),'utf8'),text);
  assert.equal(JSON.parse(await readFile(join(dir,'factory','profile.json'))).schemaVersion,schemaVersion);
  const restored=await store.restore(13,{...v1,characters:[]});
  assert.equal(restored.schemaVersion,schemaVersion);assert.equal(restored.revision,14);
});

test('stock allocation requires an active exact market, transferable binding and a released location',async t=>{
  const {doc,entry,recipient,owner}=await setup(t);
  assert.equal(canUseStock(entry,recipient,doc),true);
  assert.equal(availableStock(entry,doc),8);
  for(const [key,value] of [['region','NA'],['realm','Other'],['ruleset','PvE'],['faction','Alliance'],['archived',true]])
    assert.equal(canUseStock(entry,{...recipient,[key]:value},doc),false);
  for(const binding of ['soulbound','unknown']) {
    assert.equal(canUseStock({...entry,binding},recipient,doc),false);
    assert.equal(canUseStock({...entry,binding},owner,doc),true);
  }
  const account={...entry,binding:'account-bound'};
  assert.equal(canUseStock(account,recipient,doc),true);
  assert.equal(canUseStock(account,{...recipient,account:'Another'},doc),false);
  assert.equal(canUseStock(account,{...recipient,gameAccount:'Actual'},doc),false);
  for(const location of ['auction','mail'])assert.equal(canUseStock({...entry,location},owner,doc),false);
});

test('concurrent approvals conserve strategic and plan reserves, support exact amendments and release',async t=>{
  const {store,userData,entry,recipient,owner}=await setup(t);
  const attempts=await Promise.allSettled(['p1','p2'].map(planId=>store.change(3,'reservePlan',reserve(entry,recipient,7,planId))));
  const doc=attempts.find(row=>row.status==='fulfilled').value;
  const {planId}=doc.reservations[0];
  assert.equal(attempts.find(row=>row.status==='rejected').reason.status,409);
  assert.equal(availableStock(entry,doc),1);assert.equal(availableStock(entry,doc,planId),8);
  await assert.rejects(store.change(4,'reservePlan',reserve(entry,recipient,2,'other')),{status:409});
  await assert.rejects(store.change(4,'saveInventory',{entry:{id:entry.id,quantity:5}}),{status:409});
  await assert.rejects(store.change(4,'saveInventory',{entry:{id:entry.id,itemId:8171}}),{status:409});
  await assert.rejects(store.change(4,'deleteInventory',{id:entry.id}),{status:409});
  await assert.rejects(store.change(4,'saveCharacter',{character:{id:owner.id,region:'NA'}}),{status:409});
  await assert.rejects(store.change(4,'archiveCharacter',{id:recipient.id,archived:true}),{status:409});
  const amend=await store.change(4,'reservePlan',reserve(entry,recipient,3,planId));
  assert.equal(availableStock(entry,amend),5);
  assert.deepEqual(await createFactoryStore({userData}).read(),amend);
  assert.equal((await store.change(5,'releasePlan',{planId})).reservations.length,0);
  assert.equal((await store.change(6,'deleteInventory',{id:entry.id})).inventory.length,0);
});

test('manual inventory overrides remove duplicate game counts, protect reservations and retain incomplete observations',async t=>{
  const {store,owner,recipient,entry}=await setup(t);
  const synced=await store.mutate(null,doc=>{
    doc.inventory[0].source='addon';
    doc.inventory.push({...doc.inventory[0],id:'bound-lot',binding:'soulbound',quantity:1,strategicReserve:0});
    doc.observations.push({characterId:owner.id,location:'bags',observedAt:'2026-01-02T03:04:05Z',complete:false});
  });
  assert.equal(synced.observations[0].complete,false);
  await store.change(4,'reservePlan',reserve(entry,recipient,3));
  const edit={entry:{...price,quantity:15,characterId:owner.id,acquisitionUnitCopper:0}};
  await assert.rejects(store.change(5,'saveInventory',edit),{status:409});
  await store.change(5,'releasePlan',{planId:'fixture'});
  const manual=await store.change(6,'saveInventory',edit);
  assert.equal(manual.inventory.length,1);assert.equal(manual.inventory[0].quantity,15);
  assert.equal(manual.inventory[0].acquisitionUnitCopper,0);assert.equal(manual.inventory[0].source,'manual');
  await assert.rejects(store.mutate(null,doc=>{doc.inventory.push({...doc.inventory[0],id:'duplicate',source:'addon'});}),{status:409});
  assert.deepEqual(await store.read(),manual);
});

test('unverified or pickup-bound catalog items cannot transfer despite a manual unbound assertion',async t=>{
  const {store,doc,entry,recipient,owner}=await setup(t);
  const updated=await store.change(doc.revision,'saveInventory',{entry:{id:entry.id,itemId:9999}});
  const stock=updated.inventory[0];
  await assert.rejects(store.change(4,'reservePlan',reserve(stock,recipient,1)),/catalog/);
  const sameOwner=await store.change(4,'reservePlan',reserve(stock,owner,1));
  assert.equal(sameOwner.reservations.length,1);
});

test('known shortages remove synchronized stock from new plans while preserving existing obligations',async t=>{
  const {store,owner,recipient,entry}=await setup(t);
  await store.mutate(null,doc=>{doc.inventory[0].source='addon';});
  await store.change(4,'reservePlan',reserve(entry,recipient,4,'first'));
  const disputed=await store.mutate(null,doc=>{doc.observations.push({characterId:owner.id,location:'bags',
    complete:true,observedAt:'2026-01-01T00:00:00Z',conflictAt:'2026-01-02T00:00:00Z'});});
  const synced=disputed.inventory[0];
  assert.equal(availableStock(synced,disputed),0);
  assert.equal(availableStock({...synced,source:'manual'},disputed),4);
  await assert.rejects(store.change(6,'reservePlan',reserve(entry,recipient,1,'other')),/shortage/);
  await assert.rejects(store.change(6,'reservePlan',reserve(entry,recipient,5,'first')),/shortage/);
  await assert.rejects(store.change(6,'reservePlan',reserve(entry,owner,1,'first')),/shortage/);
  const duplicate=reserve(entry,recipient,3,'first');
  duplicate.allocations.push({...duplicate.allocations[0],quantity:2});
  await assert.rejects(store.change(6,'reservePlan',duplicate),/shortage/);
  await store.change(6,'reservePlan',reserve(entry,recipient,2,'first'));
  await store.change(7,'releasePlan',{planId:'first'});
  const confirmed=await store.mutate(null,doc=>{doc.observations[0].conflictAt=null;doc.inventory[0].quantity=5;});
  assert.equal(availableStock(confirmed.inventory[0],confirmed),3);
});
