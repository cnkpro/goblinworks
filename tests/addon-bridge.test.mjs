import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, lstat, rm, symlink, rename, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createAddonBridge} from '../desktop/addon-bridge.mjs';
import {priceRecipe} from '../public/production.js';

const catalog = {items:{1:{name:'Leaf'},2:{name:'Soup'}},recipes:[{
  id:'Cooking:73',spell_id:73,name:'Recipe "\\special"\nSoup',profession:'Cooking',
  output_id:2,quantity:2,materials:[{item:1,count:3}]
}]};
const item = (ask,units,sold,value) => ({kind:'c',lowest:ask,listed:units,lots:[[ask,units]],sold,value});
const book = {region:'EU',house_id:110,snapshot_utc:'2026-01-02T03:04:05.000Z',limited_depth:false,
  items:{1:item(10,8,2,20),2:item(100,10,2,180)}};

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(),'goblinworks-addon-test-'));
  t.after(() => rm(temp,{recursive:true,force:true}));
  const addonDir = join(temp,'source'), userData = join(temp,'settings'), root = join(temp,'World of Warcraft','_forever_');
  await mkdir(addonDir);
  await mkdir(root,{recursive:true});
  await Promise.all(Object.entries({'Goblinworks.toc':'## X-Goblinworks-Addon: 1\nSnapshot.lua\nGoblinworks.lua',
    'Goblinworks.lua':'-- client','Snapshot.lua':'-- no data','LICENSE.txt':'MIT License'}).map(([name,data])=>writeFile(join(addonDir,name),data)));
  const records = new Map(), service = {
    async status() { return {markets:[...records.values()].map(({state}) => state)}; },
    async getMarket(region,id) { return records.get(region+id)?.market || null; }
  };
  function add(market,{pending=false,revision='a'} = {}) {
    records.set(market.region+market.house_id,{market,state:{region:market.region, house_id:market.house_id, revision, pending}});
  }
  const create = () => createAddonBridge({userData,addonDir,catalog,recipeItems:{900:73},service});
  const bridge = create(); t.after(()=>bridge.stop());
  return {temp, addonDir, userData, root, add, create, bridge};
}

test('install works with an empty first-run cache; the next matching book produces exact dashboard copper values', async t => {
  const {root,add,bridge} = await fixture(t);
  const initial = await bridge.connect(root,{region:'EU',houseId:110,basis:'recent',overheads:{'Cooking:73':5}});
  assert.equal(initial.connected,true); assert.equal(initial.priced,0); assert.equal(initial.pending,true);
  const file=join(initial.folder,'Snapshot.lua');
  assert.match(await readFile(file,'utf8'), /snapshotTime=0,pending=true,limited=false/);
  assert.ok(!(await readFile(file,'utf8')).includes(',profit='));
  add(book);
  const next=await bridge.sync();
  const data=await readFile(file,'utf8');
  const expected=priceRecipe(catalog.recipes[0],catalog,book,{basis:'recent',extraCostPerCraft:5});
  assert.equal(next.snapshotTime,book.snapshot_utc); assert.equal(next.priced,1); assert.equal(next.total,1);
  assert.match(data,/market="EU · PvP · Alliance",basis="recent"/);
  assert.ok(data.includes('cost='+expected.crafting_total_copper+',net='+expected.net_proceeds_copper+',profit='+expected.profit_copper));
  assert.ok(data.includes('[900]=73,'));
  assert.ok(data.includes('\\010Soup')); // Catalog control characters remain inside a Lua string.
  assert.ok(data.includes('\\\\special'));
  const mtime=(await lstat(file)).mtimeMs;
  await bridge.sync(); assert.equal((await lstat(file)).mtimeMs,mtime);
  add(book,{pending:true}); await bridge.sync();
  assert.match(await readFile(file,'utf8'),/pending=true,limited=false/);
  add({...book,limited_depth:true},{pending:true,revision:'b'}); await bridge.sync();
  assert.match(await readFile(file,'utf8'),/pending=true,limited=true/);
});

