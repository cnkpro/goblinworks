import {chainMarket,chainOverheads,chainRequest,projection} from './chains.mjs';
import {openOrder,remainingCash} from './order-finance.mjs';
import {remainingInitial} from './order-inventory.mjs';
import {dictionary,fields,id,instant,list,oneOf,optional,recipeId,requireValue,text,unique,whole} from './values.mjs';

export const defaultSettings=()=>({timeZone:'UTC',windows:[],unavailableDates:[],maxSessionMinutes:0,taskMinutes:{},transferDelayMinutes:null,
  horizonDays:14,protectedCopper:0,maxBatch:1,maxExposure:10,maxAgeHours:24,demandSharePct:10,objective:'profit'});
const positive=(v,name,max)=>{whole(v,name,max);requireValue(v>0,name+' must be positive.');return v;};
const clock=v=>{requireValue(typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v),'Invalid local wall time.');return v;};
export function operationsSettings(raw){
  const defaults=defaultSettings();fields(raw,Object.keys(defaults),'Operations settings');const s={...defaults,...raw};
  text(s.timeZone,'Time zone');try{new Intl.DateTimeFormat('en',{timeZone:s.timeZone});}catch{requireValue(false,'Unknown time zone.');}
  s.windows=list(s.windows,'Weekly play windows',64).map(w=>{
    fields(w,['days','start','end'],'Play window');const days=[...new Set(list(w.days,'Weekdays',7).map(d=>whole(d,'Weekday',6)))];
    requireValue(days.length&&w.start!==w.end,'Choose weekdays and distinct play window boundaries.');
    return {days,start:clock(w.start),end:w.end==='24:00'?w.end:clock(w.end)};
  });
  const dates=list(s.unavailableDates,'Unavailable dates',1000);
  for(const d of dates){requireValue(/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d,'Invalid unavailable date.');}
  s.unavailableDates=[...new Set(dates)];
  s.taskMinutes=dictionary(s.taskMinutes,'Task durations',8,(n,k)=>{oneOf(k,['purchase','transfer','list','gather','wait'],'task duration');return optional(n,v=>whole(v,'Task minutes',1440));});
  whole(s.maxSessionMinutes,'Maximum session minutes',1440);optional(s.transferDelayMinutes,v=>whole(v,'Transfer delay',30*1440));
  positive(s.horizonDays,'Planning horizon',90);whole(s.protectedCopper,'Protected cash');
  positive(s.maxBatch,'Maximum batch',1_000_000);whole(s.maxExposure,'Maximum output exposure',2_147_483_647);
  positive(s.maxAgeHours,'Market freshness',8760);positive(s.demandSharePct,'Inferred demand limit',100);
  oneOf(s.objective,['profit','spending','stock','cooldown','hour'],'recommendation objective');
  return s;
}
export function normalizeOrder(raw){
  fields(raw,['id','planId','name','status','priority','targetAt','createdAt','updatedAt','market','request','overheads','original','latest','commitments',
    'completions','stepCosts','inputStock','outputs','budgetCopper'],'Production order');
  const market=chainMarket(raw.market),original=projection(raw.original,market),key=id(raw.id,'Order ID'),planId=id(raw.planId,'Saved plan');
  const o={id:key,planId,name:text(raw.name,'Order name'),status:oneOf(raw.status,['approved','paused','cancelled','completed'],'order status'),
    priority:positive(raw.priority,'Priority',5),targetAt:optional(raw.targetAt,n=>instant(n,'Target date')),createdAt:instant(raw.createdAt,'Order creation'),
    updatedAt:instant(raw.updatedAt,'Order update'),market,request:chainRequest(raw.request,planId),overheads:chainOverheads(raw.overheads),original,
    latest:null,budgetCopper:whole(raw.budgetCopper,'Approved budget')};
  requireValue(original.operations.length>0&&original.operations.some(op=>op.type==='craft'),'A production order requires a manufacturing operation.');
  requireValue(original.recipeId===o.request.recipeId&&original.quantity===o.request.quantity,'Order projection does not match the saved request.');
  if(raw.latest){
    fields(raw.latest,['market','result','at'],'Repricing'); const m=chainMarket(raw.latest.market);
    requireValue(m.region===market.region&&m.houseId===market.houseId&&m.basis===market.basis,'Repricing changed the order market.');
    o.latest={market:m,result:projection(raw.latest.result,m),at:instant(raw.latest.at,'Repricing time')};
  }
  const ops=new Map(original.operations.map(op=>[op.id,op]));
  const step=k=>{requireValue(ops.has(k),'Operation does not exist in this order.');return k;};
  o.stepCosts=dictionary(raw.stepCosts,'Approved step costs',12000,(v,k)=>{step(k);return whole(v,'Approved step cost');});
  requireValue(Object.keys(o.stepCosts).length===ops.size,'Missing an approved operation cost.');
  for(const op of ops.values()){
    const deps=new Set(op.dependsOn);
    for(const src of list(op.sources,'Operation material sources',12000)){
      fields(src,['itemId','quantity','operationId','inventoryId'],'Material source');
      positive(src.itemId,'Source item',2_147_483_647);positive(src.quantity,'Source amount',2_147_483_647);
      requireValue(Boolean(src.operationId)!==Boolean(src.inventoryId),'Invalid material source.');
      if(src.inventoryId)id(src.inventoryId);else requireValue(deps.has(src.operationId)&&ops.get(src.operationId)?.itemId===src.itemId,'Invalid upstream source.');
    }
    if(['transfer','list'].includes(op.type)){
      const total=op.sources.reduce((n,source)=>n+source.quantity,0);
      requireValue(op.sources.every(s=>s.itemId===op.itemId)&&total===op.quantity,'Transferred or listed units must come from identified physical inputs.');
      if(op.type==='transfer')id(op.fromCharacterId,'Transfer sender');
    }
    if(['purchase','gather','wait'].includes(op.type))requireValue(op.sources.length===0,'External supply cannot also consume internal inventory.');
    if(op.type==='craft'){positive(op.crafts,'Crafts',2_147_483_647);recipeId(op.recipeId);}
  }
  o.inputStock=list(raw.inputStock,'Original warehouse inputs',10000).map(s=>{
    fields(s,['entry','quantity'],'Original stock input');fields(s.entry,['itemId','acquisitionUnitCopper','binding'],'Original lot');
    return {entry:{itemId:positive(s.entry.itemId,'Input item',2_147_483_647),binding:oneOf(s.entry.binding,['soulbound','account-bound','unknown','unbound'],'input binding'),
      acquisitionUnitCopper:optional(s.entry.acquisitionUnitCopper,v=>whole(v,'Acquisition unit cost'))},quantity:positive(s.quantity,'Input units',2_147_483_647)};
  });
  const done=new Map();let previous=o.createdAt;
  o.completions=list(raw.completions,'Completed operations',40000).map(e=>{
    fields(e,['operationId','at','actualQuantity','crafts','actualCash'],'Actual completion');const operationId=step(e.operationId),op=ops.get(operationId);
    const crafts=positive(e.crafts,'Confirmed casts',2_147_483_647),at=instant(e.at,'Actual time');
    requireValue(at>=previous && at<=o.updatedAt,'Actual completion timestamps are out of order.');previous=at;
    for(const dep of op.dependsOn)requireValue(done.get(dep)===(ops.get(dep).crafts||1),'Completed operation precedes its dependencies.');
    done.set(op.id,(done.get(op.id)||0)+crafts);requireValue(done.get(op.id)<=(op.crafts||1),'Operation confirmed too many times.');
    return {operationId,at,actualQuantity:positive(e.actualQuantity,'Actual units',2_147_483_647),crafts,actualCash:whole(e.actualCash,'Actual spend')};
  });
  const complete=[...ops.values()].every(op=>done.get(op.id)===(op.crafts||1));
  requireValue((o.status==='completed')===complete,'Order status and completion records disagree.');
  o.outputs=list(raw.outputs,'Completed production lots',40000).map(x=>{
    fields(x,['operationId','inventoryId','quantity','reserved'],'Produced lot');const quantity=positive(x.quantity,'Produced units',2_147_483_647);
    return {operationId:step(x.operationId),inventoryId:id(x.inventoryId),quantity,reserved:whole(x.reserved,'Committed output units',quantity)};
  });
  requireValue(o.outputs.length===o.completions.length&&o.outputs.every((x,i)=>x.operationId===o.completions[i].operationId&&x.quantity===o.completions[i].actualQuantity),'Output ledger and confirmations disagree.');
  const expected=openOrder(o)?remainingCash(o):[];
  const used=o.completions.reduce((n,e)=>n+e.actualCash,0),held=expected.reduce((n,e)=>n+e.amount,0);
  requireValue(Number.isSafeInteger(used+held)&&used+held<=o.budgetCopper,'Order spend or outstanding capital exceeds its approved budget.');
  const actual=list(raw.commitments,'Capital commitments',200);
  requireValue(actual.length===expected.length&&actual.every((c,i)=>c?.characterId===expected[i].characterId&&c.amount===expected[i].amount),'Invalid outstanding capital commitments.');
  return {...o,commitments:expected};
}

