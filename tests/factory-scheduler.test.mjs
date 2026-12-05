import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleFactory,capacityConflicts} from '../public/factory/operations/scheduler.js';
import {playWindows} from '../public/factory/operations/play-windows.js';
import {cooldownPortfolio} from '../public/factory/operations/cooldowns.js';
import {recommendProduction} from '../public/factory/operations/recommendations.js';
const at='2026-03-01T10:00:00.000Z',now=Date.parse(at),stamp=n=>new Date(now+n*1000).toISOString();
const realm={region:'EU',realm:'Fixture',ruleset:'PvP',faction:'Horde'};
const ability={min_skill:1,min_level:0,tools:[],stations:[],cooldown_group:81};
const craft=(id,output,cd)=>({id,name:id,profession:'Alchemy',quantity:1,materials:[{item:3,count:1}],output_id:output,
  seconds_per_craft:2,cooldown_seconds:cd,requirements:{...ability,cooldown_group:cd?81:null}});
const recipes=[craft('Alchemy:1',1,3600),craft('Alchemy:2',2,7200),craft('Alchemy:3',4,0)];
const catalog={recipes,items:Object.fromEntries([1,2,3,4].map(n=>[n,{name:'Item '+n,binding:0}]))};
const char=id=>({...realm,id,name:id,goldCopper:200,professions:[{name:'Alchemy',skill:300}],recipes:Object.fromEntries(recipes.map(r=>[r.id,'learned'])),
  cooldowns:{'group:81':at},tools:[],stations:[]});
const doc={characters:[char('a'),char('b')],inventory:[],orders:[],reservations:[],cooldownRecords:[]};
const op=(id,recipe,who,extra={})=>({id,recipeId:recipe.id,type:'craft',itemId:recipe.output_id,quantity:1,crafts:1,characterId:who,stock:[],
  dependsOn:[],blockers:[],durationSeconds:2,cooldownSeconds:recipe.cooldown_seconds,cooldownGroup:recipe.requirements.cooldown_group,...extra});
const task=(id,type,extra={})=>({id,type,itemId:3,quantity:1,characterId:'a',stock:[],blockers:[],dependsOn:[],...extra});
const order=(id,ops,fields={})=>({id,name:id,status:'approved',createdAt:at,priority:3,targetAt:null,completions:[],commitments:[],
  original:{characterId:'a',operations:ops},...fields});
