import {priceRecipe} from '../../production.js';
import {characterMatchesMarket} from '../eligibility.js';
import {sameStockMarket} from '../stock.js';
import {buildChain} from '../manufacturing/chain.js';
import {recipeGraph,whole,sum} from '../manufacturing/graph.js';
import {cooldownKey} from './resources.js';
import {playWindows} from './play-windows.js';
import {scheduleFactory} from './scheduler.js';

const DAY=86400000;
function evaluateCapital(doc,result,settings){
  const budgets=new Map(),people=new Map(doc.characters.map(c=>[c.id,c]));
  for(const op of result.operations.filter(o=>['purchase','craft'].includes(o.type))){
    if(op.estimatedCash===null)return 'Required capital is unpriced.';
    budgets.set(op.characterId,(budgets.get(op.characterId)||0)+(op.estimatedCash||0));
  }
  for(const [id,needed] of budgets){
    if(!needed)continue;
    const person=people.get(id);
    if(!whole(person?.goldCopper))return 'Available gold is unconfirmed for '+(person?.name||'the payer')+'.';
    const held=sum((doc.orders||[]).filter(o=>['approved','paused'].includes(o.status)).flatMap(o=>o.commitments||[])
      .filter(c=>c.characterId===id).map(c=>c.amount));
    if(held==null||needed>person.goldCopper-(settings.protectedCopper||0)-held)return 'Additional spending exceeds the available gold after holds and protected cash on '+person.name+'.';
  }
  return null;
}
function exposure(doc,id,person){
  const held=(doc.inventory||[]).filter(e=>e.itemId===id&&sameStockMarket(e.market,person)).map(e=>e.quantity);
  const planned=(doc.orders||[]).filter(o=>['approved','paused'].includes(o.status)&&sameStockMarket(doc.characters.find(c=>c.id===o.original.characterId),person));
  for(const order of planned){
    for(const op of order.original.operations.filter(o=>o.type==='list'&&o.itemId===id&&!order.completions?.some(e=>e.operationId===o.id)))held.push(op.quantity);
  }
  return sum(held);
}
const bounded=(value,defaultValue,min,max)=>Number.isFinite(value)?Math.min(max,Math.max(min,Math.trunc(value))):defaultValue;

