import {recipeGraph,producerState,tradeable} from '../manufacturing/graph.js';
import {characterMatchesMarket} from '../eligibility.js';
import {hasStockConflict} from '../stock.js';
import {playWindows} from './play-windows.js';
import {cooldownKey,cooldownState,timedRecipe} from './resources.js';
export {cooldownKey} from './resources.js';

const iso=ms=>Number.isFinite(ms)?new Date(ms).toISOString():null;
const seconds=ms=>Math.round(ms/1000);
const byPriority=(a,b)=>(b.priority??3)-(a.priority??3)||
  (a.targetAt||'~').localeCompare(b.targetAt||'~')||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id);

function agenda(windows,settings,occupied){
  // Use sorted, disjoint busy intervals so a long consecutive run of short casts
  // occupies a single interval during subsequent slot searches.
  function firstBusyAfter(time){
    let lo=0,hi=occupied.length;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(occupied[mid][1]<=time)lo=mid+1;else hi=mid;}
    return lo;
  }
  function book(start,end){
    let i=firstBusyAfter(start);
    if(i>0&&occupied[i-1][1]===start){i--;start=occupied[i][0];occupied.splice(i,1);}
    if(occupied[i]?.[0]===end){end=occupied[i][1];occupied.splice(i,1);}
    occupied.splice(i,0,[start,end]);
  }
  return function reserve(earliest,duration) {
    if(settings.maxSessionMinutes>0&&duration>settings.maxSessionMinutes*60000)return null;
    for(const [a,b] of windows){
      let t=Math.max(earliest,a);
      if(t>=b)continue;
      for(let i=firstBusyAfter(t);i<occupied.length;i++){
        const [x,y]=occupied[i];
        if(t+duration<=x&&t<x)break;
        t=y;
      }
      if(t>=b||t+duration>b)continue;
      if(duration>0)book(t,t+duration);
      return t;
    }
    return null;
  };
}

