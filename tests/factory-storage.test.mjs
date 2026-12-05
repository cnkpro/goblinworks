import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFactoryStore} from '../desktop/factory/storage.mjs';

const hunter={account:'Test account',name:'Testleaf',realm:'Fixture Realm',region:'EU',ruleset:'PvP',faction:'Horde',
  className:'Hunter',roles:['Gatherer'],professions:[
    {name:'Herbalism',kind:'primary',skill:300,maxSkill:300},
    {name:'Skinning',kind:'primary',skill:300,maxSkill:300}]};
async function setup(t) {
  const userData=await mkdtemp(join(tmpdir(),'goblinworks-factory-'));
  t.after(()=>rm(userData,{force:true,recursive:true}));
  return {store:createFactoryStore({userData}),userData};
}

test('character and bulk recipe edits, archive, restart and deletion preserve independent profiles',async t=>{
  const {store,userData}=await setup(t);
  const a=await store.change(0,'saveCharacter',{character:hunter});
  const key=a.characters[0].id;
  assert.equal(a.characters[0].goldCopper,null);
  assert.deepEqual(a.characters[0].recipes,{});
  const b=await store.change(1,'saveCharacter',{character:{...hunter,region:'NA'}});
  assert.notEqual(b.characters[1].id,key);
  const c=await store.change(2,'saveCharacter',{character:{id:key,level:60,goldCopper:0}});
  assert.equal(c.characters[0].className,'Hunter');
  assert.equal(c.characters[0].goldCopper,0);
  assert.ok(c.characters[0].manualFields.includes('goldCopper'));
  const ids=['Herbalism:999999','First Aid:100000'];
  const d=await store.change(3,'setOwnership',{id:key,recipeIds:ids,state:'learned'});
  assert.equal(d.characters[0].recipes[ids[0]],'learned');
  const e=await store.change(4,'setOwnership',{id:key,recipeIds:[ids[0]],state:'not-learned'});
  assert.equal(e.characters[0].recipes[ids[0]],'not-learned');
  const f=await store.change(5,'setOwnership',{id:key,recipeIds:[ids[1]],state:'unknown'});
  assert.ok(!Object.hasOwn(f.characters[0].recipes,ids[1]));
  assert.ok(!f.characters[0].manualFields.includes('recipes:'+ids[1]));
  await store.change(6,'archiveCharacter',{id:key,archived:true});
  const restarted=createFactoryStore({userData});
  const snapshot=await restarted.read();
  assert.equal(snapshot.characters[0].archived,true);
  assert.deepEqual(snapshot.characters[1].recipes,{});
  const g=await restarted.change(7,'deleteCharacter',{id:key});
  assert.equal(g.characters.length,1);assert.equal(g.characters[0].region,'NA');
});

test('one writer wins simultaneous revisions; invalid and stale mutations do not alter the backup',async t=>{
  const {store,userData}=await setup(t);
  const requests=await Promise.allSettled([1,2].map(n=>store.change(0,'saveCharacter',{character:{...hunter,name:'Test'+n}})));
  assert.equal(requests.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(requests.find(x=>x.status==='rejected').reason.status,409);
  const saved=await store.read();
  const prior=await readFile(join(userData,'factory','previous.json'),'utf8');
  await assert.rejects(store.change(1,'saveCharacter',{character:{...hunter,name:saved.characters[0].name}}),{status:409});
  await assert.rejects(store.restore(1,{...saved,characters:[{...saved.characters[0],goldCopper:0.1}]}),{status:400});
  await assert.rejects(store.restore(1,{...saved,schemaVersion:999}),/Unsupported/);
  await assert.rejects(store.restore(1,JSON.parse('{"__proto__":{},"schemaVersion":1,"revision":0,"characters":[]}')),/invalid key/);
  await assert.rejects(store.restore(1,{...saved,bogus:true}),/unsupported field/);
  assert.equal(await readFile(join(userData,'factory','previous.json'),'utf8'),prior);
  assert.deepEqual(await store.read(),saved);
  saved.characters.length=0;assert.equal((await store.read()).characters.length,1);
});

test('restore is atomic, increments revision and keeps the previous profile recoverable',async t=>{
  const {store,userData}=await setup(t);
  await assert.rejects(store.restoreBackup(0),{status:404});
  const saved=await store.change(0,'saveCharacter',{character:hunter});
  const exported=JSON.parse(JSON.stringify(saved));
  await store.change(1,'saveCharacter',{character:{id:saved.characters[0].id,level:60}});
  const restored=await store.restore(2,exported);
  assert.equal(restored.revision,3);assert.equal(restored.characters[0].level,null);
  const undo=await store.restoreBackup(3);
  assert.equal(undo.revision,4);assert.equal(undo.characters[0].level,60);
  await writeFile(join(userData,'factory','previous.json'),'{');
  await assert.rejects(store.restoreBackup(4),/malformed/);
  assert.deepEqual(await store.read(),undo);
});

test('trusted mutations isolate draft changes and preserve null versus a verified zero',async t=>{
  const {store}=await setup(t);
  const saved=await store.change(0,'saveCharacter',{character:hunter});
  await assert.rejects(store.mutate(null,doc=>{doc.characters.length=0;throw Error('partial');}),/partial/);
  assert.deepEqual(await store.read(),saved);
  const changed=await store.mutate(null,doc=>{doc.characters[0].goldCopper=0;});
  assert.equal(changed.characters[0].goldCopper,0);
  assert.deepEqual(changed.characters[0].manualFields,saved.characters[0].manualFields);
  assert.equal((await store.mutate(null,()=>{})).revision,changed.revision);
});

test('a malformed live profile recovers the validated previous revision and preserves the exact damaged bytes',async t=>{
  const {store,userData}=await setup(t);
  const old=await store.change(0,'saveCharacter',{character:hunter});
  await store.change(1,'saveCharacter',{character:{id:old.characters[0].id,level:60}});
  const path=join(userData,'factory','profile.json');
  const bytes=Buffer.from([0x7b,0x22,0xff,0x00,0x0a]);
  await writeFile(path,bytes);
  const restarted=createFactoryStore({userData});
  assert.deepEqual(await restarted.read(),old);
  const recovery=restarted.recovery();
  assert.ok(recovery.preservedFile.startsWith('profile-damaged-'));
  assert.deepEqual(await readFile(join(userData,'factory',recovery.preservedFile)),bytes);
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),old);
  assert.deepEqual(await createFactoryStore({userData}).read(),old);
  assert.equal((await restarted.change(1,'archiveCharacter',{id:old.characters[0].id,archived:true})).revision,2);
  await writeFile(path,JSON.stringify({...old,schemaVersion:999}));
  await assert.rejects(createFactoryStore({userData}).read(),/Unsupported/);
  assert.equal(JSON.parse(await readFile(path,'utf8')).schemaVersion,999);
});

test('manually removing the last profession retains the override over an older game roster',async t=>{
  const {store}=await setup(t);
  const added=await store.change(0,'saveCharacter',{character:hunter});
  const cleared=await store.change(1,'saveCharacter',{character:{id:added.characters[0].id,professions:[]}});
  assert.deepEqual(cleared.characters[0].professions,[]);
  assert.ok(cleared.characters[0].manualFields.includes('professions'));
});