export function validateOrders(raw,doc){
  const orders=list(raw,'Production orders',250).map(normalizeOrder); unique(orders.map(o=>o.id),'Order IDs');
  const planIds=new Set(doc.chainPlans.map(p=>p.id)),holds=new Map(doc.reservations.map(h=>[h.planId,h])),entries=new Map(doc.inventory.map(e=>[e.id,e]));
  for(const order of orders){
    requireValue(!planIds.has(order.id),'Order ID conflicts with a saved plan.');
    const rows=openOrder(order)?remainingInitial(order):[];
    if(openOrder(order))for(const x of order.outputs.filter(o=>o.reserved)){
      const entry=entries.get(x.inventoryId);
      requireValue(entry&&entry.characterId===order.original.operations.find(op=>op.id===x.operationId)?.characterId,'Missing reserved output.');
      rows.push({inventoryId:entry.id,characterId:entry.characterId,quantity:x.reserved});
    }
    const totals=a=>{const counts=new Map();for(const x of a){const key=x.inventoryId+'|'+x.characterId;counts.set(key,(counts.get(key)||0)+x.quantity);}return counts;};
    const expected=totals(rows),actual=totals(holds.get(order.id)?.allocations||[]);
    requireValue(expected.size===actual.size&&[...expected].every(([k,n])=>n===actual.get(k)),'Order reservations differ from its remaining materials.',409);
  }
  return orders;
}
