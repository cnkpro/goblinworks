import {priceRecipe,ingredientQuote,saleQuote} from './production.js';
import {createPlanDepth} from './plan-depth.js';
import {characterMatchesMarket,characterLabel,evaluateEligibility} from './factory/eligibility.js';

const storageKey='goblinworks:production-plan:v1';
const maxCrafts=10000;
const escapeText=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const num=n=>n.toLocaleString('en');
function money(n) {
  if(!Number.isFinite(n)) return '<span class="pl-missing">Unpriced</span>';
  const total=Math.abs(n);
  const parts=[[Math.floor(total/10000),'g'],[Math.floor(total/100)%100,'s'],[Math.round(total%100),'c']].filter(p=>p[0]);
  if(!parts.length)parts.push([0,'c']);
  return '<span class="pl-money">'+(n<0?'−':'')+parts.map(([v,u])=>num(v)+'<small>'+u+'</small>').join(' ')+'</span>';
}
const count=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const safeQty=(x,max)=>count(Number(x),max)?Number(x):0;
function addQty(map,id,qty){map.set(id,(map.get(id)||0)+qty);}
function safeTotal(values) {
  if (!values.every(Number.isSafeInteger)) return null;
  const sum=values.reduce((a,b)=>a+b,0);
  return Number.isSafeInteger(sum)?sum:null;
}

// The projected remainder is offered only for divisible commodities with sufficient listed
// quantity. Keep that planning figure separate from the copper covered by actual fills.
function planQuote(id,quantity,market,binding) {
  const quote=ingredientQuote(id,quantity,market?.snapshot_utc?market:null,binding);
  const item=market?.items?.[id];
  let estimate=quote.cost, assumedUnit=null;
  if (quote.cost===null && quote.purchased>0 && item?.kind==='c' && item.listed>=quantity) {
    assumedUnit=quote.fills.at(-1).price;
    estimate=safeTotal([quote.knownCost,(quantity-quote.purchased)*assumedUnit]);
  }
  return {...quote,estimate,assumedUnit};
}
const validMaterial=m=>Number.isSafeInteger(m?.item)&&m.item>0&&Number.isSafeInteger(m.count)&&m.count>0;
const completeMaterials=r=>Array.isArray(r?.materials)&&r.materials.length>0&&r.materials.every(validMaterial);

function optionsFor(catalog){
  const byId=new Map(), byItem=new Map();
  for(const r of catalog.recipes) {
    byId.set(r.id,r);
    if(!r.output_id||!Number.isSafeInteger(r.quantity)||r.quantity<=0||!completeMaterials(r)||r.materials.some(m=>m.item===r.output_id)) continue;
    if(!byItem.has(r.output_id))byItem.set(r.output_id,[]);
    byItem.get(r.output_id).push(r);
  }
  return {byId,byItem};
}
function readPlan() {
  try {
    const raw=JSON.parse(localStorage.getItem(storageKey))||{};
    const dict=value=>value && typeof value==='object'&&!Array.isArray(value)?value:{};
    return {lines:dict(raw.lines), stock:dict(raw.stock), methods:dict(raw.methods), assignments:dict(raw.assignments)};
  } catch {return {lines:{},stock:{},methods:{},assignments:{}};}
}

// A cycle needs starting stock and craft ordering; aggregate flow by itself cannot prove feasibility.
function hasCircularInput(recipes) {
  const inputs = new Map(), pending = new Set(), finished = new Set();
  for (const recipe of recipes) {
    if (!recipe?.output_id) continue;
    if (!inputs.has(recipe.output_id)) inputs.set(recipe.output_id, new Set());
    for (const material of recipe.materials || []) inputs.get(recipe.output_id).add(material.item);
  }
  function visit(id) {
    if (pending.has(id)) return true;
    if (finished.has(id) || !inputs.has(id)) return false;
    pending.add(id);
    for (const input of inputs.get(id)) if (visit(input)) return true;
    pending.delete(id);
    finished.add(id);
    return false;
  }
  return [...inputs.keys()].some(visit);
}

