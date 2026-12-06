import {profileStorage} from '../platform.js';
import {sameStockMarket} from './stock.js';
import {auctionHouses} from './eligibility.js';
import {availableStock, classifyItem, createWarehouseIndex, reverseOpportunities, valueInventory} from './warehouse.js';
import {snapshotLabel,basisLabel,utc} from '../provenance.js';
import {coins} from '../detail.js';
import {escape,options,characterText,marketText,sorted} from './view.js';
import {stockEditor,whereText,bindingText,locations} from './stock-editor.js';

const pageSize=20;
const catalogIndexes=new WeakMap();
const categoryChoices=['Raw materials','Intermediate components','Finished products','Consumables','Recipes and patterns','Equipment','Reserved stock','Strategic reserves'];
const amount=value=>Number.isSafeInteger(value)?coins(value):'<span class="fx-secondary">Unknown</span>';
export const bookFor=(scope,markets)=>scope&&markets.find(m=>m.region===scope.region&&m.ruleset===scope.ruleset&&m.house===scope.faction);
export function provenance(market,scope,feed,basis) {
  const meta=market && feed.status?.markets?.find(m=>m.region===market.region&&m.house_id===market.house_id);
  return [scope?.region,scope?.ruleset,scope?.faction,basisLabel(basis),snapshotLabel(market?.snapshot_utc,{pending:meta?.pending,limited:market?.limited_depth})].filter(Boolean).join(' · ');
}
export function warehouseWorkspace(host,{doc,catalog,feed,state,selectedId,change,confirm,notify}){
  const charById=new Map(doc.characters.map(c=>[c.id,c]));
  const stock=doc.inventory||[], byId=new Map(stock.map(e=>[e.id,e]));
  const people=doc.characters.filter(c=>!c.archived);
  if(catalog&&!catalogIndexes.has(catalog))catalogIndexes.set(catalog,createWarehouseIndex(catalog));
  const index=catalog?catalogIndexes.get(catalog):null;
  const itemName=id=>catalog?.items?.[id]?.name||'Item '+id;
  const saved=doc.reservations||[];
  const reserved=new Map();
  for(const plan of saved)for(const a of plan.allocations)reserved.set(a.inventoryId,(reserved.get(a.inventoryId)||0)+a.quantity);
  const filter=(id,label,choices)=>'<label>'+label+'<select id="'+id+'">'+options(choices,state[id]||'')+'</select></label>';
  const all=(label,list)=>[['',label],...list];
  state.basis=state.basis||'recent';
  host.innerHTML='<section class="fx-box"><div class="fx-head"><div><h2>Warehouse</h2><p>Stock across your characters and storage locations.</p></div>'+
    (people.length?'<button class="fx-primary" id="new-stock">Add stock</button>':'<a class="fx-link" href="#characters">Add a character</a>')+
    '</div><div class="fx-filters"><label>Search inventory<input id="stock-query" type="search" value="'+escape(state.query)+'" placeholder="Item name or ID"></label>'+
    filter('owner','Character',all('All characters',doc.characters.map(c=>[c.id,characterText(c)])))+
    filter('location','Storage location',all('All locations',locations))+
    filter('category','Classification',all('All classifications',categoryChoices))+
    filter('profession','Profession relevance',all('All professions',sorted((catalog?.recipes||[]).map(r=>r.profession))))+
    filter('basis','Sale estimate',['recent','ask'].map(k=>[k,basisLabel(k)]))+
    '</div><p class="fx-hint">Blank locations have no recorded stock. An observation can be partial. Select an item to compare selling it with crafting a product.</p>'+
    '<div id="warehouse-rows"></div><div id="reverse-view"></div></section><section class="fx-box"><h3>Inventory observations</h3><div id="stock-observations"></div></section>'+
    '<section class="fx-box"><h3>Approved plan reservations</h3><div id="stock-reservations"></div></section>';
  const el=id=>host.querySelector('#'+id);
  function openEditor(entry) {
    stockEditor(document.getElementById('stock-dialog'),doc,catalog,{entry,selectedId,confirm,
      save:async item=>{await change('saveInventory',{entry:item},doc.revision);notify('Warehouse stock saved.');}});
  }
  if(el('new-stock'))el('new-stock').onclick=()=>openEditor(null);
  function renderRows() {
    const query=(state.query||'').trim().toLowerCase();
    const filtered=stock.filter(e=>{
      if(state.owner&&e.characterId!==state.owner || state.location&&e.location!==state.location)return false;
      if(query&&!String(e.itemId).includes(query)&&!itemName(e.itemId).toLowerCase().includes(query))return false;
      if(state.profession&&!(index?.byIngredient.get(e.itemId)||[]).concat(index?.byOutput.get(e.itemId)||[]).some(r=>r.profession===state.profession))return false;
      if(state.category==='Reserved stock')return (reserved.get(e.id)||0)>0;
      if(state.category==='Strategic reserves')return e.strategicReserve>0;
      return !state.category || (index&&classifyItem(e.itemId,catalog,index).includes(state.category));
    }).sort((a,b)=>itemName(a.itemId).localeCompare(itemName(b.itemId)) || (charById.get(a.characterId)?.name||'').localeCompare(charById.get(b.characterId)?.name||''));
    const pages=Math.max(1,Math.ceil(filtered.length/pageSize));state.page=Math.max(1,Math.min(state.page||1,pages));
    el('warehouse-rows').innerHTML='<p class="fx-filter-count">'+filtered.length.toLocaleString()+' stock entries</p><ul class="fx-rows">'+
      filtered.slice((state.page-1)*pageSize,state.page*pageSize).map(e=>{
        const character=charById.get(e.characterId),market=bookFor(e.market,feed.markets);
        const value=catalog?valueInventory(e,catalog,market,state.basis,doc):{};
        const free=availableStock(e,doc,null,reserved);
        const labels=index?classifyItem(e.itemId,catalog,index):[];
        const discrepancy=e.source!=='manual' && doc.observations?.find(o=>o.characterId===e.characterId&&o.location===e.location&&o.conflictAt);
        return '<li><div class="fx-row"><div><button class="fx-link" data-reverse="'+escape(e.id)+'">'+escape(itemName(e.itemId))+'</button>'+
          '<small>'+escape(character?.name)+' · '+escape(whereText(e.location))+' · '+escape(bindingText(e.binding))+' · '+escape(labels.join(', '))+'</small></div>'+
          '<div><strong>'+e.quantity.toLocaleString()+' units</strong><small>'+free.toLocaleString()+' unreserved · '+(reserved.get(e.id)||0)+' reserved · '+(e.strategicReserve||0)+' strategic</small></div></div>'+
          '<div class="fx-values"><span>Historical cost '+amount(value.historical)+'</span><span>Replacement '+amount(value.replacement)+'</span><span>Est. liquidation '+amount(value.liquidation)+'</span></div>'+
          '<small>'+escape(provenance(market,e.market,feed,state.basis))+(discrepancy?' · Stock discrepancy · Retained count, zero available. Release conflicting holds and import again.':'')+(value.reason?' · '+escape(value.reason):'')+'</small>'+
          '<small>'+escape([character?.account,e.market?.realm,e.source==='confirmed'?'Confirmed in an order':e.source==='addon'?'Addon observation':'Manual entry',utc(e.updatedAt)].filter(Boolean).join(' · '))+'</small>'+
          '<div class="fx-actions"><button class="subtle-btn" data-reverse="'+escape(e.id)+'">Find recipes</button><button class="text-btn" data-stock-edit="'+escape(e.id)+'">'+
          (e.source==='manual'?'Edit':'Use a manual count…')+'</button>'+
          (e.source==='manual'?'<button class="text-btn fx-danger" data-stock-delete="'+escape(e.id)+'">Delete…</button>':'')+'</div></li>';
      }).join('')+(filtered.length?'':'<li class="fx-empty">No inventory records match. Add stock or import a saved character observation.</li>')+'</ul>'+
      (pages>1?'<div class="fx-pages"><button class="subtle-btn" data-page="-1" '+(state.page===1?'disabled':'')+'>Previous</button><span>Page '+state.page+' of '+pages+'</span><button class="subtle-btn" data-page="1" '+(state.page===pages?'disabled':'')+'>Next</button></div>':'');
    const observations=(doc.observations||[]).filter(o=>(!state.owner||state.owner===o.characterId)&&(!state.location||state.location===o.location));
    el('stock-observations').innerHTML=observations.length?'<ul class="fx-rows">'+observations.map(o=>'<li>'+escape(charById.get(o.characterId)?.name)+' · '+escape(whereText(o.location))+' · '+
      (o.complete?'Complete observation':'Partial observation')+' · '+escape(utc(o.observedAt))+(o.conflictAt?' · Stock discrepancy observed '+escape(utc(o.conflictAt))+'. Release conflicting holds and import again.':'')+'</li>').join('')+'</ul>':'<p class="fx-empty">No saved game observations for these locations. Their contents are unknown.</p>';
    el('stock-reservations').innerHTML=saved.length?'<ul class="fx-rows">'+saved.map(r=>'<li class="fx-row"><div><strong>'+escape(r.label)+'</strong><small>'+
      escape(r.planId)+' · '+r.allocations.reduce((n,a)=>n+a.quantity,0)+' units reserved · '+escape(utc(r.createdAt))+'</small></div><button class="subtle-btn" data-release="'+escape(r.planId)+'">Release reservation…</button></li>').join('')+'</ul>':'<p class="fx-empty">No stock reserved for approved plans.</p>';
  }
  function reverse() {
    const entry=byId.get(state.selectedStock),panel=el('reverse-view');
    if(!entry){panel.innerHTML='';return;}
    const candidates=people.filter(c=>sameStockMarket(c,entry.market));
    const craft=candidates.find(c=>c.id===state.crafter)||candidates.find(c=>c.id===entry.characterId)||candidates[0];
    const market=bookFor(craft,feed.markets);
    let overheads={};try{overheads=JSON.parse(profileStorage.getItem('goblinworks:craft-overheads'))||{};}catch{}
    const matchingId=craft&&[...auctionHouses].find(([,v])=>v[0]===craft.ruleset&&v[1]===craft.faction)?.[0];
    const quoteBook=market||(craft&&{region:craft.region,house_id:matchingId,items:{},snapshot_utc:null});
    const results=index&&craft?reverseOpportunities({itemId:entry.itemId,character:craft,doc,catalog,market:quoteBook,index,basis:state.basis,overheads}):[];
    const view=state.reversePage||1, pages=Math.max(1,Math.ceil(results.length/12));state.reversePage=Math.min(view,pages);
    panel.innerHTML='<div class="fx-box fx-reverse"><div class="fx-head"><div><h3 tabindex="-1" id="reverse-title">'+escape(itemName(entry.itemId))+' → recipes</h3><p>Compare one craft with selling the raw units it consumes. Profit includes the replacement cost of owned ingredients. Missing quantities exceed recorded usable stock.</p></div><button class="text-btn" data-close-reverse>Close</button></div>'+
      (craft?'<label class="fx-label">Manufacturing character<select id="reverse-char">'+options(candidates.map(c=>[c.id,characterText(c)]),craft.id)+'</select></label><p class="fx-meta">'+escape(provenance(market,craft,feed,state.basis))+'</p>':'<p>No active manufacturing character in this stock’s realm, ruleset and faction.</p>')+
      '<p class="fx-filter-count">'+results.length+' direct recipes</p><ul class="fx-rows">'+results.slice((state.reversePage-1)*12,state.reversePage*12).map(info=>{
        const {recipe,eligibility}=info;
        const missing=(info.missing||[]).filter(i=>i.missing>0).map(i=>itemName(i.itemId)+' × '+i.missing);
        const reasons=[...eligibility.blockers,...eligibility.warnings];
        const params=new URLSearchParams({planRecipe:recipe.id,character:craft.id,region:craft.region,house:String(market?.house_id),basis:state.basis});
        return '<li><div class="fx-row"><strong>'+escape(recipe.name)+'</strong><span>'+escape(recipe.profession)+'</span></div><small>'+
          escape(craft.name)+' · '+escape(eligibility.ownership)+' · '+(eligibility.eligible===true?'Eligible on recorded requirements':eligibility.eligible===false?'Blocked':'Eligibility unknown')+'</small>'+
          '<small>'+info.required+' required · '+(info.available??'Unknown')+' recorded available · '+(info.demand??'Unknown')+' inferred sales (24h)</small>'+
          '<div class="fx-values"><span>Cash needed '+amount(info.cash)+'</span><span>Est. crafting profit '+amount(info.profit)+'</span><span>Est. raw sale after fees '+amount(info.rawNet)+'</span><span>Crafting advantage over raw sale '+amount(info.vsRaw)+'</span></div>'+
          '<small>'+(missing.length?'Missing · '+escape(missing.join(', ')):'Recorded ingredients cover this craft')+'</small>'+
          (reasons.length?'<small>'+reasons.map(escape).join(' · ')+'</small>':'')+
          (eligibility.eligible===true&&market?'<a class="fx-link" href="index.html?'+escape(params.toString())+'">Add to plan</a>':'')+'</li>';
      }).join('')+(!results.length?'<li class="fx-empty">No direct recipe is available for this selection.</li>':'')+'</ul>'+
      (pages>1?'<div class="fx-pages"><button class="subtle-btn" data-rpage="-1" '+(state.reversePage===1?'disabled':'')+'>Previous</button><span>Page '+state.reversePage+' of '+pages+'</span><button class="subtle-btn" data-rpage="1" '+(state.reversePage===pages?'disabled':'')+'>Next</button></div>':'')+'</div>';
    if(el('reverse-char'))el('reverse-char').onchange=e=>{state.crafter=e.target.value;state.reversePage=1;reverse();};
  }
  for(const id of ['owner','location','category','profession','basis'])el(id).onchange=e=>{state[id]=e.target.value;state.page=1;renderRows();reverse();};
  el('stock-query').oninput=e=>{state.query=e.target.value;state.page=1;renderRows();};
  host.onclick=async event=>{
    const b=event.target.closest('button');if(!b)return;
    const d=b.dataset;
    if(d.page){state.page+=Number(d.page);renderRows();}
    if(d.rpage){state.reversePage+=Number(d.rpage);reverse();}
    if(d.stockEdit)openEditor(byId.get(d.stockEdit));
    if(d.reverse){state.selectedStock=d.reverse;state.crafter=byId.get(d.reverse).characterId;state.reversePage=1;reverse();el('reverse-title')?.focus();}
    if(b.hasAttribute('data-close-reverse')){state.selectedStock=null;reverse();}
    try {
      if(d.stockDelete&&await confirm('Delete this stock entry?', 'This removes the manual quantity from the warehouse.','Delete entry'))await change('deleteInventory',{id:d.stockDelete});
      if(d.release&&await confirm('Release reserved stock?', 'These units will become available to other plans.','Release stock'))await change('releasePlan',{planId:d.release});
    }catch(error){notify(error.message);}
  };
  renderRows();reverse();
  return {update(next){feed=next;renderRows();reverse();}};
}
