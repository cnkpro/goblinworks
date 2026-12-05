import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from './fixtures/forever-factory.mjs';
import {observeCooldown} from '../desktop/factory/cooldown-records.mjs';

test('dated Forever cooldown evidence reconciles per character and shared category using the action actually performed',()=>{
  const character={id:'a',cooldowns:{}}, doc={cooldownRecords:[]};
  const rows=catalog.recipes.filter(r=>r.profession==='Alchemy' && r.requirements.cooldown_group===310);
  assert.deepEqual([...new Set(rows.map(r=>r.cooldown_seconds))].sort((a,b)=>a-b),[600,7200,82800,169200]);
  const short=rows.find(r=>r.cooldown_seconds===600), long=rows.find(r=>r.cooldown_seconds===169200);
  const ts=offset=>new Date(Date.UTC(2026,1,1)+offset*1000).toISOString();
  assert.ok(observeCooldown(doc,character,long,{verifiedAt:ts(0),lastUsedAt:ts(0),nextAvailableAt:ts(169200),source:'completion'}));
  assert.equal(observeCooldown(doc,character,short,{verifiedAt:ts(-10),nextAvailableAt:ts(-10),source:'addon-recipe'}),false);
  assert.equal(character.cooldowns['group:310'],ts(169200));
  assert.ok(observeCooldown(doc,character,short,{verifiedAt:ts(3600),nextAvailableAt:ts(3600),source:'addon-recipe'}));
  assert.equal(character.cooldowns[long.id],ts(3600));
  const other={id:'b',cooldowns:{}};
  assert.ok(observeCooldown(doc,other,short,{verifiedAt:ts(100),nextAvailableAt:ts(700),source:'addon-recipe'}));
  assert.equal(other.cooldowns['group:310'],ts(700));
  assert.equal(doc.cooldownRecords.find(r=>r.recipeId===long.id).lastUsedAt,ts(0));
});

test('character editor and portfolio observations agree after a manual expiry edit or removal',async t=>{
  const {makeFactory}=await import('./fixtures/forever-factory.mjs');
  const f=await makeFactory(t),recipe='Action:19566';
  const after=new Date(Date.now()+3600000).toISOString();
  await f.change('saveCharacter',{character:{id:f.maker.id,cooldowns:{[recipe]:after}}});
  assert.equal(f.doc.cooldownRecords.find(r=>r.recipeId===recipe).nextAvailableAt,after);
  await f.change('saveCharacter',{character:{id:f.maker.id,cooldowns:{}}});
  assert.deepEqual(f.doc.characters.find(c=>c.id===f.maker.id).cooldowns,{});
  assert.equal(f.doc.cooldownRecords.some(r=>r.recipeId===recipe),false);
});
