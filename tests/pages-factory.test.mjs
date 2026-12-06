import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,cp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildWebFactory} from '../scripts/build-web-factory.mjs';
import {isDeepStrictEqual} from '../web/factory/browser-values.js';

test('browser factory compares material quantities by item and ignores property insertion order',()=>{
  assert.equal(isDeepStrictEqual(new Map([[1,2],[4,3]]),new Map([[4,3],[1,2]])),true);
  assert.equal(isDeepStrictEqual(new Map([[1,2]]),new Map([[1,3]])),false);
  assert.equal(isDeepStrictEqual({a:[1],b:2},{b:2,a:[1]}),true);
  assert.equal(isDeepStrictEqual([1,2],[2,1]),false);
});

test('the Pages build runs shared character and recipe commands against the current profile schema',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pages-factory-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  // Copy the same rendering modules that the market and manufacturing engines share.
  await mkdir(join(dir,'factory'));
  await cp(new URL('../public/',import.meta.url),dir,{
    recursive:true,filter:src=>!src.includes('/assets') && !src.endsWith('.html') && !src.endsWith('.css')
  });
  await buildWebFactory(dir);
  const model=module=>import(pathToFileURL(join(dir,'factory/model',module)).href);
  const {applyChange}=await model('commands.mjs'),{validateFactory,emptyFactory}=await model('validation.mjs');
  const doc=emptyFactory(),catalog={recipes:[],items:{}};
  await applyChange(doc,'saveCharacter',{character:{account:'Player',name:'Test',realm:'Home',region:'EU',ruleset:'PvP',faction:'Alliance'}},catalog);
  await applyChange(doc,'setOwnership',{id:doc.characters[0].id,recipeIds:['Cooking:2538'],state:'learned'},catalog);
  const saved=validateFactory(doc);
  assert.equal(saved.characters[0].recipes['Cooking:2538'],'learned');
});
