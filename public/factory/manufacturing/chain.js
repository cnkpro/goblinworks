import {saleQuote} from '../../production.js';
import {characterMatchesMarket} from '../eligibility.js';
import {availableStock,canUseStock,reservedQuantities,sameStockMarket} from '../stock.js';
import {positive,whole,product,sum,tradeable,recipeGraph,producerState,producerOptions} from './graph.js';
import {auctionQuote,financialSummary,vendorOffer} from './costing.js';

const modes=['cash','economic','manual','buy','make'];
const unique=values=>[...new Set(values)];
function grouped(map,key,value){if(!map.has(key))map.set(key,[]);map.get(key).push(value);}
function add(map,key,qty){map.set(key,sum([map.get(key)||0,qty]));}
function requirements(recipe,crafts) {
  if(!Array.isArray(recipe?.materials)||!recipe.materials.length)return null;
  const inputs=new Map();
  for(const m of recipe.materials){
    const quantity=product(m.count,crafts);
    if(!positive(m.item)||!positive(quantity))return null;
    add(inputs,m.item,quantity);
    if(!positive(inputs.get(m.item)))return null;
  }
  return [...inputs].map(([itemId,quantity])=>({itemId,quantity}));
}
function minimum(rows,key) {
  return rows.reduce((best,row)=>!best || (row[key]??Infinity)<(best[key]??Infinity)?row:best,null);
}