/** Price shared buy lots once for the whole plan, including one optional tier of subcrafts. */
export function calculatePlan(state,catalog,market,basis,lookup=optionsFor(catalog)) {
  const marketKey=market.region+':'+market.house_id;
  const stock=state.stock?.[marketKey]||{};
  const direct=new Map(), leaves=new Map(), crafted=new Map(), outputTotals=new Map();
  const overheadFor=id=>safeQty(state.overheads?.[id],Number.MAX_SAFE_INTEGER);
  let overhead=0;
  const available=new Map(), internal=new Map();
  const lines=Object.entries(state.lines).filter(([,n])=>count(n,maxCrafts)&&n>0).map(([id,crafts])=>{
    const recipe=lookup.byId.get(id);
    if(!recipe)return {id,crafts,recipe:null,row:null};
    const extraCostPerCraft=overheadFor(id);
    overhead+=extraCostPerCraft*crafts;
    const row=priceRecipe(recipe,catalog,market,{crafts,basis,extraCostPerCraft});
    for(const m of recipe.materials||[]) if(validMaterial(m))addQty(direct,m.item,m.count*crafts);
    if(recipe.output_id && row.units_made!==null)addQty(available,recipe.output_id,row.units_made);
    return {id,crafts,recipe,row};
  });
  // Explicit plan lines supply each other first. Only their leftover units can be sold.
  function useProduced(id,needed) {
    const used=Math.min(needed,available.get(id)||0);
    if(used){
      addQty(available,id,-used);
      addQty(internal,id,used);
    }
    return needed-used;
  }
  const components=[];
  for(const [id,gross] of direct){
    const needed=useProduced(id,gross);
    if(!needed)continue;
    const choices=lookup.byItem.get(id)||[], choice=choices.find(r=>r.id===state.methods?.[id]);
    const owned=Math.min(needed,safeQty(stock[id],1_000_000_000));
    const remaining=needed-owned;
    if(choice&&remaining>0){
      const runs=Math.ceil(remaining/choice.quantity);
      overhead+=overheadFor(choice.id)*runs;
      crafted.set(id,owned);
      for(const m of choice.materials)addQty(leaves,m.item,m.count*runs);
      components.push({id,needed,choices,choice,runs,surplus:runs*choice.quantity-remaining});
    } else {
      addQty(leaves,id,needed);
      if(choices.length)components.push({id,needed,choices,choice,runs:0,surplus:0});
    }
  }
  // Reuse remaining explicit output and whole-subcraft surplus for this tier's inputs.
  // An allocated owned component remains an economic cost even if a subcraft made excess.
  const surplusByItem=new Map(components.filter(c=>c.surplus>0).map(c=>[c.id,c]));
  const usedOutputs=new Set([...internal.keys(),...components.filter(c=>c.runs>0).map(c=>c.id)]);
  for(const [id,needed] of leaves){
    let remainder=useProduced(id,needed);
    const component=surplusByItem.get(id);
    if(component){
      component.surplusUsed=Math.min(remainder,component.surplus);
      component.surplus-=component.surplusUsed;
      remainder-=component.surplusUsed;
      if(component.surplusUsed)usedOutputs.add(id);
    }
    if(remainder<needed)usedOutputs.add(id);
    if(remainder)leaves.set(id,remainder);
    else leaves.delete(id);
  }
  for(const [id,owned] of crafted) if(owned)addQty(leaves,id,owned);
  const planningIssues=[];
  if(hasCircularInput([...lines.map(l=>l.recipe),...components.filter(c=>c.runs>0).map(c=>c.choice)])){
    planningIssues.push('Circular material use needs starting stock and a craft order. Separate these crafts to price them.');
  }
  for(const id of usedOutputs){
    const item=catalog.items[id];
    if(item?.binding!=null && ![0,2,3].includes(item.binding)){
      planningIssues.push('Internal use of '+(item.name||'item '+id)+' requires a verified crafter for this bound material.');
    }
  }
  const shopping=[...leaves].map(([id,needed])=>{
    const owned=safeQty(stock[id],1_000_000_000);
    const buy=Math.max(0,needed-owned);
    const item=catalog.items[id];
    const quote=planQuote(id,buy,market,item?.binding);
    const replacement=buy===needed?quote:planQuote(id,needed,market,item?.binding);
    return {id,name:item?.name||'Item '+id,needed,owned,buy,cost:quote.cost,reason:quote.reason,
      covered:quote.purchased,knownCost:quote.knownCost,estimate:quote.estimate,assumedUnit:quote.assumedUnit,
      replacement:replacement.cost,replacementCovered:replacement.purchased,replacementReason:replacement.reason,
      replacementKnown:replacement.knownCost,replacementEstimate:replacement.estimate,replacementAssumedUnit:replacement.assumedUnit};
  }).sort((a,b)=>a.name.localeCompare(b.name));

  const missingRecipe=lines.some(l=>!completeMaterials(l.recipe)) || planningIssues.length>0;
  const cash=missingRecipe?null:safeTotal([overhead,...shopping.map(m=>m.cost)]);
  const fullCost=missingRecipe?null:safeTotal(shopping.map(m=>m.replacement));
  const cashKnown=planningIssues.length?null:safeTotal([overhead,...shopping.map(m=>m.knownCost)]);
  const fullCostKnown=planningIssues.length?null:safeTotal(shopping.map(m=>m.replacementKnown));
  const cashEstimate=missingRecipe?null:safeTotal([overhead,...shopping.map(m=>m.estimate)]);
  const fullCostEstimate=missingRecipe?null:safeTotal(shopping.map(m=>m.replacementEstimate));

  // Attribute internal units to producers in plan order, before checking shared external demand.
  const unassignedInternal=new Map(internal);
  for(const line of lines){
    const output=line.recipe?.output_id, made=line.row?.units_made;
    line.internalUsed=Math.min(unassignedInternal.get(output)||0,made||0);
    if(line.internalUsed)addQty(unassignedInternal,output,-line.internalUsed);
    line.externalUnits=Number.isSafeInteger(made)?made-line.internalUsed:null;
    if(line.externalUnits>0 && line.row.inferred_units_sold_24h!==null)addQty(outputTotals,output,line.externalUnits);
  }
  const demandGaps=new Map();
  if (basis==='recent') {
    for (const [id,quantity] of outputTotals) {
      const sold=market?.items?.[id]?.sold;
      if (Number.isSafeInteger(sold) && sold<quantity) demandGaps.set(id,`Planned output ${quantity} exceeds ${sold} inferred sales in 24h.`);
    }
  }
  for (const line of lines) {
    const gap=demandGaps.get(line.recipe?.output_id);
    const sale=line.internalUsed && line.externalUnits>0
      ? saleQuote(line.recipe.output_id,line.externalUnits,catalog,market,basis) : null;
    const externalProceeds=sale?sale.net:(line.row?.net_proceeds_copper??null);
    line.proceeds=line.externalUnits===0?0:gap?null:externalProceeds;
    if(planningIssues.length)line.proceeds=null;
    line.saleReason=line.proceeds===null?(planningIssues[0] || gap || sale?.reason || line.row?.pricing_notes || 'Recipe unavailable in this catalog.'):'';
  }
  const proceeds=safeTotal(lines.map(l=>l.proceeds));
  const proceedsKnown=planningIssues.length?null:safeTotal(lines.map(l=>l.proceeds??0));
  const profitFor=materials=>proceeds!==null && materials!==null?safeTotal([proceeds,-materials,-overhead]):null;
  return {lines,components,shopping,cash,cashKnown,cashEstimate,fullCost,fullCostKnown,fullCostEstimate,
    overhead,proceeds,proceedsKnown,planningIssues,profit:profitFor(fullCost),profitEstimate:profitFor(fullCostEstimate),demandOK:demandGaps.size===0};
}

