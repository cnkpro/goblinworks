import {profileStorage} from '../platform.js';
import {priceRecipe} from '../production.js';
import {snapshotLabel,basisLabel} from '../provenance.js';
import {coins} from '../detail.js';
import {characterMatchesMarket, evaluateEligibility} from './eligibility.js';
import {escape, options, professionText} from './view.js';

export function characterOpportunities(character,catalog,market,{basis='recent',overheads={},now=Date.now()}={}) {
  if(market && !characterMatchesMarket(character,market))market=null;
  const relevant=new Set(character.professions.map(p=>p.name.toLowerCase()));
  const known=[],missing=[],cooldowns=[];
  for(const recipe of catalog.recipes) {
    const ownership=character.recipes[recipe.id] || 'unknown';
    if(ownership==='unknown' || (ownership!=='learned'&&!relevant.has(recipe.profession.toLowerCase())))continue;
    const row=market?priceRecipe(recipe,catalog,market,{basis,extraCostPerCraft:overheads[recipe.id]??0}):null;
    const eligibility=evaluateEligibility(character,recipe,{now});
    const result={recipe,row,eligibility};
    if(ownership==='learned')known.push(result);
    if(ownership==='not-learned'&&row?.profit_copper>0)missing.push(result);
    if(ownership==='learned'&&(recipe.cooldown_seconds>0||recipe.requirements?.cooldown_group!=null))cooldowns.push(result);
  }
  const byProfit=(a,b)=>(b.row?.profit_copper??-Infinity)-(a.row?.profit_copper??-Infinity)||a.recipe.name.localeCompare(b.recipe.name);
  const profitable=known.filter(x=>x.row?.profit_copper>0).sort(byProfit);
  return {known,profitable,eligible:profitable.filter(x=>x.eligibility.eligible===true),missing:missing.sort(byProfit),cooldowns};
}

function listing(title,rows,message,character,market,basis,canPlan=false) {
  function card({recipe,row,eligibility}) {
    const id=escape(recipe.id);
    const notes=[recipe.profession,...eligibility.blockers,...eligibility.warnings];
    const query=new URLSearchParams({planRecipe:recipe.id,character:character.id,region:character.region,
      house:String(market?.house_id),basis});
    return '<li class="fx-row"><div><strong>'+escape(recipe.name)+'</strong><small>'+notes.map(escape).join(' · ')+'</small></div>'+
      '<div class="fx-right">'+(Number.isSafeInteger(row?.profit_copper)?'<span class="fx-money'+(row.profit_copper>0?' fx-gain':'')+'">'+coins(row.profit_copper,true)+'</span>':'<small>Unpriced</small>')+
      (canPlan&&eligibility.eligible===true&&market?' <a class="fx-link" href="index.html?'+escape(query.toString())+'" aria-label="Plan '+escape(recipe.name)+'" data-recipe="'+id+'">Add to plan</a>':'')+'</div></li>';
  }
  const additional=rows.slice(12);
  return '<section class="fx-box"><div class="fx-head"><h3>'+title+'</h3><span class="counter">'+rows.length+'</span></div>'+
    (rows.length?'<ul class="fx-rows">'+rows.slice(0,12).map(card).join('')+'</ul>'+(additional.length?'<details><summary>Show '+additional.length+' more</summary><ul class="fx-rows">'+additional.map(card).join('')+'</ul></details>':''):'<p class="fx-empty">'+message+'</p>')+'</section>';
}

export function paintOpportunities(host,{character,catalog,market,pending,feedError,house,basis,updateMarket}) {
  const where=[character.region,character.ruleset,house].join(' · ');
  host.innerHTML='<div class="fx-box"><div class="fx-head"><div><h3>'+escape(character.name)+'</h3><p>'+
    escape(character.professions.map(professionText).join(' · ')||'No professions recorded')+'</p></div><div class="fx-controls"><label class="fx-label">Auction house<select id="op-house">'+
    options([character.faction,'Blackwater'],house)+'</select></label><label class="fx-label">Sale estimate<select id="op-basis">'+options(['recent','ask'].map(k=>[k,basisLabel(k)]),basis)+'</select></label></div></div>'+
    '<p class="fx-meta">'+escape(where)+' · '+escape(snapshotLabel(market?.snapshot_utc,{pending,limited:market?.limited_depth}))+' · '+basisLabel(basis)+'</p>'+
    (feedError?'<p class="fx-error">'+escape(feedError)+'</p>':'')+'<p class="fx-hint">One craft at verified ingredient listing prices. Sale proceeds and profit are estimates after auction fees and your crafting overhead.</p></div>';
  for(const id of ['op-house','op-basis'])host.querySelector('#'+id).onchange=()=>updateMarket(host.querySelector('#op-house').value,host.querySelector('#op-basis').value);
  if(!catalog){host.insertAdjacentHTML('beforeend','<p class="fx-empty">Loading manufacturing catalog…</p>');return;}
  let overheads={};
  try {overheads=JSON.parse(profileStorage.getItem('goblinworks:craft-overheads'))||{};} catch {}
  const result=characterOpportunities(character,catalog,market,{basis,overheads});
  const blocked=result.profitable.filter(x=>x.eligibility.eligible!==true);
  const counts=[['Learned in catalog',result.known.length],['Profitable learned recipes',market?result.profitable.length:'—'],['Eligible profitable recipes',market?result.eligible.length:'—']];
  host.insertAdjacentHTML('beforeend','<div class="stats fx-stats">'+counts.map(([name,value])=>'<div class="stat"><div><div class="stat-label">'+name+'</div><strong>'+value+'</strong></div></div>').join('')+'</div>'+
    listing('Best eligible opportunities',result.eligible,market?'No profitable learned recipes meet the recorded requirements.':'Waiting for this auction house’s prices.',character,market,basis,true)+
    listing('Profitable recipes with missing requirements',blocked,'No priced learned recipes with unmet requirements.',character,market,basis)+
    listing('Cooldown recipes',result.cooldowns,'No learned cooldown recipes in the current catalog.',character,market,basis)+
    listing('Opportunities to learn',result.missing,'No profitable recipes explicitly marked not learned for these professions.',character,market,basis));
}
