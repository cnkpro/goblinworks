import {priceRecipe,ingredientQuote} from './production.js';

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
function safeTotal(values){return values.every(Number.isFinite)?values.reduce((a,b)=>a+b,0):null;}
function optionsFor(catalog){
  const byId=new Map(), byItem=new Map();
  for(const r of catalog.recipes) {
    byId.set(r.id,r);
    if(!r.output_id||!r.quantity||!r.materials.length||r.materials.some(m=>m.item===r.output_id)) continue;
    if(!byItem.has(r.output_id))byItem.set(r.output_id,[]);
    byItem.get(r.output_id).push(r);
  }
  return {byId,byItem};
}
function readPlan() {
  try {
    const raw=JSON.parse(localStorage.getItem(storageKey))||{};
    const dict=value=>value && typeof value==='object'&&!Array.isArray(value)?value:{};
    return {lines:dict(raw.lines), stock:dict(raw.stock), methods:dict(raw.methods)};
  } catch {return {lines:{},stock:{},methods:{}};}
}

/** Price shared buy lots once for the whole plan, including one optional tier of subcrafts. */
export function calculatePlan(state,catalog,market,basis,lookup=optionsFor(catalog)) {
  const marketKey=market.region+':'+market.house_id;
  const stock=state.stock[marketKey]||{};
  const direct=new Map(), leaves=new Map(), crafted=new Map(), outputTotals=new Map();
  const overheadFor=id=>safeQty(state.overheads?.[id],Number.MAX_SAFE_INTEGER);
  let overhead=0;
  const lines=Object.entries(state.lines).filter(([,n])=>count(n,maxCrafts)&&n>0).map(([id,crafts])=>{
    const recipe=lookup.byId.get(id);
    if(!recipe)return {id,crafts,recipe:null,row:null};
    const extraCostPerCraft=overheadFor(id);
    overhead+=extraCostPerCraft*crafts;
    const row=priceRecipe(recipe,catalog,market,{crafts,basis,extraCostPerCraft});
    for(const m of recipe.materials)addQty(direct,m.item,m.count*crafts);
    if(recipe.output_id&&recipe.quantity)addQty(outputTotals,recipe.output_id,crafts*recipe.quantity);
    return {id,crafts,recipe,row};
  });
  const components=[];
  for(const [id,needed] of direct){
    const choices=lookup.byItem.get(id)||[], choice=choices.find(r=>r.id===state.methods[id]);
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
  // Existing components used before subcrafting are allocated once, even when
  // another recipe also requires that item as a raw material.
  for(const [id,owned] of crafted) if(owned)addQty(leaves,id,owned);
  const shopping=[...leaves].map(([id,needed])=>{
    const owned=safeQty(stock[id],1_000_000_000);
    const buy=Math.max(0,needed-owned);
    const quote=buy?ingredientQuote(id,buy,market):{cost:0,reason:''};
    const replacement=ingredientQuote(id,needed,market);
    return {id,name:catalog.items[String(id)]?.name||'Item '+id,needed,owned,buy,cost:quote.cost,reason:quote.reason,replacement:replacement.cost};
  }).sort((a,b)=>a.name.localeCompare(b.name));
  const unknown=lines.some(l=>!l.recipe||!l.recipe.materials.length);
  const cash=unknown?null:safeTotal([overhead,...shopping.map(m=>m.cost)]);
  const fullCost=unknown?null:safeTotal(shopping.map(m=>m.replacement));
  const demandOK=basis!=='recent'||[...outputTotals].every(([id,n])=>(market.items[id]?.sold??0)>=n);
  const proceeds=demandOK?safeTotal(lines.map(l=>l.row?.net_proceeds_copper??null)):null;
  return {lines,components,shopping,cash,fullCost,overhead,proceeds,profit:proceeds!==null&&fullCost!==null?proceeds-fullCost-overhead:null,demandOK};
}

export function createProductionPlan(host,{onChange=()=>{}}={}) {
  const state=readPlan();
  let catalog=null,lookup=null,market=null,basis='recent',value=null,notice='';
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(state));}
    catch {notice='Local storage is unavailable. This plan is available until you quit.';}
  }
  function size(){return Object.values(state.lines).filter(n=>count(n,maxCrafts)&&n>0).length;}
  function change(){persist();render();onChange(size());}
  function render(){
    const n=size();
    const header='<div class="pl-heading"><div><h2>Production plan</h2><p>Combine crafts, choose components and price one shopping list.</p></div><span class="counter">'+n+'</span></div>';
    if(!n||!catalog||!market){
      const text=!n?'Add a recipe from its detail panel to start a plan.':!catalog?'Loading the recipe catalog…':'Choose one region, ruleset and auction house with an available snapshot to price this plan.';
      host.innerHTML=header+'<p class="pl-empty">'+text+'</p>';return;
    }
    let overheads={};
    try{overheads=JSON.parse(localStorage.getItem('goblinworks:craft-overheads'))||{};}catch{}
    value=calculatePlan({...state,overheads},catalog,market,basis,lookup);
    const {lines,components,shopping,cash,fullCost,overhead,proceeds,profit,demandOK}=value;
    const label=basis==='recent'?'Recent sales':'Current ask';
    const name=id=>escapeText(catalog.items[id]?.name||'Item '+id);
    const metrics=[['Cash required',cash],['Materials at market value',fullCost],['After-fee sales',proceeds],['Estimated profit',profit]].map(([title,amount])=>
      '<div><span>'+title+'</span><strong class="'+(title==='Estimated profit'?(amount>0?'gain':amount<0?'loss':''):'')+'">'+money(amount)+'</strong></div>').join('');
    const products=lines.map(l=>{
      const title=escapeText(l.recipe?.name||l.id);
      return '<tr><td><strong>'+title+'</strong><small>'+escapeText(l.recipe?.profession||'Unavailable recipe')+'</small></td><td><input aria-label="Crafts of '+title+'" data-quantity="'+escapeText(l.id)+'" type="number" min="1" max="'+maxCrafts+'" value="'+l.crafts+'"></td><td>'+(Number.isFinite(l.row?.units_made)?num(l.row.units_made):'—')+'</td><td>'+money(l.row?.net_proceeds_copper)+'</td><td><button class="pl-remove" data-remove="'+escapeText(l.id)+'" aria-label="Remove '+title+'">Remove</button></td></tr>';
    }).join('');
    const mats=shopping.map(m=>'<tr><td><strong>'+name(m.id)+'</strong>'+((m.cost===null&&m.reason)?'<small>'+escapeText(m.reason)+'</small>':'')+'</td><td>'+num(m.needed)+'</td><td><input type="number" min="0" max="1000000000" data-owned="'+m.id+'" aria-label="Owned '+name(m.id)+'" value="'+m.owned+'"></td><td>'+num(m.buy)+'</td><td>'+money(m.cost)+'</td></tr>').join('');
    const comps=components.map(c=>'<div class="pl-component"><div><strong>'+name(c.id)+'</strong><small>'+num(c.needed)+' required'+(c.choice?' · '+num(c.runs)+' subcrafts'+(c.surplus?' · '+c.surplus+' surplus':''):'')+'</small></div><select aria-label="Source for '+name(c.id)+'" data-source="'+c.id+'"><option value="">Buy at auction</option>'+c.choices.map(r=>'<option value="'+escapeText(r.id)+'" '+(c.choice===r?'selected':'')+'>Make · '+escapeText(r.name)+' ('+escapeText(r.profession)+')</option>').join('')+'</select></div>').join('');
    host.innerHTML=header+'<p class="pl-scope">'+escapeText([market.region,market.ruleset,market.house,label].join(' · '))+'</p>'+
      '<div class="pl-metrics">'+metrics+'</div><p class="pl-footnote">Owned materials reduce cash needed. Estimated profit values all consumed materials at current auction prices. Crafting overhead for this plan is '+money(overhead)+'.</p>'+
      (!demandOK?'<p class="pl-warning">The planned output exceeds observed sales for at least one product. Recent-sales proceeds are unpriced.</p>':'')+
      '<h3>Planned crafts</h3><div class="pl-scroll"><table><thead><tr><th>Recipe</th><th>Crafts</th><th>Output</th><th>After fees</th><th></th></tr></thead><tbody>'+products+'</tbody></table></div>'+
      (comps?'<details class="pl-components"><summary>Buy or make components <span>'+components.length+'</span></summary><p>Making a component replaces its purchase with the materials for whole subcrafts. Surplus stays in inventory.</p>'+comps+'</details>':'')+
      '<div class="pl-shop-head"><h3>Material shopping list</h3><button data-copy class="subtle-btn">Copy shopping list</button></div><div class="pl-scroll"><table><thead><tr><th>Material</th><th>Required</th><th>Owned</th><th>To buy</th><th>Buy cost</th></tr></thead><tbody>'+mats+'</tbody></table></div><p aria-live="polite" class="pl-notice">'+escapeText(notice)+'</p>';
  }
  host.addEventListener('change',e=>{
    const el=e.target;
    if(el.matches('[data-quantity]')||el.matches('[data-owned]')){
      if(!el.value||!el.checkValidity()||!Number.isSafeInteger(Number(el.value))){el.reportValidity();return;}
      if(el.hasAttribute('data-quantity'))state.lines[el.dataset.quantity]=Number(el.value);
      else if(market){const k=market.region+':'+market.house_id;state.stock[k]??={};state.stock[k][el.dataset.owned]=Number(el.value);}
    } else if(el.matches('[data-source]')) state.methods[el.dataset.source]=el.value;
    else return;
    const attr=el.hasAttribute('data-owned')?'data-owned':el.hasAttribute('data-quantity')?'data-quantity':'data-source';
    const target=el.getAttribute(attr);change();
    const replacement=[...host.querySelectorAll('['+attr+']')].find(x=>x.getAttribute(attr)===target);
    replacement?.focus({preventScroll:true});
  });
  host.addEventListener('click',async e=>{
    const remove=e.target.closest('[data-remove]');
    if(remove){delete state.lines[remove.dataset.remove];change();return;}
    if(!e.target.closest('[data-copy]')||!value)return;
    const text=value.shopping.filter(m=>m.buy>0).map(m=>m.buy+' × '+m.name).join('\n');
    if(!text){notice='All required materials are owned.';render();return;}
    try {await navigator.clipboard.writeText(text);notice='Shopping list copied.';render();}
    catch {
      const area=document.createElement('textarea');area.value=text;area.setAttribute('aria-label','Shopping list to copy');host.append(area);area.select();
    }
  });
  return {
    add(id,qty=1){if(typeof id!=='string'||!count(qty,maxCrafts)||qty<1)return;state.lines[id]=Math.min(maxCrafts,(safeQty(state.lines[id],maxCrafts))+qty);notice='';change();},
    setMarket(next,nextMarket,nextBasis='recent'){if(next!==catalog){catalog=next;lookup=catalog?optionsFor(catalog):null;}market=nextMarket;basis=nextBasis;render();},
    count:size,render
  };
}
