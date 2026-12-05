import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {auctionHouses} from '../../public/factory/eligibility.js';
import {buildChain} from '../../public/factory/manufacturing/chain.js';
import {changeWarehouse} from './warehouse.mjs';
import {dictionary,fields,id,instant,list,object,oneOf,optional,recipeId,requireValue,text,unique,whole} from './values.mjs';

const quantity=(n,label)=>{whole(n,label,2_147_483_647);requireValue(n>0,label+' must be positive.');return n;};
const itemKey=k=>{requireValue(/^[1-9]\d{0,9}$/.test(k),'Invalid component item ID.');return quantity(Number(k),'Item ID');};
const optionalId=v=>optional(v,n=>id(n));
function option(raw) {
  fields(raw,['method','recipeId','characterId','useStock'],'Component choice');
  const result={};
  if(raw.method!=null)result.method=oneOf(raw.method,['auto','auction','vendor','make','gather','wait'],'component source');
  if(raw.characterId)result.characterId=id(raw.characterId,'Assigned character');
  if(raw.recipeId)result.recipeId=recipeId(raw.recipeId);
  if(raw.useStock!==undefined){requireValue(typeof raw.useStock==='boolean','Invalid stock choice.');result.useStock=raw.useStock;}
  return result;
}
export function chainRequest(raw,key) {
  fields(raw,['id','recipeId','quantity','characterId','mode','choices','bankerId','sellSurplus'],'Manufacturing request');
  requireValue(!raw.id||raw.id===key,'Manufacturing plan ID mismatch.');
  return {id:key,recipeId:recipeId(raw.recipeId),quantity:quantity(raw.quantity,'Requested units'),characterId:optionalId(raw.characterId),
    mode:oneOf(raw.mode,['cash','economic','manual','buy','make'],'sourcing strategy'),bankerId:optionalId(raw.bankerId),
    choices:dictionary(raw.choices??{},'Sourcing choices',2000,(v,k)=>{itemKey(k);return option(v);}),
    sellSurplus:[...new Set(list(raw.sellSurplus??[],'Surplus sale selection',2000).map(n=>quantity(n,'Surplus item ID')))]};
}
export function chainMarket(raw) {
  fields(raw,['region','houseId','basis','snapshotUtc'],'Manufacturing market');
  requireValue(auctionHouses.has(raw.houseId),'Unsupported auction house.');
  return {region:oneOf(raw.region,['EU','NA'],'region'),houseId:raw.houseId,basis:oneOf(raw.basis,['recent','ask'],'sale price basis'),
    snapshotUtc:optional(raw.snapshotUtc,n=>instant(n,'Quote timestamp'))};
}
// Freeze only JSON data. This limit also applies to an imported older projection
// whose recipe or original market book is no longer available for reconstruction.
function checkedTree(root) {
  let visited=0;
  function visit(v,depth){
    requireValue(++visited<=200000 && depth<=100,'Manufacturing projection exceeds its size limit.',413);
    if(v===null||typeof v==='boolean')return;
    if(typeof v==='number'){requireValue(Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER,'Invalid projection number.');return;}
    if(typeof v==='string'){requireValue(v.length<=2048&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v),'Invalid projection text.');return;}
    const values=Array.isArray(v)?v:Object.values(object(v,'Manufacturing projection'));
    for(const child of values)visit(child,depth+1);
  }
  visit(root,0);
}
const opLabel=value=>text(value,'Operation ID',256);
export function projection(raw,market) {
  object(raw,'Manufacturing projection');checkedTree(raw);
  const scope=object(raw.market,'Quoted market');
  requireValue(scope.region===market.region && scope.houseId===market.houseId && scope.basis===market.basis &&
    (scope.snapshot==null?null:instant(scope.snapshot,'Snapshot'))===market.snapshotUtc,'Manufacturing projection market differs from the saved market.');
  for(const [key,value] of Object.entries(object(raw.financials,'Manufacturing finances'))){
    requireValue(value===null||Number.isSafeInteger(value),'Financial value must be whole copper: '+key);
  }
  const checkNotes=(value,label)=>list(value,label,12000).forEach(note=>text(note,label,2048));
  for(const key of ['blockers','warnings'])checkNotes(raw[key],key);
  const nodes=new Set();
  for(const node of list(raw.components,'Manufacturing components',4000)){
    object(node,'Component'); const key=id(node.id,'Component ID');
    requireValue(!nodes.has(key) && (node.parentId===null||nodes.has(node.parentId)),'Invalid component hierarchy.');
    nodes.add(key);quantity(node.itemId,'Component item');quantity(node.quantity,'Required component quantity');
    for(const choice of list(node.alternatives,'Component alternatives',10000)){
      object(choice,'Source option');text(choice.method,'Source method');
    }
  }
  const seen=new Set();
  for(const op of list(raw.operations,'Manufacturing sequence',12000)) {
    object(op,'Operation');opLabel(op.id);
    requireValue(!seen.has(op.id),'Duplicate manufacturing operation.');
    for(const dep of list(op.dependsOn,'Operation dependencies',12000))requireValue(seen.has(dep),'Manufacturing dependencies are missing or out of order.');
    seen.add(op.id);checkNotes(op.blockers,'Operation blockers');
    oneOf(op.type,['purchase','transfer','craft','gather','wait','list'],'operation type');
    quantity(op.itemId,'Operation item ID');whole(op.quantity,'Operation units',2_147_483_647);
    if(op.characterId!=null)id(op.characterId,'Operation character');
    if(op.recipeId!=null)recipeId(op.recipeId);
  }
  for(const key of ['surplus','shopping','sales','transfers','cooldownOperations']){
    for(const row of list(raw[key],key,12000)){
      object(row,key);quantity(row.itemId,'Item ID');quantity(row.quantity,'Units');
    }
  }
  for(const a of list(raw.allocations,'Stock allocations',10000)){
    object(a,'Stock allocation');id(a.inventoryId,'Inventory ID');id(a.characterId,'Reserved recipient');quantity(a.quantity,'Reserved units');
  }
  return raw;
}
export function chainOverheads(raw) {
  return dictionary(raw??{},'Manufacturing overheads',10000,(n,k)=>{recipeId(k);return whole(n,'Manufacturing overhead');});
}
function planRecord(raw) {
  fields(raw,['id','name','request','market','overheads','createdAt','updatedAt','result'],'Saved manufacturing plan');
  const key=id(raw.id,'Plan ID'), market=chainMarket(raw.market);
  return {id:key,name:text(raw.name,'Plan name'),request:chainRequest(raw.request,key),market,overheads:chainOverheads(raw.overheads),
    createdAt:instant(raw.createdAt,'Plan creation'),updatedAt:instant(raw.updatedAt,'Plan update'),result:projection(raw.result,market)};
}
export function validateChains(raw) {
  const plans=list(raw,'Manufacturing plans',250).map(planRecord);
  for(const p of plans) requireValue(p.result.recipeId===p.request.recipeId && p.result.quantity===p.request.quantity,'Saved calculation differs from its request.');
  unique(plans.map(p=>p.id),'Manufacturing plan IDs');return plans;
}
export async function resolvePlan({doc,request,market,overheads,catalog,getMarket,now=Date.now()}) {
  const book=await getMarket?.(market.region,market.houseId);
  requireValue(!book||(book.region===market.region && book.house_id===market.houseId),'Price book returned for a different market.',409);
  const stamp=book?.snapshot_utc==null?null:instant(book.snapshot_utc,'Market timestamp');
  requireValue(stamp===market.snapshotUtc,'Market prices changed. Recalculate the chain before continuing.',409);
  const [ruleset,house]=auctionHouses.get(market.houseId);
  const effective={region:market.region,house_id:market.houseId,ruleset,house,items:{},snapshot_utc:null,...book};
  return JSON.parse(JSON.stringify(buildChain({plan:request,catalog,market:effective,doc,basis:market.basis,overheads,now})));
}
export async function changeChain(doc,action,payload,{catalog,getMarket}) {
  if(action==='releaseChain'||action==='deleteChain'){
    fields(payload,['id'],'Manufacturing plan command');const key=id(payload.id,'Plan ID');
    const index=doc.chainPlans.findIndex(p=>p.id===key);requireValue(index>=0,'Saved chain no longer exists.',404);
    changeWarehouse(doc,'releasePlan',{planId:key},catalog);
    if(action==='deleteChain')doc.chainPlans.splice(index,1);
    return;
  }
  fields(payload,['id','name','request','market','result','reserve','overheads'],'Save manufacturing plan');
  requireValue(typeof payload.reserve==='boolean','Select whether to reserve warehouse stock.');
  const key=id(payload.id??randomUUID(),'Plan ID'), name=text(payload.name,'Plan name');
  const old=doc.chainPlans.find(p=>p.id===key), market=chainMarket(payload.market), request=chainRequest(payload.request,key), overheads=chainOverheads(payload.overheads);
  requireValue(old||!doc.reservations.some(r=>r.planId===key),'Plan ID is already in use.',409);
  const result=await resolvePlan({doc,catalog,getMarket,market,request,overheads});
  if(payload.result){
    // Only the main process chooses the saved quote, operations, and stock holds.
    // Confirm the material consequences still match the user's visible calculation.
    const visible=projection(payload.result,market);
    for(const k of ['allocations','financials'])requireValue(isDeepStrictEqual(visible[k],result[k]),'The chain changed. Recalculate it before saving.',409);
  }
  const stamp=new Date().toISOString();
  const saved=planRecord({id:key,name,market,request,overheads,createdAt:old?.createdAt??stamp,updatedAt:stamp,result});
  if(payload.reserve && result.allocations.length) {
    changeWarehouse(doc,'reservePlan',{planId:key,label:name,allocations:result.allocations.map(({inventoryId,characterId,quantity})=>({inventoryId,characterId,quantity}))},catalog);
  } else changeWarehouse(doc,'releasePlan',{planId:key},catalog);
  if(old)doc.chainPlans[doc.chainPlans.indexOf(old)]=saved;else doc.chainPlans.push(saved);
}