export function scheduleFactory({doc,catalog,now=Date.now(),settings=doc.operationsSettings||{},baseSchedule=null,sessionWindows=null}){
  const horizon=Math.max(1,Math.min(90,settings.horizonDays||14)),windows=sessionWindows||playWindows(settings,now,horizon);
  const workPeriods=[...(baseSchedule?.workPeriods||[])];
  const reserve=agenda(windows,settings,workPeriods),graph=recipeGraph(catalog),tasks=[],capacity=[],warnings=[];
  const resources=new Map(),people=new Map(doc.characters.map(c=>[c.id,c])),inventory=new Map((doc.inventory||[]).map(e=>[e.id,e]));
  for(const slot of baseSchedule?.capacity||[])resources.set(slot.key,slot);
  for(const order of [...(doc.orders||[])].filter(o=>['approved','paused','completed'].includes(o.status)).sort(byPriority)){
    const processed=new Map(),events=new Map();
    for(const e of order.completions||[]){if(!events.has(e.operationId))events.set(e.operationId,[]);events.get(e.operationId).push(e);}
    for(const op of order.original.operations){
      const actor=people.get(op.characterId),recipe=graph.recipes.get(op.recipeId);
      const usesCooldown=op.type==='craft'&&(timedRecipe(recipe)||op.cooldownSeconds>0||op.cooldownGroup!=null);
      const group=recipe||{id:op.recipeId,requirements:{cooldown_group:op.cooldownGroup}};
      const resource=usesCooldown?cooldownKey(group,op.characterId):null;
      const before=resource?resources.get(resource):null;
      const evidence=usesCooldown&&recipe?cooldownState(doc,actor,recipe,now):null;
      const actual=events.get(op.id)||[],doneCrafts=actual.reduce((n,e)=>n+(e.crafts??1),0);
      const count=op.type==='craft'?op.crafts:1,remaining=count-doneCrafts;
      const task={orderId:order.id,operationId:op.id,type:op.type,itemId:op.itemId,quantity:op.quantity,characterId:op.characterId,
        fromCharacterId:op.fromCharacterId||null,recipeId:op.recipeId||null,status:'blocked',classification:'unknown',earliestStart:null,estimatedEnd:null,
        reasons:[],casts:[],remainingCrafts:op.type==='craft'?Math.max(0,remaining):null,completedCrafts:doneCrafts,resource,
        releaseAt:evidence?.readyAt||null,sessionDelaySeconds:null,missesTarget:false};
      tasks.push(task);processed.set(op.id,task);
      if(remaining<=0&&actual.length){
        task.status='done';task.classification='confirmed';
        task.earliestStart=actual.map(e=>e.at).sort()[0];task.estimatedEnd=actual.map(e=>e.at).sort().at(-1);continue;
      }
      let earliest=now;
      const reasons=task.reasons;
      if(order.status==='paused')reasons.push('Order paused. Its stock and capacity are held.');
      if(!actor||actor.archived)reasons.push('Assigned character is unavailable.');
      else if(order.market&&!characterMatchesMarket(actor,{region:order.market.region,house_id:order.market.houseId}))reasons.push('Assigned character no longer uses this market.');
      if(op.type==='craft'){
        if(!recipe)reasons.push('Recipe is no longer in the catalog.');
        else if(usesCooldown)reasons.push(...evidence.blockers);
        else reasons.push(...producerState(actor,recipe,now).blockers);
        if(usesCooldown&&(!evidence||evidence.status==='unknown'))reasons.push('Cooldown readiness is unknown.');
        if(usesCooldown&&!(recipe?.cooldown_seconds>0))reasons.push('Effective cooldown duration is unverified.');
        // Known-at-approval failures (tools, ownership and cooldown) may have been resolved.
        reasons.push(...op.blockers.filter(s=>/Missing materials or invalid guaranteed yield/.test(s)));
      }else reasons.push(...op.blockers);
      if(op.type==='list'&&!tradeable(catalog.items[op.itemId]))reasons.push('The current catalog cannot verify that this output can be listed.');
      if(op.type==='transfer'&&(!people.get(op.fromCharacterId)||people.get(op.fromCharacterId)?.archived))reasons.push('Sending character is unavailable.');
      for(const s of op.stock||[]){
        const lot=inventory.get(s.inventoryId);
        if(!lot&&!actual.length||lot&&hasStockConflict(lot,doc))reasons.push('Reserved stock needs reconciliation.');
      }
      const origins=new Set((op.sources||[]).map(s=>s.operationId).filter(Boolean));
      for(const row of order.outputs||[]){
        if(origins.has(row.operationId)&&inventory.has(row.inventoryId)&&hasStockConflict(inventory.get(row.inventoryId),doc)){
          reasons.push('An upstream material needs reconciliation with the latest game scan.');
        }
      }
      let outstanding=false;
      for(const dep of op.dependsOn||[]){
        const parent=processed.get(dep);
        if(parent?.status!=='done')outstanding=true;
        if(!parent?.estimatedEnd)reasons.push('Waiting for '+dep+' to complete.');
        else earliest=Math.max(earliest,Date.parse(parent.estimatedEnd));
      }
      const duration=op.type==='craft'?op.durationSeconds!=null&&count>0?op.durationSeconds*1000/count:null:
        Number.isFinite(settings.taskMinutes?.[op.type])?settings.taskMinutes[op.type]*60000:null;
      if(evidence?.readyAt)earliest=Math.max(earliest,Date.parse(evidence.readyAt));
      if(before){if(before.end==null)reasons.push('Cooldown capacity is held by '+before.orderId+' with unknown timing.');
        else earliest=Math.max(earliest,Date.parse(before.end));}
      function hold(start,end) {
        const item={key:resource,characterId:op.characterId,resource:evidence?.groupKey||group.id,orderId:order.id,operationId:op.id,start:iso(start),end:iso(end)};
        capacity.push(item);resources.set(resource,item);
      }
      if(reasons.length){
        task.reasons=[...new Set(reasons)];
        if(resource)hold(null,null);
        continue;
      }
      let next=earliest,last=null;
      const casts=op.type==='craft'?remaining:1;
      // Huge requests remain visible without building an unbounded per-cast calendar.
      if(casts>4000){task.reasons.push('Split this order into smaller scheduled batches.');if(resource)hold(null,null);continue;}
      for(let i=0;i<casts;i++){
        const start=reserve(next,duration??0);
        if(start===null){task.reasons.push('No suitable gameplay window within the planning horizon.');if(resource)hold(null,null);last=null;break;}
        if(i===0){task.earliestStart=iso(start);task.sessionDelaySeconds=seconds(start-earliest);}
        const end=duration==null?null:start+duration;
        if(op.type==='craft')task.casts.push({start:iso(start),end:iso(end)});
        last=end;
        if(resource){
          const cd=recipe.cooldown_seconds;
          const until=end!=null&&Number.isSafeInteger(cd)&&cd>0?end+cd*1000:null;
          hold(start,until);next=until;
        }else next=end;
        if(next==null&&i+1<casts){task.reasons.push('Additional craft timing is unknown.');last=null;break;}
      }
      if(op.type==='transfer'&&last!=null){
        if(settings.transferDelayMinutes==null){last=null;task.reasons.push('Arrival depends on transfer and collection.');}
        else last+=settings.transferDelayMinutes*60000;
      }
      task.estimatedEnd=iso(last);
      if(!task.earliestStart)continue;
      task.status=!outstanding&&Date.parse(task.earliestStart)<=now?'ready':'upcoming';
      task.classification=op.type==='craft'?(last==null?'unknown':'estimated'):'user-dependent';
      if(duration==null)task.reasons.push('Duration awaits player input or confirmation.');
      if(outstanding)task.reasons.push('Prerequisites still require confirmation.');
      task.missesTarget=Boolean(last!=null&&order.targetAt&&last>Date.parse(order.targetAt));
      if(task.missesTarget)task.reasons.push('Estimated finish is after the target date.');
    }
  }
  return {tasks,capacity,warnings,workPeriods};
}
export function capacityConflicts(schedule,orderId){
  const groups=new Map();
  for(const c of schedule.capacity){if(!groups.has(c.key))groups.set(c.key,[]);groups.get(c.key).push(c);}
  const conflicts=[];
  for(const [key,slots] of groups){
    const orderIds=[...new Set(slots.map(s=>s.orderId))];
    if(orderIds.length>1&&orderIds.includes(orderId)&&slots.some(s=>!s.start||!s.end))conflicts.push({key,orderIds});
  }
  return conflicts;
}