export function createProductionPlan(host,{onChange=()=>{},onDepth=()=>{},request,getCharacters=()=>[]}={}) {
  const state=readPlan();
  let catalog=null,lookup=null,market=null,basis='recent',context='',value=null,notice='',deferred=false;
  const depth=createPlanDepth({request,onChange:(source,improved)=>{
    if(improved)onDepth(source);
    if(source!==market)return;
    if(improved && host.hidden){deferred=true;return;}
    if(improved)refresh();
    else checkDepth();
  }});
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(state));}
    catch {notice='Local storage is unavailable. This plan is available until you quit.';}
  }
  function size(){return Object.values(state.lines).filter(n=>count(n,maxCrafts)&&n>0).length;}
  function change(){persist();render();onChange(size());}
  function checkDepth(){
    if(host.hidden || !market?.snapshot_utc || !value)return;
    depth.check(market,value.shopping.filter(m=>catalog.items[m.id]?.binding==null || [0,2,3].includes(catalog.items[m.id].binding)));
    const status=host.querySelector('[data-depth-status]');
    if(status)status.textContent=depth.checking(market)?'Checking additional auction price levels…':'';
  }
  function refresh(){
    const active=host.ownerDocument.activeElement;
    if(host.contains(active) && active.matches('input') && active.value!==active.defaultValue){deferred=true;return;}
    render();
  }
  host.addEventListener('focusout',()=>{if(deferred)queueMicrotask(refresh);});
  function metric(title,exact,estimate,explanation,gain=false){
    const shown=exact??estimate;
    const style=gain && Number.isFinite(shown)?(shown>0?'gain':shown<0?'loss':''):'';
    const amount=Number.isFinite(exact)?money(exact):Number.isFinite(estimate)?'≈ '+money(estimate):'<span class="pl-incomplete">Incomplete</span>';
    return '<div><span>'+title+'</span><strong class="'+style+'">'+amount+'</strong><small class="pl-caption">'+explanation+'</small></div>';
  }
  function coverage(exact,estimate,known,description){
    if(exact!==null)return description;
    const verified=Number.isFinite(known)?money(known)+' verified':'';
    return [Number.isFinite(estimate)?'Projected cost':'Partial pricing',verified].filter(Boolean).join(' · ');
  }
  function materialCost(m){
    if(m.cost!==null)return money(m.cost);
    const remaining=m.buy-m.covered;
    const amount=Number.isFinite(m.estimate)?'≈ '+money(m.estimate):'<span class="pl-missing">Incomplete</span>';
    const progress=num(m.covered)+' of '+num(m.buy)+' verified · '+money(m.knownCost);
    const detail=m.assumedUnit!==null?num(remaining)+' estimated at '+money(m.assumedUnit)+' each':escapeText(m.reason);
    return amount+'<small class="pl-price-detail">'+progress+'</small><small class="pl-price-detail">'+detail+'</small>';
  }
  function assignmentField(line) {
    const owner=state.assignments[line.id], people=getCharacters();
    const eligible=line.recipe?people.filter(c=>characterMatchesMarket(c,market) && evaluateEligibility(c,line.recipe).eligible===true):[];
    const options=eligible.map(c=>'<option value="'+escapeText(c.id)+'" '+(owner===c.id?'selected':'')+'>'+escapeText(characterLabel(c))+'</option>');
    let message='';
    if(owner && !eligible.some(c=>c.id===owner)){
      const c=people.find(c=>c.id===owner);
      const reason=!c?'Profile unavailable':c.archived?'Character archived':!characterMatchesMarket(c,market)?'Outside this auction house':evaluateEligibility(c,line.recipe,{recipeId:line.id}).blockers.join(' ');
      options.push('<option selected disabled value="'+escapeText(owner)+'">'+escapeText(c?characterLabel(c):'Unknown character')+'</option>');
      message='<small class="pl-price-detail">'+escapeText(reason)+'</small>';
    }
    return '<label class="pl-assignment">Assigned to <select data-assignee="'+escapeText(line.id)+'"><option value="">Unassigned</option>'+options.join('')+'</select></label>'+message;
  }
  function render(){
    deferred=false;
    const expanded=host.querySelector('.pl-components')?.open===true;
    const active=host.ownerDocument.activeElement;
    const focusKey=host.contains(active) && ['data-owned','data-quantity','data-source','data-assignee'].find(attr=>active.hasAttribute(attr));
    const focusValue=focusKey && active.getAttribute(focusKey);
    const n=size();
    const header='<div class="pl-heading"><div><h2>Production plan</h2><p>Combine crafts, choose components and price one shopping list.</p></div><span class="counter">'+n+'</span></div>';
    if(!n||!catalog||!market){
      value=null;
      const text=!n?'Add a recipe from its detail panel to start a plan.':!catalog?'Loading the recipe catalog…':'Loading the selected auction house…';
      host.innerHTML=header+'<p class="pl-empty">'+escapeText(context||text)+'</p>'+(context?'<p>'+text+'</p>':'');return;
    }
    let overheads={};
    try{overheads=JSON.parse(localStorage.getItem('goblinworks:craft-overheads'))||{};}catch{}
    const book=depth.book(market);
    value=calculatePlan({...state,overheads},catalog,book,basis,lookup);
    const {lines,components,shopping,cash,cashEstimate,cashKnown,fullCost,fullCostEstimate,fullCostKnown,overhead,proceeds,proceedsKnown,profit,profitEstimate}=value;
    const label=basis==='recent'?'Inferred sales (24h)':'Current ask';
    const name=id=>escapeText(catalog.items[id]?.name||'Item '+id);
    const metrics=[
      metric('Cash required',cash,cashEstimate,coverage(cash,cashEstimate,cashKnown,'Verified listing costs + overhead')),
      metric('Materials at market value',fullCost,fullCostEstimate,coverage(fullCost,fullCostEstimate,fullCostKnown,'Quoted purchase value, including owned materials')),
      metric('Estimated sale proceeds',proceeds,null,proceeds===null?money(proceedsKnown)+' priced · see planned crafts':'External sales only, after auction fees'),
      metric('Estimated profit',profit,profitEstimate,profit!==null?'After materials and overhead':Number.isFinite(profitEstimate)?'Uses projected material prices':[fullCost===null?'Material value incomplete':'',proceeds===null?'Sale proceeds incomplete':''].filter(Boolean).join(' · '),true)
    ].join('');
    const products=lines.map(l=>{
      const title=escapeText(l.recipe?.name||l.id);
      const note=l.proceeds===null?'<small class="pl-price-detail">'+escapeText(l.saleReason)+'</small>':'';
      const allocation=l.internalUsed?'<small>'+num(l.internalUsed)+' used in plan · '+num(l.externalUnits)+' to sell</small>':'';
      const yieldNote=l.recipe?.yield_variable?' · minimum yield':'';
      const recipeNote=!l.recipe?.materials?.length?' · Ingredient list unavailable':'';
      return '<tr><td><strong>'+title+'</strong><small>'+escapeText(l.recipe?.profession||'Unavailable recipe')+recipeNote+'</small>'+assignmentField(l)+'</td><td><input aria-label="Crafts of '+title+'" data-quantity="'+escapeText(l.id)+'" type="number" min="1" max="'+maxCrafts+'" value="'+l.crafts+'"></td><td>'+(Number.isFinite(l.row?.units_made)?num(l.row.units_made)+yieldNote:'—')+allocation+'</td><td>'+money(l.proceeds)+note+'</td><td><button class="pl-remove" data-remove="'+escapeText(l.id)+'" aria-label="Remove '+title+'">Remove</button></td></tr>';
    }).join('');
    const mats=shopping.map(m=>{
      const item=book.items[m.id];
      const valuation=m.owned>0 && m.replacement===null?'<small class="pl-price-detail">Market valuation · '+num(m.replacementCovered)+' of '+num(m.needed)+' verified. '+escapeText(m.replacementReason)+'</small>':'';
      return '<tr><td><strong>'+name(m.id)+'</strong>'+valuation+'</td><td>'+money(item?.lowest)+'</td><td>'+num(m.needed)+'</td><td><input type="number" min="0" max="1000000000" data-owned="'+m.id+'" aria-label="Owned '+name(m.id)+'" value="'+m.owned+'"></td><td>'+num(m.buy)+'</td><td>'+materialCost(m)+'</td></tr>';
    }).join('');
    const comps=components.map(c=>'<div class="pl-component"><div><strong>'+name(c.id)+'</strong><small>'+num(c.needed)+' required'+(c.choice?' · '+num(c.runs)+' subcrafts'+(c.surplusUsed?' · '+num(c.surplusUsed)+' excess used in plan':'')+(c.surplus?' · '+c.surplus+' surplus':''):'')+'</small></div><select aria-label="Source for '+name(c.id)+'" data-source="'+c.id+'"><option value="">Buy at auction</option>'+c.choices.map(r=>'<option value="'+escapeText(r.id)+'" '+(c.choice===r?'selected':'')+'>Make · '+escapeText(r.name)+' ('+escapeText(r.profession)+')</option>').join('')+'</select></div>').join('');
    host.innerHTML=header+'<p class="pl-scope">'+escapeText([market.region,market.ruleset,market.house,label].join(' · '))+'</p>'+
      (context?'<p class="pl-market-status">'+escapeText(context)+'</p>':'')+
      value.planningIssues.map(issue=>'<p class="pl-warning">'+escapeText(issue)+'</p>').join('')+
      '<div class="pl-metrics">'+metrics+'</div><p class="pl-footnote">Owned materials reduce cash required. Crafting overhead for this plan is '+money(overhead)+'.</p>'+
      '<h3>Planned crafts</h3><div class="pl-scroll"><table><thead><tr><th>Recipe</th><th>Crafts</th><th>Output</th><th>Est. after fees</th><th></th></tr></thead><tbody>'+products+'</tbody></table></div>'+
      (comps?'<details class="pl-components"'+(expanded?' open':'')+'><summary>Buy or make components <span>'+components.length+'</span></summary><p>Making a component replaces its purchase with the materials for whole subcrafts. Other inputs in this plan can use the surplus. Any remaining units stay in inventory.</p>'+comps+'</details>':'')+
      '<div class="pl-shop-head"><h3>Material shopping list</h3><button data-copy class="subtle-btn">Copy shopping list</button></div><div class="pl-scroll"><table><thead><tr><th>Material</th><th>Lowest ask / unit</th><th>Required</th><th>Owned</th><th>To buy</th><th>Buy cost</th></tr></thead><tbody>'+mats+'</tbody></table></div><p data-depth-status aria-live="polite" class="pl-depth-status"></p><p aria-live="polite" class="pl-notice">'+escapeText(notice)+'</p>';
    if(focusKey)[...host.querySelectorAll('['+focusKey+']')].find(el=>el.getAttribute(focusKey)===focusValue)?.focus({preventScroll:true});
    checkDepth();
  }
  host.addEventListener('change',e=>{
    const el=e.target;
    if(el.matches('[data-quantity]')||el.matches('[data-owned]')){
      if(!el.value||!el.checkValidity()||!Number.isSafeInteger(Number(el.value))){el.reportValidity();return;}
      if(el.hasAttribute('data-quantity'))state.lines[el.dataset.quantity]=Number(el.value);
      else if(market){const k=market.region+':'+market.house_id;state.stock[k]??={};state.stock[k][el.dataset.owned]=Number(el.value);}
    } else if(el.matches('[data-assignee]')) {
      const id=el.dataset.assignee;
      const c=getCharacters().find(c=>c.id===el.value);
      if(el.value && (!characterMatchesMarket(c,market)||evaluateEligibility(c,lookup?.byId.get(id)).eligible!==true)){
        notice='This assignment is unavailable. Check the character’s requirements.';render();return;
      }
      if(el.value)state.assignments[id]=el.value;else delete state.assignments[id];
    } else if(el.matches('[data-source]')) state.methods[el.dataset.source]=el.value;
    else return;
    const attr=el.hasAttribute('data-owned')?'data-owned':el.hasAttribute('data-quantity')?'data-quantity':el.hasAttribute('data-assignee')?'data-assignee':'data-source';
    const target=el.getAttribute(attr);change();
    const replacement=[...host.querySelectorAll('['+attr+']')].find(x=>x.getAttribute(attr)===target);
    replacement?.focus({preventScroll:true});
  });
  host.addEventListener('click',async e=>{
    const remove=e.target.closest('[data-remove]');
    if(remove){delete state.lines[remove.dataset.remove];delete state.assignments[remove.dataset.remove];change();return;}
    if(!e.target.closest('[data-copy]')||!value)return;
    if(value.planningIssues.length){notice=value.planningIssues[0];render();return;}
    const text=value.shopping.filter(m=>m.buy>0).map(m=>m.buy+' × '+m.name).join('\n');
    if(!text){notice='All required materials are owned.';render();return;}
    try {await navigator.clipboard.writeText(text);notice='Shopping list copied.';render();}
    catch {
      const area=document.createElement('textarea');area.value=text;area.setAttribute('aria-label','Shopping list to copy');host.append(area);area.select();
    }
  });
  return {
    add(id,qty=1,characterId=''){
      if(typeof id!=='string'||!count(qty,maxCrafts)||qty<1)return false;
      const previous=safeQty(state.lines[id],maxCrafts);
      if(previous+qty>maxCrafts || (previous>0 && (state.assignments[id]||'')!==(characterId||'')))return false;
      state.lines[id]=previous+qty;
      if(characterId)state.assignments[id]=characterId;
      notice='';change();return true;
    },
    setMarket(next,nextMarket,nextBasis='recent',nextContext=''){
      if(next===catalog && nextMarket===market && nextBasis===basis && nextContext===context){if(deferred)refresh();else checkDepth();return;}
      if(next!==catalog){catalog=next;lookup=catalog?optionsFor(catalog):null;}
      const switched=market?.region!==nextMarket?.region || market?.house_id!==nextMarket?.house_id;
      market=nextMarket;basis=nextBasis;context=nextContext;
      if(switched)render();else refresh();
    },
    count:size,render,priceBook:depth.book
  };
}
