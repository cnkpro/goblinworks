import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,realpath} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildChain} from '../public/factory/manufacturing/chain.js';
import {scheduleFactory} from '../public/factory/operations/scheduler.js';
import {createCharacterImport} from '../desktop/factory/character-import.mjs';
import {createAddonBridge} from '../desktop/addon-bridge.mjs';
import {catalog,makeFactory} from './fixtures/forever-factory.mjs';

test('approved belt order survives cooldown, game import, price change, confirmations and restart',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,1,12)});
  const f=await makeFactory(t);
  const root=await realpath(f.userData),game=join(root,'WoW','_forever_');
  const sv=join(game,'WTF','Account','Example','SavedVariables','Goblinworks.lua');
  await mkdir(dirname(sv),{recursive:true});
  const addonDir=new URL('../addon/Goblinworks',import.meta.url);
  const bridge=createAddonBridge({userData:root,addonDir:fileURLToPath(addonDir),catalog,getFactory:()=>f.store.read(),
    service:{getMarket:()=>f.market,status:()=>({markets:[]})}});
  t.after(()=>bridge.stop());
  await bridge.connect(game,{region:'EU',houseId:113,basis:'recent'});
  const importer=createCharacterImport({addon:bridge,factory:f.store,catalog,now:()=>Date.now()});
  t.after(()=>importer.stop());
  async function writeBags(units){
    const sec=Math.floor(Date.now()/1000);
    await writeFile(sv,'GoblinworksAccountData={version=1,characters={["Player-100-Test"]={guid="Player-100-Test",'+
      'name="Hunter",realm="Fixture Realm",region="EU",faction="Horde",observedAt='+sec+',professions={},inventory={bags={'+
      'complete=true,observedAt='+sec+',items={{itemId=8170,quantity='+units+',binding="unbound"}}}}}}}');
  }
  await f.change('deleteInventory',{id:f.doc.inventory[0].id});
  await writeBags(5);
  const [{key}]=(await importer.sync()).candidates;
  await importer.sync({key,characterId:f.hunter.id,ruleset:'PvP'});
  await f.reload();t.mock.timers.tick(1000);
  await f.change('saveOperationsSettings',{settings:{...f.doc.operationsSettings,taskMinutes:{purchase:1,transfer:1,list:1},transferDelayMinutes:5,
    timeZone:'Europe/Amsterdam',windows:[{days:[0,1,2,3,4,5,6],start:'10:00',end:'23:00'}]}});
  const args={plan:f.request,catalog,market:f.market,doc:f.doc};
  const proposed=buildChain(args),buySalt=buildChain({...args,plan:{...f.request,choices:{...f.request.choices,15409:{method:'auction'}}}});
  assert.equal(proposed.cooldownOperations.length,1);
  assert.equal(buySalt.cooldownOperations.length,0);
  assert.ok(buySalt.financials.cash>proposed.financials.cash);
  await f.change('saveChain',{id:'belt',name:'Bramblewood Belt',reserve:false,request:f.request,market:f.quote,result:proposed});
  await f.change('approveOrder',{id:'workbelt',planId:'belt',priority:4});
  const order=f.doc.orders[0],original=structuredClone(order.original);
  assert.equal(f.doc.reservations.find(r=>r.planId===order.id).allocations[0].quantity,4);
  const schedule=()=>scheduleFactory({doc:f.doc,catalog,now:Date.now()}).tasks;
  const device=schedule().find(t=>t.recipeId==='Action:19566');
  assert.equal(device.status,'upcoming');
  assert.ok(Date.parse(device.earliestStart)>=Date.parse(f.readyAt));
  assert.equal(schedule().filter(row=>row.type==='transfer').length,3);
  assert.ok(schedule().some(row=>row.status==='ready'));
  await bridge.sync();
  const lua=await readFile(join(game,'Interface','AddOns','Goblinworks','Snapshot.lua'),'utf8');
  assert.match(lua,/\["Player-100-Test"\]=\{"Send 4 × Rugged Leather to Textile"/);
  const nextBook=new Date(Date.now()+60000).toISOString();
  f.market.snapshot_utc=nextBook;
  f.market.items[22761]={...f.market.items[22761],lowest:120000};
  await f.change('repriceOrder',{id:order.id,snapshotUtc:nextBook});
  assert.deepEqual(f.doc.orders[0].original,original);
  assert.ok(f.doc.orders[0].latest.result.financials.profit<original.financials.profit);

  for(const op of original.operations){
    if(op.recipeId==='Action:19566'){
      await assert.rejects(f.change('confirmOperation',{id:order.id,operationId:op.id,actualQuantity:1}),{status:409});
      t.mock.timers.setTime(Date.parse(f.readyAt)+1000);
    }
    t.mock.timers.tick(1000);
    const payload={id:order.id,operationId:op.id,actualQuantity:op.quantity};
    if(op.type==='purchase')payload.actualCash=order.stepCosts[op.id];
    await f.change('confirmOperation',payload);
  }
  assert.equal(f.doc.orders[0].status,'completed');
  assert.equal(f.doc.reservations.length,0);
  assert.equal(f.doc.inventory.find(e=>e.itemId===15407).quantity,1);
  assert.equal(f.doc.cooldownRecords.find(r=>r.recipeId==='Action:19566').source,'completion');
  t.mock.timers.tick(1000);
  await writeBags(1);await importer.sync();await f.reload();
  const hides=f.doc.inventory.filter(i=>i.characterId===f.hunter.id && i.itemId===8170);
  assert.equal(hides.length,1);assert.equal(hides[0].quantity,1);
  assert.deepEqual(await f.reopen().read(),f.doc);
});
