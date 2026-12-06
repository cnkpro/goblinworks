import {profileStorage} from '../platform.js';
import {valueInventoryGroup} from './warehouse.js';
import {coins} from '../detail.js';
import {utc} from '../provenance.js';
import {calculateWarehousePlan,readPlan} from '../plan.js';
import {characterOpportunities} from './opportunities.js';
import {bookFor,provenance} from './warehouse-ui.js';
import {escape} from './view.js';

const safeSum = values => {
  const total=values.reduce((sum,n)=>sum+n,0);
  return values.every(Number.isSafeInteger)&&Number.isSafeInteger(total)?total:null;
};
const money = copper=>copper===null?'Unknown':coins(copper);
function loadLocal(key,fallback){try{return JSON.parse(profileStorage.getItem('goblinworks:'+key))??fallback;}catch{return fallback;}}
export function dashboardNumbers(doc,catalog,feed,{basis='recent',overheads={},plan,scope,now=Date.now()}={}) {
  const characters=doc.characters.filter(c=>!c.archived), budget=characters.filter(c=>Number.isSafeInteger(c.goldCopper));
  const eligible=new Set(),known=new Set(), cooldowns=[],missingBooks=new Set(),groups=new Map();
  const addGroup=(scope,entry)=>{
    const key=[scope.region,scope.ruleset,scope.faction].join('|');
    if(!groups.has(key))groups.set(key,{scope,stock:[]});
    if(entry)groups.get(key).stock.push(entry);
  };
  for(const c of characters) {
    addGroup(c);
    Object.entries(c.recipes).forEach(([id,state])=>{if(state==='learned')known.add(id);});
    if(!catalog)continue;
    const market=bookFor(c,feed.markets);
    if(!market?.snapshot_utc)missingBooks.add(c.id);
    const result=characterOpportunities(c,catalog,market,{overheads,basis,now});
    result.eligible.forEach(r=>eligible.add(r.recipe.id));
    for(const {recipe} of result.cooldowns){
      const expires=[c.cooldowns?.[recipe.id],c.cooldowns?.['group:'+recipe.requirements?.cooldown_group]].map(Date.parse).filter(Number.isFinite);
      const end=expires.length?Math.max(...expires):null;
      cooldowns.push({character:c.name, recipe:recipe.name, state:end===null?'Readiness unknown':end>now?'Cooling down until '+utc(end):'Cooldown ended'});
    }
  }
  for(const entry of doc.inventory||[])addGroup(entry.market,entry);
  const liquidation=[],sources=[],marketTimes=[];
  let incomplete=0;
  for(const {scope,stock} of groups.values()){
    const market=bookFor(scope,feed.markets);
    sources.push(provenance(market,scope,feed,basis));
    if(market?.snapshot_utc)marketTimes.push(Date.parse(market.snapshot_utc));
    if(stock.length){
      if(!catalog){incomplete+=stock.length;continue;}
      const quote=valueInventoryGroup(stock,catalog,market,basis,doc);
      incomplete+=quote.incomplete;
      if(!quote.incomplete||quote.liquidationKnown>0)liquidation.push(quote.liquidationKnown);
    }
  }
  function shopping(draft,market) {
    if(!market||!catalog)return {planMessage:'Waiting for the draft’s auction house.',missing:null};
    const result=calculateWarehousePlan({...draft,overheads},catalog,market,basis,doc);
    const missing=result.shopping.filter(item=>item.buy>0);
    let planMessage=missing.length+' material types to buy';
    if(result.planningIssues?.length||result.allocationIssues?.length)planMessage+=' · Check unresolved plan requirements';
    sources.push(provenance(market,{...market,faction:market.house},feed,basis));
    return {planMessage,missing};
  }
  const planMarket=scope&&feed.markets.find(m=>m.region===scope.region&&m.ruleset===scope.ruleset&&m.house===scope.house);
  const draft=plan&&Object.keys(plan.lines||{}).length?shopping(plan,planMarket):{planMessage:'No recipes in the active draft.',missing:null};
  const savedShopping=(doc.reservations||[]).filter(r=>r.planId!==plan?.approval).map(hold=>{
    const saved=plan?.saved?.[hold.planId],market=saved&&feed.markets.find(m=>m.region===saved.market?.region&&m.house_id===saved.market?.house_id);
    return {label:hold.label,...(saved?shopping(saved,market):{planMessage:'Recipe lines are unavailable on this device.',missing:null})};
  });
  return {characters:characters.length,gold:budget.length?safeSum(budget.map(c=>c.goldCopper)):null,balances:budget.length,
    lastMarket:marketTimes.length?Math.max(...marketTimes):null,known:known.size,eligible:eligible.size,missingBooks:missingBooks.size,liquidation:liquidation.length?safeSum(liquidation):null,incomplete,
    stock:(doc.inventory||[]).length,...draft,savedShopping,cooldowns,sources:[...new Set(sources)]};
}
export function dashboard(doc,catalog,feed,basis) {
  const values=dashboardNumbers(doc,catalog,feed,{basis,overheads:loadLocal('craft-overheads',{}),plan:readPlan(),scope:loadLocal('plan-market',null)});
  const shoppingText=missing=>missing?.length?'<p class="fx-meta">'+missing.map(m=>escape(m.name||catalog?.items?.[m.id]?.name||m.id)+' × '+m.buy).join(', ')+'</p>':'';
  const stat=(label,value,note)=>'<div class="stat"><div><div class="stat-label">'+label+'</div><strong>'+value+'</strong><small>'+escape(note)+'</small></div></div>';
  return '<div class="stats fx-stats">'+
    stat('Known liquid gold',money(values.gold),values.balances+' of '+values.characters+' active balances recorded')+
    stat('Est. inventory liquidation',money(values.liquidation),!values.stock?'No recorded stock':values.incomplete?'Partial · some holdings could not be valued':'Recorded saleable stock, after auction fees')+
    stat('Eligible profitable recipes',catalog&&values.missingBooks<values.characters?values.eligible:'—',values.missingBooks?'Partial market coverage':'One craft in each character’s faction house')+
    stat('Active characters',values.characters,'Across local accounts')+
    stat('Known recipes',values.known,'Distinct catalog IDs across active characters')+
    stat('Last character import',escape(utc(doc.lastSuccessfulImport)||'Unknown'),'Saved game observations')+
    stat('Last market snapshot',escape(utc(values.lastMarket)||'Unknown'),'Newest snapshot across factory markets')+'</div>'+
    '<section class="fx-box"><div class="fx-head"><h2>Production status</h2><a class="fx-link" href="index.html">Market explorer</a></div>'+
    '<p><strong>Active draft</strong> · '+escape(values.planMessage)+'</p>'+
    shoppingText(values.missing)+values.savedShopping.map(p=>'<p><strong>'+escape(p.label)+'</strong> · '+escape(p.planMessage)+'</p>'+shoppingText(p.missing)).join('')+
    '<details><summary>Cooldowns ('+values.cooldowns.length+')</summary>'+(values.cooldowns.length?'<ul class="fx-rows">'+values.cooldowns.map(c=>'<li>'+escape(c.character)+' · '+escape(c.recipe)+' · '+escape(c.state)+'</li>').join('')+'</ul>':'<p class="fx-meta">No learned cooldown recipes recorded.</p>')+'</details>'+
    '<details><summary>Market snapshots and sale assumptions</summary><p class="fx-meta">One craft at verified ingredient listing prices. Prices use each market’s snapshot and estimated demand. Unknown inventory and unquoted goods have no confirmed liquidation value.</p>'+
    (values.sources.length?'<ul class="fx-rows">'+values.sources.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ul>':'<p class="fx-empty">No factory markets recorded.</p>')+'</details></section>';
}