const book=(price,available=20,sold=20)=>({kind:'c',lowest:price,listed:available,lots:[[price,available]],sold,value:price*sold});
const market={region:'EU',house_id:113,snapshot_utc:at,items:{1:book(200),2:book(100),3:book(10),4:book(150)}};
test('shared capacity uses the action performed, separate characters have independent clocks, and confirmed use governs the next cast',()=>{
  const ops=[op('x',recipes[0],'a'),op('y',recipes[1],'a'),op('z',recipes[1],'b')];
  const d={...doc,orders:[order('first',ops)]};
  const r=scheduleFactory({doc:d,catalog,now});
  assert.equal(r.tasks[0].estimatedEnd,stamp(2));
  assert.equal(r.tasks[1].earliestStart,stamp(3602));
  assert.equal(r.capacity[1].end,stamp(3602+2+7200));
  assert.equal(r.tasks[2].earliestStart,stamp(2));
  const later={...d,orders:[order('first',ops,{completions:[{operationId:'x',at:stamp(7),crafts:1,actualQuantity:1}]})],
    cooldownRecords:[{characterId:'a',groupKey:'group:81',recipeId:recipes[0].id,source:'manual',verifiedAt:stamp(7),nextAvailableAt:stamp(3607)}]};
  const updates=scheduleFactory({doc:later,catalog,now:now+10000});
  assert.equal(updates.tasks[0].status,'done');assert.equal(updates.tasks[1].earliestStart,stamp(3607));
  const group=cooldownPortfolio({doc:later,catalog,market,now:now+10000,schedule:updates}).find(row=>row.characterId==='a'&&row.recipeId===recipes[0].id);
  assert.equal(group.status,'reserved');assert.equal(group.source,'manual');assert.equal(group.blockedBy[0],'first');
  assert.equal(group.perDay,Math.round(group.profit*24));
});
test('unknown readiness or a missing prerequisite holds an unresolved group; cancellation frees the capacity',()=>{
  const orders=[order('low',[op('x',recipes[0],'a')],{priority:1}),order('high',[op('y',recipes[1],'a')],{priority:5})];
  const d={...doc,characters:[{...char('a'),cooldowns:{}}],orders};
  const result=scheduleFactory({doc:d,catalog,now});
  assert.equal(result.tasks[0].orderId,'high');assert.equal(result.tasks[0].status,'blocked');
  assert.ok(result.capacity.every(c=>c.start===null));assert.equal(capacityConflicts(result,'low').length,1);
  assert.deepEqual(capacityConflicts(scheduleFactory({doc:{...d,orders:[orders[0],{...orders[1],status:'cancelled'}]},catalog,now}),'low'),[]);
  const missing=scheduleFactory({doc:{...doc,orders:[order('stock',[op('x',recipes[0],'a',{stock:[{inventoryId:'absent',quantity:1}]})])]},catalog,now});
  assert.match(missing.tasks[0].reasons.join(' '),/stock/);
});
test('user tasks propagate unknown durations, delivery delays start after sending, and dependent work awaits confirmation',()=>{
  const ops=[task('buy','purchase'),task('ship','transfer',{fromCharacterId:'b',dependsOn:['buy']}),op('make',recipes[2],'a',{dependsOn:['ship']})];
  const d={...doc,orders:[order('factory',ops)]};
  const pending=scheduleFactory({doc:d,catalog,now});
  assert.equal(pending.tasks[0].earliestStart,at);assert.equal(pending.tasks[0].estimatedEnd,null);
  assert.equal(pending.tasks[2].status,'blocked');assert.equal(pending.tasks[2].earliestStart,null);
  const known=scheduleFactory({doc:d,catalog,now,settings:{taskMinutes:{purchase:2,transfer:1},transferDelayMinutes:60}});
  assert.equal(known.tasks[1].estimatedEnd,stamp(3780));assert.equal(known.tasks[2].earliestStart,stamp(3780));
  assert.equal(known.tasks[2].status,'upcoming');
  const unknown=scheduleFactory({doc:d,catalog,now,settings:{taskMinutes:{purchase:2,transfer:1}}});
  assert.equal(unknown.tasks[1].estimatedEnd,null);assert.equal(unknown.tasks[2].status,'blocked');
});
test('weekly play windows respect both DST transitions, unavailable local dates and maximum session length',()=>{
  const settings={timeZone:'America/New_York',windows:[{days:[0],start:'01:30',end:'03:30'}]};
  const spring=playWindows(settings,Date.parse('2026-03-08T00:00:00Z'),1);
  assert.deepEqual(spring.map(w=>w.map(v=>new Date(v).toISOString())),[['2026-03-08T06:30:00.000Z','2026-03-08T07:30:00.000Z']]);
  const fall=playWindows({...settings,windows:[{days:[0],start:'01:00',end:'01:30'}]},Date.parse('2026-11-01T00:00:00Z'),1);
  assert.equal(fall.length,2);assert.ok(fall.every(([a,b])=>b-a===30*60000));
  assert.equal(fall[1][0]-fall[0][0],3600000);
  assert.equal(playWindows({...settings,maxSessionMinutes:15},spring[0][0]-1000,1)[0][1]-spring[0][0],900000);
  assert.deepEqual(playWindows({...settings,unavailableDates:['2026-03-08']},spring[0][0]-1000,1),[]);
});
test('recommendations enforce payer funds, holds, freshness, demand and unsold output without making commitments',()=>{
  const d={...doc,characters:[char('a')],orders:[order('existing',[],{commitments:[{characterId:'a',amount:150}]})]};
  const base={doc:d,catalog,market,now,settings:{objective:'profit',maxBatch:10,maxExposure:8,demandSharePct:50,protectedCopper:20}};
  const before=JSON.stringify(d),r=recommendProduction(base);
  assert.ok(r.ranked.length);assert.equal(r.ranked[0].recipeId,recipes[0].id);
  assert.ok(r.ranked.every(row=>row.result.financials.cash<=30));assert.equal(JSON.stringify(d),before);
  const stale=recommendProduction({...base,now:now+2*86400000});assert.equal(stale.ranked.length,0);assert.ok(stale.unpriced.length);
  const noBudget=recommendProduction({...base,settings:{...base.settings,protectedCopper:60}});
  assert.equal(noBudget.ranked.length,0);assert.ok(noBudget.excluded.some(r=>r.reasons[0].includes('protected cash')));
  const inventory=[{id:'listed',market:realm,location:'auction',itemId:1,quantity:8,characterId:'a',binding:'unbound',strategicReserve:0}];
  const exposure=recommendProduction({...base,doc:{...d,inventory}});assert.ok(exposure.excluded.some(r=>r.recipeId===recipes[0].id));
  const unknown=recommendProduction({...base,market:{...market,items:{...market.items,3:book(10,0)}}});
  assert.equal(unknown.ranked.length,0);assert.ok(unknown.unpriced.length);
});
test('a session limit applies without weekly windows and once across overlapping windows',()=>{
  const base={timeZone:'UTC',maxSessionMinutes:30};
  assert.deepEqual(playWindows(base,now,1)[0],[now,now+1800000]);
  const overlapping={...base,windows:[{days:[0],start:'10:00',end:'11:00'},{days:[0],start:'10:15',end:'11:30'}]};
  assert.deepEqual(playWindows(overlapping,now,1),[[now,now+1800000]]);
});
test('simultaneous observations across a group use the latest expiry, independent of file order',()=>{
  const records=[stamp(0),stamp(60)].map((t,i)=>({characterId:'a',groupKey:'group:81',recipeId:recipes[i].id,nextAvailableAt:t,verifiedAt:at,source:'addon'}));
  for(const rows of [records,[...records].reverse()]){
    const d={...doc,cooldownRecords:rows,orders:[order('o',[op('x',recipes[0],'a')])]};
    const r=scheduleFactory({doc:d,catalog,now});assert.equal(r.tasks[0].earliestStart,stamp(60));
  }
});
test('recommendation objectives respect the exposure limit, known open sessions and active hours',()=>{
  const base={doc:{...doc,characters:[char('a')]},catalog,market,now,settings:{objective:'profit',maxBatch:10,maxExposure:10,demandSharePct:100}};
  assert.equal(recommendProduction({...base,settings:{...base.settings,maxExposure:0}}).ranked.length,0);
  const closed=recommendProduction({...base,settings:{...base.settings,horizonDays:1,windows:[{days:[3],start:'10:00',end:'11:00'}]}});
  assert.equal(closed.ranked.length,0);assert.ok(closed.excluded.some(r=>r.reasons[0].includes('sessions')));
  const cheap=recommendProduction({...base,settings:{...base.settings,objective:'spending'}});
  assert.ok(cheap.ranked.every(r=>r.quantity===1));
  assert.ok(recommendProduction({...base,settings:{...base.settings,objective:'hour'}}).ranked.every(r=>r.ratePerHour>0));
  const stockOnly=recommendProduction({...base,settings:{...base.settings,objective:'stock'}});
  assert.equal(stockOnly.ranked.length,0);
  assert.ok(recommendProduction({...base,settings:{...base.settings,objective:'cooldown'}}).ranked.every(r=>r.recipeId!=='Alchemy:3'));
});
test('unmatched preview prices stay out of recommendations and cooldown valuations while a prior fresh match remains usable',()=>{
  const base={doc,catalog,market:{...market,limited_depth:true},now,pending:true};
  const preview=recommendProduction(base);
  assert.equal(preview.ranked.length,0);assert.ok(preview.unpriced.every(r=>r.reasons[0].includes('matched hourly')));
  assert.ok(cooldownPortfolio(base).every(r=>r.profit===null));
  const recent=recommendProduction({...base,market});
  assert.ok(recent.ranked.length);assert.ok(recent.ranked[0].reasons.some(r=>r.includes('last matched snapshot')));
});
