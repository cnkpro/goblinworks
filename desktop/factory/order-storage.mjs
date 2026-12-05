import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {recipeGraph,producerState,sum} from '../../public/factory/manufacturing/graph.js';
import {characterMatchesMarket} from '../../public/factory/eligibility.js';
import {cooldownKey,cooldownState,timedRecipe} from '../../public/factory/operations/resources.js';
import {scheduleFactory,capacityConflicts} from '../../public/factory/operations/scheduler.js';
import {resolvePlan} from './chains.mjs';
import {changeWarehouse} from './warehouse.mjs';
import {observeCooldown} from './cooldown-records.mjs';
import {openOrder,remainingCash,pricedBasket,checkCapital,repriceBasket} from './order-finance.mjs';
import {recordStock} from './order-inventory.mjs';
import {operationsSettings} from './order-schema.mjs';
import {fields,id,instant,oneOf,optional,requireValue,whole} from './values.mjs';

const find=(rows,key,label)=>{id(key);const row=rows.find(o=>o.id===key);requireValue(row,label+' no longer exists.',404);return row;};
const count=(order,op)=>order.completions.filter(e=>e.operationId===op.id).reduce((a,e)=>a+e.crafts,0);
const done=(order,op)=>count(order,op)===(op.type==='craft'?op.crafts:1);
const sameRoute=result=>result.operations.map(op=>[op.id,op.type,op.itemId,op.quantity,op.characterId,op.fromCharacterId??null,op.recipeId??null,op.method??null,op.sources,op.dependsOn]);
function checkSlots(doc,catalog,order){
  const schedule=scheduleFactory({doc,catalog});
  requireValue(!capacityConflicts(schedule,order.id).length,'This character already has a competing cooldown commitment with unresolved timing.',409);
}
async function approve(doc,p,{catalog,getMarket}){
  fields(p,['id','planId','priority','targetAt','budgetCopper'],'Approve order');
  const plan=find(doc.chainPlans,p.planId,'Saved plan'), key=id(p.id??randomUUID(),'Order ID');
  requireValue(![...doc.orders,...doc.chainPlans].some(o=>o.id===key)&&!doc.reservations.some(r=>r.planId===key),'Order ID is already in use.',409);
  requireValue(!doc.orders.some(o=>o.planId===p.planId&&openOrder(o)),'This plan already has an active order.',409);
  const book=await getMarket?.(plan.market.region,plan.market.houseId);
  requireValue(book?.snapshot_utc,'Approval requires a compatible price snapshot.',409);
  const original=await resolvePlan({...plan,doc,catalog,getMarket:()=>book});
  requireValue(['allocations','financials'].every(k=>isDeepStrictEqual(original[k],plan.result[k]))&&
    isDeepStrictEqual(sameRoute(original),sameRoute(plan.result)),'Stock, sources or costs changed. Edit and reprice the saved chain before approval.',409);
  requireValue(original.operations.length && original.operations.some(op=>op.type==='craft')&&original.operations.every(op=>op.characterId&&op.quantity>0),
    'Assign every step to a character and resolve invalid yields before approval.',409);
  const inputStock=original.allocations.map(a=>{
    const {itemId,binding,acquisitionUnitCopper}=find(doc.inventory,a.inventoryId,'Allocated stock');
    return {entry:{itemId,binding,acquisitionUnitCopper},quantity:a.quantity};
  });
  const stepCosts=pricedBasket(original,plan.overheads,catalog,book),estimate=sum(Object.values(stepCosts));
  requireValue(estimate!==null,'An external purchase or crafting cost is unpriced. Resolve it before approval.',409);
  const budgetCopper=whole(p.budgetCopper??estimate,'Approved order budget');
  requireValue(estimate<=budgetCopper,'Order exceeds the approved budget.',409);
  const stamp=new Date().toISOString();
  const order={id:key,planId:plan.id,name:plan.name,status:'approved',priority:p.priority??3,targetAt:optional(p.targetAt,n=>instant(n,'Target date')),
    createdAt:stamp,updatedAt:stamp,market:plan.market,request:plan.request,overheads:plan.overheads,original,latest:null,
    stepCosts,inputStock,outputs:[],completions:[],commitments:[],budgetCopper};
  order.commitments=remainingCash(order);checkCapital(doc,order);
  changeWarehouse(doc,'releasePlan',{planId:plan.id},catalog);
  if(original.allocations.length)changeWarehouse(doc,'reservePlan',{planId:key,label:plan.name,allocations:original.allocations},catalog);
  doc.orders.push(order);checkSlots(doc,catalog,order);
}
function confirm(doc,order,p,catalog){
  fields(p,['id','operationId','actualQuantity','at','actualCash'],'Confirm actual operation');
  requireValue(order.status==='approved','This order is not active.',409);
  const now=Date.now(),at=p.at?instant(p.at,'Actual completion'):new Date(now).toISOString(),stamp=Date.parse(at);
  requireValue(stamp<=now && at>=order.createdAt && (!order.completions.length||at>=order.completions.at(-1).at),'Actual completion must be after approval and earlier confirmations and cannot be in the future.',409);
  const ops=order.original.operations,op=find(ops,p.operationId,'Order operation'),actor=find(doc.characters,op.characterId,'Assigned character');
  requireValue(characterMatchesMarket(actor,{region:order.market.region,house_id:order.market.houseId}),'Assigned character no longer uses this market.',409);
  requireValue(!done(order,op)&&op.dependsOn.every(dep=>done(order,find(ops,dep,'Prerequisite'))),'Confirm outstanding prerequisites before this operation.',409);
  const recipe=op.type==='craft'?recipeGraph(catalog).recipes.get(op.recipeId):null;
  if(op.type==='craft'){
    requireValue(recipe&&recipe.output_id===op.itemId && recipe.quantity*op.crafts===op.quantity,'This recipe changed or retired. Review the order.',409);
    const amounts=new Map(),expected=new Map();
    for(const s of op.sources)amounts.set(s.itemId,(amounts.get(s.itemId)||0)+s.quantity);
    for(const m of recipe.materials??[])expected.set(m.item,(expected.get(m.item)||0)+m.count*op.crafts);
    requireValue(expected.size && isDeepStrictEqual(expected,amounts),'Current material requirements differ from the approved recipe.',409);
    const ability=producerState(actor,recipe,stamp);
    requireValue(!ability.blockers.length,'Cannot confirm craft: '+ability.blockers.join(' / '),409);
  }else if(op.type==='wait')requireValue(false,'This material has no confirmed source. Replan with a verified source.',409);
  const timed=recipe&&timedRecipe(recipe),crafts=recipe&&!timed?op.crafts:1;
  if(timed){
    const evidence=cooldownState(doc,actor,recipe,stamp);
    requireValue(evidence.status==='ready'&&(!evidence.verifiedAt||evidence.verifiedAt<=at),'Verify this character’s cooldown is ready at the actual time.',409);
    const slots=scheduleFactory({doc,catalog,now:stamp}).capacity.filter(c=>c.key===cooldownKey(recipe,actor.id));
    requireValue(!slots.length||slots[0].orderId===order.id&&slots[0].operationId===op.id,'An earlier operation holds this cooldown capacity.',409);
  }
  const actualQuantity=whole(p.actualQuantity,'Actual units',2_147_483_647),minimum=recipe?recipe.quantity*crafts:op.quantity;
  requireValue(actualQuantity>0&&(recipe?.yield_variable?actualQuantity>=minimum:actualQuantity===minimum),'Actual quantity does not match the confirmed operation.',409);
  if(recipe?.yield_variable && Number.isSafeInteger(recipe.yield_max))requireValue(actualQuantity<=recipe.yield_max*crafts,'Actual units exceed the catalog maximum yield.',409);
  const allowed=order.stepCosts[op.id]/(recipe?op.crafts:1)*crafts;
  const actualCash=whole(p.actualCash??(op.type==='purchase'||allowed>0?null:0),'Actual cash cost');
  const spent=sum(order.completions.map(e=>e.actualCash)), reserved=sum(order.commitments.map(c=>c.amount));
  requireValue(spent!==null&&reserved!==null&&actualCash<=order.budgetCopper-spent-(reserved-allowed),
    'Actual cost exceeds the approved total after remaining steps. Keep the order open or cancel and approve a revised plan.',409);
  if(actualCash){
    requireValue(actor.goldCopper!=null&&actualCash<=actor.goldCopper && (!actor.goldUpdatedAt||actor.goldUpdatedAt<=at),'A newer balance exists or confirmed gold is insufficient.',409);
    const others=sum(doc.orders.filter(o=>openOrder(o)&&o.id!==order.id).flatMap(o=>o.commitments.filter(c=>c.characterId===actor.id).map(c=>c.amount)));
    const ownAfter=(order.commitments.find(c=>c.characterId===actor.id)?.amount??0)-allowed;
    requireValue(others!==null && actualCash<=actor.goldCopper-doc.operationsSettings.protectedCopper-others-ownAfter,
      'Spending would use protected or committed gold for remaining operations.',409);
    actor.goldCopper-=actualCash;actor.goldUpdatedAt=at;
  }
  const event={operationId:op.id,at,actualQuantity,actualCash,crafts};
  recordStock(doc,order,op,actor,event,catalog);order.completions.push(event);
  if(timed){
    requireValue(Number.isSafeInteger(recipe.cooldown_seconds)&&recipe.cooldown_seconds>0,'Effective cooldown duration is unknown.',409);
    observeCooldown(doc,actor,recipe,{verifiedAt:at,lastUsedAt:at,nextAvailableAt:new Date(stamp+recipe.cooldown_seconds*1000).toISOString(),source:'completion'});
  }
  order.commitments=remainingCash(order);
  if(ops.every(o=>done(order,o))){order.status='completed';changeWarehouse(doc,'releasePlan',{planId:order.id},catalog);}
}
export async function changeOrder(doc,action,p,services){
  if(action==='saveOperationsSettings'){
    fields(p,['settings'],'Change operations settings');const previous=doc.operationsSettings.protectedCopper;
    doc.operationsSettings=operationsSettings(p.settings);
    if(doc.operationsSettings.protectedCopper>previous)for(const o of doc.orders.filter(openOrder))checkCapital(doc,o);
    return;
  }
  if(action==='approveOrder')return approve(doc,p,services);
  const order=find(doc.orders,p.id,'Production order');
  if(action==='confirmOperation')confirm(doc,order,p,services.catalog);
  else if(action==='setOrderStatus'){
    fields(p,['id','status'],'Order status');const status=oneOf(p.status,['approved','paused','cancelled'],'order status');
    requireValue(openOrder(order),'This order has closed.',409);
    order.status=status;
    if(status==='cancelled'){
      changeWarehouse(doc,'releasePlan',{planId:order.id},services.catalog);order.commitments=[];for(const x of order.outputs)x.reserved=0;
    }else if(status==='approved'){checkCapital(doc,order);checkSlots(doc,services.catalog,order);}
  }else{
    fields(p,['id','snapshotUtc'],'Reprice order');
    const book=await services.getMarket?.(order.market.region,order.market.houseId);
    const stamp=instant(p.snapshotUtc,'Requested price snapshot');
    requireValue(book?.region===order.market.region&&book.house_id===order.market.houseId&&instant(book.snapshot_utc,'Price snapshot')===stamp,
      'Refresh this order’s auction market before repricing.',409);
    order.latest={at:new Date().toISOString(),market:{...order.market,snapshotUtc:stamp},result:repriceBasket(order,services.catalog,book)};
  }
  order.updatedAt=new Date().toISOString();
}