test('serializes changes, preserves extra files, resumes after restart and leaves files on disconnect', async t => {
  const {root,bridge,add,create,addonDir}=await fixture(t);
  add(book);
  const settings={region:'EU',houseId:110,basis:'recent'};
  const initial=await bridge.connect(root,settings);
  const other=join(initial.folder,'MyNotes.lua'), file=join(initial.folder,'Snapshot.lua');
  await writeFile(other,'my note');
  const na={...book,region:'NA',house_id:116}; add(na);
  await Promise.all([bridge.sync(),bridge.configure({region:'NA',houseId:116,basis:'ask'}),bridge.configure({overheads:{'Cooking:73':50}}),bridge.sync()]);
  const before=await readFile(file,'utf8');
  assert.match(before,/market="NA · PvP · Blackwater",basis="ask"/);
  assert.match(before,/cost=80,net=170,profit=90/);
  await bridge.stop();
  await writeFile(join(addonDir,'Goblinworks.lua'),'-- new desktop release');
  const reopened=create();t.after(()=>reopened.stop());
  const state=await reopened.start();
  assert.equal(state.connected,true); assert.equal(state.error,null); assert.equal(state.basis,'ask');
  assert.equal(await readFile(file,'utf8'),before);
  assert.equal(await readFile(join(initial.folder,'Goblinworks.lua'),'utf8'),'-- new desktop release');
  assert.equal(await readFile(other,'utf8'),'my note');
  await reopened.disconnect();
  add({...na,snapshot_utc:'2026-01-03T03:04:05.000Z'},{revision:'c'});
  assert.equal((await reopened.sync()).connected,false);
  assert.equal(await readFile(file,'utf8'),before);
});

test('declines other game clients and unrelated existing addon directories',async t=>{
  const {temp,root,bridge}=await fixture(t);
  const wrong=join(temp,'_retail_','Interface','AddOns');
  await mkdir(wrong,{recursive:true});
  await assert.rejects(bridge.connect(wrong),/Forever/i);
  assert.deepEqual(await readdir(wrong),[]);
  const folder=join(root,'Interface','AddOns','Goblinworks');
  await mkdir(folder,{recursive:true}); await writeFile(join(folder,'Goblinworks.toc'),'## Title: unrelated');
  await assert.rejects(bridge.connect(root),/unrecognized manifest/);
  assert.equal(await readFile(join(folder,'Goblinworks.toc'),'utf8'),'## Title: unrelated');
  assert.equal((await bridge.status()).connected,false);
  await assert.rejects(bridge.connect(root,{region:'US'}),/supported region/);
});

test('unavailable installs report problems and do not silently recreate game files',async t=>{
  const {temp,root,bridge}=await fixture(t);
  const initial=await bridge.connect(root);
  await rename(initial.folder,join(temp,'removed'));
  const state=await bridge.sync();
  assert.equal(state.connected,true);
  assert.ok(state.error);
  await assert.rejects(lstat(initial.folder),{code:'ENOENT'});
  assert.equal((await bridge.disconnect()).error,null);
});

test('addon files and game subdirectories cannot redirect exports outside the selected location',async t=>{
  const {temp,root,bridge}=await fixture(t);
  const external=join(temp,'External');await mkdir(external);
  try { await symlink(external, join(root,'Interface'),process.platform==='win32'?'junction':'dir'); }
  catch(error) {if(error.code==='EPERM') {t.skip('symlink creation unavailable');return;} throw error;}
  await assert.rejects(bridge.connect(root),/symbolic link/);
  assert.deepEqual(await readdir(external),[]);
  await rm(join(root,'Interface'));
  const initial=await bridge.connect(root);
  const keep=join(external,'Keep.lua');
  await writeFile(keep,'user data');await rm(join(initial.folder,'Snapshot.lua'));
  try { await symlink(keep, join(initial.folder,'Snapshot.lua'),'file'); }
  catch(error) {if(error.code==='EPERM') return; throw error;}
  assert.match((await bridge.sync()).error,/ordinary addon file/);
  assert.equal(await readFile(keep,'utf8'),'user data');
});