export function recommendProduction({doc,catalog,market,pending=false,basis='recent',overheads={},now=Date.now(),settings={}}){
  settings={...doc.operationsSettings,...settings};
  const objective=settings.objective||'profit',maxBatch=bounded(settings.maxBatch,1,1,1000000),maxExposure=bounded(settings.maxExposure,5,0,2147483647);
  const days=bounded(settings.horizonDays,7,1,90),ageHours=bounded(settings.maxAgeHours,24,1,8760),share=bounded(settings.demandSharePct,10,1,100);
  const timestamp=Date.parse(market?.snapshot_utc),stale=!Number.isFinite(timestamp)||timestamp>now+5*60000||now-timestamp>ageHours*3600000;
  const graph=recipeGraph(catalog),potential=[],ranked=[],unpriced=[],excluded=[];
  const book=market?.items||{};
  for(const character of doc.characters.filter(c=>characterMatchesMarket(c,market))){
    const known=Object.entries(character.recipes||{}).filter(([,state])=>state==='learned').map(([id])=>graph.recipes.get(id));
    const actions=(catalog.actions||[]).filter(r=>character.professions?.some(p=>p.name===r.profession));
    for(const recipe of new Set([...known,...actions])){
      if(!recipe?.output_id||!recipe?.quantity)continue;
      // Use the ordinary price calculation only to order the bounded detailed search.
      const rough=priceRecipe(recipe,catalog,market,{basis,extraCostPerCraft:overheads[recipe.id]??0});
      const weight=objective==='cooldown'?Number(recipe.cooldown_seconds>0):objective==='stock'?
        (recipe.materials||[]).filter(m=>doc.inventory?.some(e=>e.itemId===m.item&&sameStockMarket(e.market,character))).length:0;
      potential.push({recipe,character,rough:rough.profit_copper??-Infinity,weight});
    }
  }
  potential.sort((a,b)=>b.weight-a.weight||b.rough-a.rough||a.recipe.id.localeCompare(b.recipe.id)||a.character.id.localeCompare(b.character.id));
  const sessionWindows=playWindows(settings,now,days);
  const schedule=scheduleFactory({doc,catalog,now,settings,sessionWindows}),slots=new Map();
  for(const c of schedule.capacity){if(!slots.has(c.key))slots.set(c.key,[]);slots.get(c.key).push(c);}
  const limit=120;
  for(const {recipe,character} of potential.slice(0,limit)){
    const row={characterId:character.id,recipeId:recipe.id,quantity:recipe.quantity,score:null,ratePerHour:null,reasons:[]};
    const reject=(list,message)=>{row.reasons=[message];list.push(row);};
    if(market?.limited_depth){reject(unpriced,'A same-source preview is available. Waiting for matched hourly auction prices and sales.');continue;}
    if(stale){reject(unpriced,'A fresh, matched price and sales snapshot is required.');continue;}
    const offer=book[recipe.output_id],sold=offer?.sold,listed=offer?.listed;
    if(!Number.isSafeInteger(sold)||!whole(offer?.value)||!whole(listed)||!offer?.lowest){reject(unpriced,'Output quote or inferred demand is incomplete.');continue;}
    const owned=exposure(doc,recipe.output_id,character);
    if(owned==null){reject(excluded,'Personal output exposure is unresolved.');continue;}
    const demandCap=Math.floor(sold*share/100);
    // Heavy competing supply reduces the proposed share. It never establishes personal demand.
    const cap=listed>2*sold?Math.floor(demandCap/2):demandCap;
    const crafts=Math.min(maxBatch,Math.floor((maxExposure-owned)/recipe.quantity),Math.floor((cap-owned)/recipe.quantity));
    if(crafts<1){reject(excluded,'Recorded output and open orders consume the exposure or inferred-demand limit.');continue;}
    const sizes=[...new Set([crafts,Math.max(1,Math.floor(crafts/2)),1])];
    if(objective==='spending')sizes.reverse();
    let lastIssue='';
    for(const count of sizes){
      const quantity=count*recipe.quantity;
      const plan={characterId:character.id,recipeId:recipe.id,quantity,choices:{},mode:objective==='spending'||objective==='stock'?'cash':'economic',sellSurplus:[],bankerId:null};
      const result=buildChain({doc,catalog,market,basis,overheads,plan,now});
      Object.assign(row,{plan,result,quantity});
      if(result.blockers.length){lastIssue=result.blockers[0];continue;}
      const {cash,profit}=result.financials;
      if(!whole(cash)||!Number.isSafeInteger(profit)){lastIssue='Opportunity cost or market price is incomplete.';continue;}
      if(profit<=0){lastIssue='Estimated margin is zero or negative.';continue;}
      const capital=evaluateCapital(doc,result,settings);
      if(capital){lastIssue=capital;continue;}
      const groupTimes=new Map();
      let scheduleIssue='';
      for(const op of result.cooldownOperations){
        const r=graph.recipes.get(op.recipeId),key=cooldownKey(r,op.characterId),bookings=slots.get(key)||[];
        if(bookings.some(c=>!c.end)||!op.cooldownSeconds){scheduleIssue='Cooldown capacity or effective duration is unresolved.';break;}
        const start=Math.max(now,Date.parse(op.readyAt)||0,...bookings.map(c=>Date.parse(c.end)),groupTimes.get(key)||0);
        const finish=start+(op.crafts-1)*op.cooldownSeconds*1000+(op.durationSeconds||0)*1000;
        groupTimes.set(key,finish+op.cooldownSeconds*1000);
        if(finish>now+days*DAY){scheduleIssue='Projected cooldown use extends beyond the planning horizon.';break;}
      }
      if(scheduleIssue){lastIssue=scheduleIssue;continue;}
      const proposal={id:'recommendation',status:'approved',priority:1,createdAt:new Date(now).toISOString(),original:result};
      const preview=scheduleFactory({doc:{...doc,orders:[proposal]},catalog,now,settings,baseSchedule:schedule,sessionWindows});
      const noWindow=preview.tasks.some(t=>t.reasons.some(r=>r.includes('gameplay window')||r.includes('smaller scheduled batches')));
      const listingEnds=preview.tasks.filter(t=>t.type==='list').map(t=>t.estimatedEnd);
      if(noWindow||listingEnds.some(t=>t&&Date.parse(t)>now+days*DAY)){lastIssue='Production exceeds available gameplay sessions within the planning horizon.';continue;}
      row.estimatedEnd=listingEnds.length&&listingEnds.every(Boolean)?listingEnds.sort().at(-1):null;
      const held=result.allocations.reduce((n,a)=>n+a.quantity,0),readyCooldowns=result.cooldownOperations.filter(o=>
        !o.readyAt&&!(slots.get(cooldownKey(graph.recipes.get(o.recipeId),o.characterId))||[]).length).length;
      const perHour=result.activeSeconds>0?Math.round(profit*3600/result.activeSeconds):null;
      if(objective==='hour'&&perHour===null){lastIssue='Active crafting time is unknown.';continue;}
      if(objective==='cooldown'&&!readyCooldowns){lastIssue='No available cooldown in this production chain.';continue;}
      if(objective==='stock'&&!held){lastIssue='No available warehouse stock used.';continue;}
      row.ratePerHour=perHour;row.score=({profit,spending:-cash,stock:held,cooldown:readyCooldowns,hour:perHour})[objective]??profit;
      row.reasons=['Recorded producer requirements satisfied.','Expected positive margin after materials and fees.',
        cash?'Purchase and overhead fit recorded balances, holds and protected cash.':'No additional cash required.',
        'Planned '+quantity+' output units with '+owned+' units already held or committed.',
        'Demand limit uses '+share+'% of market-wide inferred sales'+(listed>2*sold?', reduced for competing supply.':'.')];
      if(pending)row.reasons.push('Uses the last matched snapshot while newer feeds synchronize.');
      if(held)row.reasons.push('Uses '+held+' available stock units.');
      if(readyCooldowns)row.reasons.push('Uses '+readyCooldowns+' available cooldown operations.');
      if(result.operations.some(o=>o.type==='purchase'||o.type==='transfer'))row.reasons.push('Purchase and transfer timing depends on the player.');
      if(!row.estimatedEnd)row.reasons.push('Completion by the horizon is unconfirmed until outstanding player tasks are timed.');
      ranked.push(row);lastIssue='';break;
    }
    if(lastIssue)reject((row.result?.financials.profit==null||row.result?.financials.cash==null)?unpriced:excluded,lastIssue);
  }
  ranked.sort((a,b)=>b.score-a.score||b.result.financials.profit-a.result.financials.profit||a.recipeId.localeCompare(b.recipeId));
  return {ranked,unpriced,excluded,examined:Math.min(limit,potential.length),omitted:Math.max(0,potential.length-limit)};
}