// A read-only local comparison uses currently available lots. The committed pass
// consumes each lot once and requotes combined purchases against actual depth.
export function buildChain({plan,catalog,market,doc,basis='recent',overheads={},now=Date.now()}) {
  const graph=recipeGraph(catalog),mode=modes.includes(plan.mode)?plan.mode:'cash';
  const byCharacter=new Map(doc.characters.map(c=>[c.id,c]));
  const stock=new Map(), reserved=reservedQuantities(doc,plan.id), left=new Map();
  for(const e of doc.inventory||[]){
    grouped(stock,e.itemId,e);left.set(e.id,availableStock(e,doc,plan.id,reserved));
  }
  const components=[],operations=[],blockers=[],warnings=new Set(),pending=[],consumed=[],projected=[],overheadCharges=[];
  const saleTotals=new Map(),producerCache=new Map(),choiceCache=new Map();
  let unpricedInputs=false, work=0;
  const choice=id=>plan.choices?.[id]||{};
  function people(recipe,to){
    const key=recipe.id+'|'+(to?.id||'');
    if(!producerCache.has(key))producerCache.set(key,producerOptions(recipe,to,doc,market,catalog,now));
    return producerCache.get(key);
  }
  function usable(entry,to){
    return to&&canUseStock(entry,to,doc,byCharacter.get(entry.characterId))&&
      (entry.characterId===to.id||tradeable(catalog.items[entry.itemId]));
  }
  function stockOffer(id,needed,to){
    const lots=(stock.get(id)||[]).filter(e=>usable(e,to)).sort((a,b)=>
      Number(a.characterId!==to.id)-Number(b.characterId!==to.id) || Number(a.binding==='unbound')-Number(b.binding==='unbound'));
    let remaining=needed,saleable=0,unverified=false;
    const take=[];
    for(const entry of lots){
      const quantity=Math.min(remaining,left.get(entry.id)||0);
      if(!quantity)continue;
      take.push({entry,quantity});remaining-=quantity;
      if(entry.binding==='unbound'&&tradeable(catalog.items[id]))saleable+=quantity;
      else if(!['soulbound','account-bound'].includes(entry.binding)&&catalog.items[id]?.binding!==1)unverified=true;
      if(!remaining)break;
    }
    const economic=unverified?null:saleable?saleQuote(id,saleable,catalog,market,basis).net:0;
    return {take,quantity:needed-remaining,economic,lots};
  }
  function canSend(id,from,to){return from&&to&&(from.id===to.id || sameStockMarket(from,to)&&tradeable(catalog.items[id]));}
  function roleOptions(id,to,path){
    const result=[];
    for(const recipe of graph.outputs.get(id)||[]){
      const loop=path.has(id);
      const candidates=people(recipe,to);
      if(!candidates.length)result.push({method:'make',recipeId:recipe.id,characterId:null,reason:'No compatible manufacturing character.',blockers:['No compatible manufacturing character.']});
      for(const actor of candidates){
        const issues=loop?['Circular dependency through '+id+'.']:actor.blockers;
        result.push({method:'make',recipeId:recipe.id,characterId:actor.characterId,readyAt:actor.readyAt,
          blockers:issues,reason:issues[0]||(actor.readyAt?'Known cooldown ends '+actor.readyAt+'.':'Known producer and recorded requirements satisfied.')});
      }
    }
    return result;
  }
  function decide(rows,pref) {
    const forced=pref.method && pref.method!=='auto';
    if(forced){
      return rows.find(r=>r.method===pref.method && (!pref.recipeId||r.recipeId===pref.recipeId) &&
        (!pref.characterId||r.characterId===pref.characterId)&&!r.blockers.length)||
        rows.find(r=>r.method===pref.method&&(!pref.recipeId||r.recipeId===pref.recipeId)&&(!pref.characterId||r.characterId===pref.characterId))||
        {method:'wait',cash:null,economic:null,reason:'Requested sourcing choice or producer is unavailable.',blockers:['Requested sourcing choice or producer is unavailable.']};
    }
    const allowed=rows.filter(r=>!r.blockers.length && !['wait','gather'].includes(r.method));
    if(mode==='make'){
      const make=minimum(allowed.filter(r=>r.method==='make'),'cash');
      if(make)return make;
    }
    const choices=['buy','manual'].includes(mode)?allowed.filter(r=>r.method!=='make'):allowed;
    return minimum(choices,mode==='economic'?'economic':'cash')||rows[0];
  }
  function compare(id,qty,to,path,level){
    const buy=auctionQuote(catalog,market,id,qty),vendor=vendorOffer(catalog,id);
    const rows=[{method:'auction',cash:buy.cost,economic:buy.cost,reason:buy.reason||'Verified visible listing depth.',blockers:buy.cost===null?[buy.reason]:[]}];
    if(vendor){const price=product(qty,vendor.unitCopper);rows.push({method:'vendor',cash:price,economic:price,reason:String(vendor.source),blockers:[]});}
    for(const opt of roleOptions(id,to,path)){
      const recipe=graph.recipes.get(opt.recipeId),crafts=Math.ceil(qty/recipe.quantity);
      const inputs=requirements(recipe,crafts),cash=[product(overheads[recipe.id]??0,crafts)],economic=[...cash];
      if(!opt.blockers.length && inputs && !path.has(id) && level<48 && work<15000){
        const next=new Set(path).add(id);
        const actor=byCharacter.get(opt.characterId);
        for(const m of inputs){
          const cost=estimate(m.itemId,m.quantity,actor,next,level+1);
          cash.push(cost.cash);economic.push(cost.economic);
        }
      } else {cash.push(null);economic.push(null);}
      rows.push({...opt,cash:sum(cash),economic:sum(economic),crafts,surplus:crafts*recipe.quantity-qty});
    }
    for(const method of ['wait','gather'])rows.push({method,cash:null,economic:null,reason:method==='wait'?'Await an external dependency.':'Gather manually; time and yield are unknown.',blockers:[]});
    return rows;
  }
  function estimate(id,qty,to,path,level){
    if(!positive(qty)||level>=48 || ++work>15000)return {cash:null,economic:null};
    const key=JSON.stringify([id,qty,to?.id,[...path]]);
    if(choiceCache.has(key))return choiceCache.get(key);
    const pref=choice(id),available=stockOffer(id,qty,to);
    let own=mode!=='buy'&&pref.useStock!==false?available.quantity:0;
    let remainder=own===qty?{cash:0,economic:0}:decide(compare(id,qty-own,to,path,level),pref);
    let result={cash:remainder.cash,economic:sum([own?available.economic:0,remainder.economic])};
    if(own && mode==='economic' && pref.useStock!==true) {
      const other=decide(compare(id,qty,to,path,level),pref);
      if(other.economic!==null&&(result.economic===null||other.economic<result.economic))result=other;
    }
    choiceCache.set(key,result);return result;
  }
  function operation(type,itemId,quantity,characterId,fields={}) {
    const op={id:'op'+(operations.length+1),type,itemId,quantity,characterId:characterId||null,
      durationSeconds:null,dependsOn:[],blockers:[],sources:[],stock:[],...fields};
    operations.push(op);return op;
  }
  function source(itemId,quantity,op,entry){return entry?{itemId,quantity,inventoryId:entry.id}:{itemId,quantity,operationId:op.id};}
  function move(itemId,qty,from,to,origin,approvedStockTransfer=false) {
    if(from?.id===to?.id)return origin;
    const deps=origin.operationId?[origin.operationId]:[];
    const op=operation('transfer',itemId,qty,to?.id,{fromCharacterId:from?.id||null,dependsOn:deps,sources:[origin],
      stock:origin.inventoryId?[{inventoryId:origin.inventoryId,characterId:to?.id||null,quantity:qty}]:[]});
    if(!approvedStockTransfer&&!canSend(itemId,from,to)){op.blockers.push('Transfer compatibility is unresolved.');blockers.push(...op.blockers);}
    return source(itemId,qty,op);
  }
  function charge(recipe,crafts){overheadCharges.push(product(overheads[recipe.id]??0,crafts));}
  function make(recipe,needed,actor,node,path,depth,state) {
    const crafts=positive(recipe.quantity)?Math.ceil(needed/recipe.quantity):null, units=product(crafts,recipe.quantity);
    const inputs=requirements(recipe,crafts),sources=[];
    node.crafts=crafts;node.surplus=units===null?null:units-needed;node.recipeId=recipe.id;node.producerId=actor?.id||null;
    const issues=[...state.blockers];
    if(!inputs||!positive(units)){issues.push('Missing materials or invalid guaranteed yield for '+recipe.name+'.');unpricedInputs=true;}
    if(inputs && positive(units)){
      for(const m of inputs)sources.push(...resolve(m.itemId,m.quantity,actor,node,new Set(path).add(recipe.output_id),depth+1));
    }
    charge(recipe,crafts);
    const duration=Number.isFinite(recipe.seconds_per_craft)&&recipe.seconds_per_craft>0?recipe.seconds_per_craft*crafts:null;
    const op=operation('craft',recipe.output_id,units??0,actor?.id,{recipeId:recipe.id,crafts,estimatedCash:product(overheads[recipe.id]??0,crafts),inputs:inputs||[],sources,
      stock:sources.filter(s=>s.inventoryId).map(s=>({inventoryId:s.inventoryId,characterId:actor?.id||null,quantity:s.quantity})),
      dependsOn:unique(sources.map(s=>s.operationId).filter(Boolean)),durationSeconds:duration,readyAt:state.readyAt,
      cooldownSeconds:whole(recipe.cooldown_seconds)?recipe.cooldown_seconds:null,cooldownGroup:recipe.requirements?.cooldown_group??null,blockers:issues});
    node.operationId=op.id;
    blockers.push(...issues);for(const w of state.warnings||[])warnings.add(w);
    if(recipe.yield_variable)warnings.add(recipe.name+' uses its guaranteed minimum yield. Additional output is unconfirmed.');
    if(units>needed)projected.push({itemId:recipe.output_id,quantity:units-needed,characterId:actor?.id||null,operationId:op.id});
    return op;
  }
  function component(itemId,quantity,to,parent,depth) {
    const node={id:'n'+(components.length+1),parentId:parent?.id||null,depth,itemId,quantity,characterId:to?.id||null,owned:0,reserved:0,transferable:0,
      missing:quantity,method:'wait',reason:'',alternatives:[],crafts:0,surplus:0,projectedUsed:0};
    components.push(node);return node;
  }
  function resolve(itemId,quantity,to,parent,path,depth) {
    if(components.length>=4000 || depth>48)throw new RangeError('Chain exceeds the practical planning limit. Choose a purchased intermediate.');
    const node=component(itemId,quantity,to,parent,depth),result=[];
    for(const lot of projected){
      if(lot.itemId!==itemId||!lot.quantity||!canSend(itemId,byCharacter.get(lot.characterId),to))continue;
      const used=Math.min(quantity-node.projectedUsed,lot.quantity);
      lot.quantity-=used;node.projectedUsed+=used;
      result.push(move(itemId,used,byCharacter.get(lot.characterId),to,{itemId,quantity:used,operationId:lot.operationId}));
      if(node.projectedUsed===quantity)break;
    }
    const need=quantity-node.projectedUsed,pref=choice(itemId),offer=stockOffer(itemId,need,to);
    node.reserved=sum(offer.lots.map(e=>(reserved.get(e.id)||0)+(e.strategicReserve||0)));
    node.transferable=sum(offer.lots.map(e=>left.get(e.id)||0));
    let useOwned=mode!=='buy' && pref.useStock!==false && offer.quantity>0;
    choiceCache.clear();
    let remaining=need-(useOwned?offer.quantity:0);
    const options=need?compare(itemId,remaining||need,to,path,depth):[];
    let chosen=remaining?decide(options,pref):null;
    if(useOwned && mode==='economic' && pref.useStock!==true){
      const noStock=compare(itemId,need,to,path,depth),other=decide(noStock,pref);
      const combined=sum([offer.economic,chosen?chosen.economic:0]);
      if(other.economic!==null&&(combined===null||other.economic<combined)){useOwned=false;remaining=need;chosen=other;node.alternatives=noStock;}
    }
    if(!node.alternatives.length)node.alternatives=options;
    if(useOwned){
      for(const {entry,quantity:used} of offer.take){
        left.set(entry.id,left.get(entry.id)-used);consumed.push({entry,quantity:used,characterId:to.id});
        result.push(move(itemId,used,byCharacter.get(entry.characterId),to,source(itemId,used,null,entry),true));
      }
      node.owned=offer.quantity;
    }
    node.missing=remaining;
    if(!remaining){node.method=node.owned?'stock':'surplus';node.reason='Required units covered by compatible stock or earlier production.';return result;}
    node.method=chosen.method;node.reason=chosen.reason;
    if(chosen.method==='make'&&!path.has(itemId)&&graph.recipes.has(chosen.recipeId)){
      const recipe=graph.recipes.get(chosen.recipeId),actor=byCharacter.get(chosen.characterId);
      const status=producerState(actor,recipe,now);
      const op=make(recipe,remaining,actor,node,path,depth,status);
      result.push(move(itemId,remaining,actor,to,source(itemId,remaining,op)));
    }else if(['auction','vendor'].includes(chosen.method)){
      const op=operation('purchase',itemId,remaining,to?.id,{method:chosen.method});
      pending.push({itemId,quantity:remaining,method:chosen.method,operation:op});
      result.push(source(itemId,remaining,op));
    }else{
      const reason=chosen.method==='make'?'Circular dependency through item '+itemId+'.':chosen.reason;
      node.reason=reason;
      const op=operation(chosen.method==='gather'?'gather':'wait',itemId,remaining,to?.id,{blockers:[reason]});
      blockers.push(reason);unpricedInputs=true;result.push(source(itemId,remaining,op));
    }
    return result;
  }

  const root=graph.recipes.get(plan.recipeId);
  let owner=byCharacter.get(plan.characterId),rootOp;
  if(!root || !positive(plan.quantity) || plan.quantity>1000000 || !positive(root.output_id)){
    blockers.push('Recipe is retired, has no item output, or requested units are outside the 1–1,000,000 range.');unpricedInputs=true;
  } else {
    if(!owner&&!plan.characterId){const candidate=people(root,null).find(c=>!c.blockers.length);owner=byCharacter.get(candidate?.characterId);}
    const status=producerState(owner,root,now);
    if(owner&&!characterMatchesMarket(owner,market)){status.blockers.push('Assigned character does not use this auction market.');owner=null;}
    const head=component(root.output_id,plan.quantity,owner,null,0);
    head.method='make';head.reason='Requested finished product.';
    try{rootOp=make(root,plan.quantity,owner,head,new Set(),0,status);}
    catch(error){if(!(error instanceof RangeError))throw error;blockers.push(error.message);unpricedInputs=true;}
  }

  function list(itemId,quantity,actor,origin) {
    const item=catalog.items[itemId];
    if(!tradeable(item)){
      warnings.add((item?.name||'Item '+itemId)+(item?.binding==null?' has unverified auction eligibility':' is bound')+' and will stay with the crafter.');
      return false;
    }
    const target=plan.bankerId?byCharacter.get(plan.bankerId):actor;
    const sources=[move(itemId,quantity,actor,target,origin)];
    const op=operation('list',itemId,quantity,target?.id,{dependsOn:unique(sources.map(s=>s.operationId).filter(Boolean)),sources});
    if(plan.bankerId&&!target){op.blockers.push('Selected distribution character is unavailable.');blockers.push(...op.blockers);}
    add(saleTotals,itemId,quantity);return true;
  }
  if(rootOp?.quantity>=plan.quantity)list(root.output_id,plan.quantity,owner,source(root.output_id,plan.quantity,rootOp));
  const surplus=projected.filter(l=>l.quantity>0).map(l=>({...l,sell:(plan.sellSurplus||[]).includes(l.itemId)}));
  for(const lot of surplus)if(lot.sell)lot.sell=list(lot.itemId,lot.quantity,byCharacter.get(lot.characterId),{itemId:lot.itemId,quantity:lot.quantity,operationId:lot.operationId});

  const orders=new Map();
  for(const row of pending)grouped(orders,row.itemId+':'+row.method,row);
  const shopping=[];
  for(const rows of orders.values()){
    const {itemId,method}=rows[0],quantity=sum(rows.map(r=>r.quantity));
    const vendor=vendorOffer(catalog,itemId);
    const q=method==='vendor'?{cost:product(vendor?.unitCopper,quantity),purchased:quantity,reason:vendor?.source||''}:auctionQuote(catalog,market,itemId,quantity);
    // Attribute each fill once in operation order, preserving the consolidated book total.
    const fills=method==='vendor'?[{quantity,price:vendor?.unitCopper}]:q.fills||[];
    let fill=0,taken=0;
    for(const row of rows){
      let units=row.quantity,cost=0;
      while(units>0&&fill<fills.length){
        const lot=fills[fill],n=Math.min(units,lot.quantity-taken);
        cost+=n*lot.price;units-=n;taken+=n;
        if(taken===lot.quantity){fill++;taken=0;}
      }
      row.operation.estimatedCash=q.cost!==null&&units===0&&whole(cost)?cost:null;
    }
    const reason=q.reason||'Quoted across all branches.';
    shopping.push({itemId,quantity,method,cost:q.cost,covered:q.purchased,reason});
    if(q.cost===null){const warning=(catalog.items[itemId]?.name||'Item '+itemId)+': '+reason;blockers.push(warning);for(const row of rows)row.operation.blockers.push(warning);}
  }
  const sales=[...saleTotals].map(([itemId,quantity])=>({itemId,quantity,...saleQuote(itemId,quantity,catalog,market,basis)}));
  for(const s of sales)if(s.net===null)warnings.add(s.reason);
  const totals=new Map();
  for(const {entry,quantity,characterId} of consumed){const key=entry.id+'|'+characterId;
    if(!totals.has(key))totals.set(key,{inventoryId:entry.id,characterId,quantity:0});totals.get(key).quantity+=quantity;}
  const crafts=operations.filter(o=>o.type==='craft'),financials=financialSummary({catalog,market,basis,shopping,consumed,sales,overheads:overheadCharges,incomplete:unpricedInputs});
  if(!rootOp||rootOp.quantity<plan.quantity){financials.revenue=null;financials.profit=null;financials.incremental=null;}
  if(work>15000)warnings.add('Sourcing comparison reached its work limit. Review the selected branches.');
  return {recipeId:plan.recipeId,quantity:plan.quantity,characterId:owner?.id||null,market:{region:market?.region||null,houseId:market?.house_id||null,snapshot:market?.snapshot_utc||null,basis},
    components,operations,allocations:[...totals.values()],shopping,transfers:operations.filter(o=>o.type==='transfer'),surplus,sales,blockers:unique(blockers),warnings:[...warnings],financials,
    activeSeconds:crafts.every(o=>o.durationSeconds!==null)?crafts.reduce((n,o)=>n+o.durationSeconds,0):null,cooldownOperations:crafts.filter(o=>o.cooldownSeconds>0||o.cooldownGroup!=null)};
}
export function compareChains(args) {
  return unique(['buy','make','cash','economic',args.plan.mode||'manual']).map(mode=>{
    const plan={...args.plan,mode,choices:mode===args.plan.mode?args.plan.choices:{}};
    return {mode,result:buildChain({...args,plan})};
  });
}
