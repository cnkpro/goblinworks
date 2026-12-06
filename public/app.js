import {isWeb,profileStorage} from './platform.js';
import {setupAddon} from './addon.js';
import {parseReport} from './data.js';
import {renderDetail, picture, coins, figures} from './detail.js';
import {priceRecipe} from './production.js';
import {createMarketFeed} from './live.js';
import {createProductionPlan} from './plan.js';
import {icon} from './icons.js';
import {factoryClient} from './factory/client.js';
import {auctionHouses as houses, characterMatchesMarket, characterLabel, evaluateEligibility, matchesFactoryFilter} from './factory/eligibility.js';
import {basisLabel, freshness, snapshotLabel, utc} from './provenance.js';

const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('en');
const ratioFormat = new Intl.NumberFormat('en', {maximumFractionDigits:1});
const esc = value => String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const smallerScreen = matchMedia('(max-width:900px)');
const scopeIds = ['region','ruleset','house'];
const scopeLabels = {
  region:{'*':'All regions',EU:'Europe (EU)',NA:'North America (NA)'},
  ruleset:{'*':'All rulesets',PvP:'PvP',PvE:'PvE',RP:'RP','RP-PvP':'RP-PvP'},
  house:{'*':'All houses',Alliance:'Alliance',Horde:'Horde',Blackwater:'Blackwater (neutral)'}
};
const defaults = {region:'EU',ruleset:'PvP',house:'Alliance',profession:'*',basis:'recent',status:'profitable',sort:'profit',crafts:1};
const pageSize = 12;
const read = (key, fallback, prefix='goblinworks:') => {
  try { return JSON.parse(profileStorage.getItem(prefix+key)) ?? fallback; } catch { return fallback; }
};
function persist(key,value) {
  try { profileStorage.setItem('goblinworks:'+key,JSON.stringify(value)); }
  catch { announce('Local storage is unavailable. Changes apply until you quit.'); }
}
function announce(message) { $('alert').textContent=message; $('alert').hidden=!message; }
function field(id, choices, preferred) {
  const options=choices.map(([value,label])=>new Option(label,value));
  $(id).replaceChildren(...options);
  $(id).value=options.some(o=>o.value===preferred) ? preferred : options[0]?.value || '';
}
function setChoice(id, value, fallback) {
  $(id).value=[...$(id).options].some(o=>o.value===value) ? value : fallback;
}
const oldFavorites=read('watchlist',[],'copper-ladle:');
const migrated=Array.isArray(oldFavorites) ? oldFavorites.map(key=>String(key).match(/^[^|]+\|\d+\|(\d+)$/)?.[1]).filter(Boolean).map(id=>'Cooking:'+id) : [];
const storedFavorites=read('favorites',null);
const favorites=new Set(Array.isArray(storedFavorites) ? storedFavorites : migrated);
if (!storedFavorites) persist('favorites',[...favorites]);
const overrides=read('craft-seconds',{});
const overheads=read('craft-overheads',{});
const prefs={...defaults,...read('preferences',read('preferences',{},'copper-ladle:'))};
const listFields=[...scopeIds,'profession','basis','crafts','sort','status'];
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML=icon(el.dataset.icon);
for (const id of scopeIds) field(id,Object.entries(scopeLabels[id]),prefs[id]);
field('profession',[['*','All professions']],'*');
const bases = ['recent','ask'].map(value=>[value,basisLabel(value)]);
field('basis',bases,prefs.basis);
setChoice('sort',prefs.sort,'profit');
setChoice('status',prefs.status,'profitable');
$('crafts').value=Math.min(10000,Math.max(1,Math.floor(Number(prefs.crafts)||1)));

let feedState={catalog:null,markets:[],status:null,loading:true,error:''};
let recipesById=new Map(), imported=null, beforeImport=null;
let rows=[],visibleRows=[],shownRows=[],selected=null,page=1,view='explorer',priorStatus=$('status').value;
let generation=0,pricing=false,cache=new WeakMap(),lastFocusKey='',previousExport='';
const missingMarkets=new Map();
let explorerScopeBeforePlan=null;
let factoryRevision=null, factoryReady=false, expiryTimer;
const factoryLink=new URLSearchParams(location.search);
const evaluations=new Map(), participants=new Map();
function peers(market) {
  const key=market.region+'|'+market.house_id;
  if (!participants.has(key)) participants.set(key,factoryClient.data.characters.filter(c=>characterMatchesMarket(c,market)));
  return participants.get(key);
}
function eligibility(character,recipe) {
  let records=evaluations.get(character);
  if (!records) evaluations.set(character,records=new Map());
  if (!records.has(recipe)) records.set(recipe,evaluateEligibility(character,recipe));
  return records.get(recipe);
}
function updateFactory() {
  const revision=factoryClient.data.revision;
  if (revision===null || revision===factoryRevision) return;
  factoryReady=true;factoryRevision=revision;
  participants.clear();evaluations.clear();plan.factoryChanged();
  const chars=factoryClient.data.characters.filter(c=>!c.archived);
  field('factory-character',[['','Choose a character'],...chars.map(c=>[c.id,characterLabel(c)])],$('factory-character').value);
  clearTimeout(expiryTimer);
  const now=Date.now();
  const expiries=chars.flatMap(c=>Object.values(c.cooldowns||{}).map(v=>Date.parse(v)).filter(t=>t>now));
  if(expiries.length) expiryTimer=setTimeout(()=>{factoryRevision=null;updateFactory();},Math.min(2147483647,expiries.reduce((a,b)=>Math.min(a,b))-now+1));
  handleFactoryLink();
  if (view!=='plan') render();
}
function handleFactoryLink() {
  if (!factoryReady || !feedState.catalog) return;
  if(factoryLink.has('chain')){
    const saved=(factoryClient.data.chainPlans||[]).find(p=>p.id===factoryLink.get('chain'));
    factoryLink.delete('chain');
    const url=new URL(location.href);url.searchParams.delete('chain');history.replaceState(null,'',url);
    if(!saved){announce('This saved chain is unavailable in your local factory.');return;}
    const {region,houseId,basis}=saved.market,[ruleset,house]=houses.get(houseId)||[];
    if($('basis').value!==basis){$('basis').value=basis;cache=new WeakMap();}
    plan.openSavedChain(saved);navigate('plan',{region,ruleset,house,house_id:houseId},true);return;
  }
  if (!factoryLink.has('planRecipe')) return;
  const id=factoryLink.get('planRecipe'), characterId=factoryLink.get('character');
  const region=factoryLink.get('region'), houseId=Number(factoryLink.get('house')), basis=factoryLink.get('basis');
  const [ruleset,house]=houses.get(houseId)||[];
  const requested={region,ruleset,house,house_id:houseId}, recipe=recipesById.get(id);
  const c=factoryClient.data.characters.find(c=>c.id===characterId);
  factoryLink.delete('planRecipe');
  const url=new URL(location.href);
  for(const key of ['planRecipe','character','region','house','basis']) url.searchParams.delete(key);
  history.replaceState(null,'',url);
  if (!recipe || !characterMatchesMarket(c,requested) || evaluateEligibility(c,recipe).eligible!==true) {
    announce('Assignment unavailable. Check this character’s market, recipe ownership and requirements in My Factory.');return;
  }
  const added=plan.add(id,1,characterId);
  if(!added){announce('This plan is reserved, the recipe already has a different assignment, or the line is full. Review the existing plan.');return;}
  if (['recent','ask'].includes(basis) && $('basis').value!==basis) { $('basis').value=basis;cache=new WeakMap(); }
  navigate('plan',requested,true);
}
const plan=createProductionPlan($('plan-host'),{
  request:isWeb ? (await import('./web-depth.js')).createWebDepthRequest() : undefined,
  getCharacters:()=>factoryClient.data.characters,getFactory:()=>factoryClient.data,changeFactory:(action,payload,revision)=>factoryClient.change(action,payload,revision),
  onChange:()=>{$('plan-count').textContent=fmt.format(plan.count());},
  onDepth:market=>{if(view!=='plan' && !imported && feedState.markets.includes(market) && matches(market,currentScope()))reprice();}
});
const currentScope=()=>Object.fromEntries(scopeIds.map(id=>[id,$(id).value]));
const addon = isWeb ? null : setupAddon({houses,overheads,currentMarket:()=>{
  const scope=currentScope();
  const match=[...houses].find(([,labels])=>labels[0]===scope.ruleset && labels[1]===scope.house);
  return {region:scope.region==='NA'?'NA':'EU',houseId:match?.[0]??110,basis:$('basis').value};
}});
const prefsNow=()=>Object.fromEntries(listFields.map(id=>[id,$(id).value]));
function saveSettings() {
  if (!imported) persist('preferences',{...prefsNow(),...(view==='plan'?explorerScopeBeforePlan:{}),status:view==='favorites'?priorStatus:$('status').value});
}
const matches=(row,scope)=>scopeIds.every(id=>scope[id]==='*'||row[id]===scope[id]);
const favoriteId=row=>String(row.recipe_id || ('Cooking:'+row.recipe_spell_id));
function metric(row) { return imported ? figures(row,$('basis').value).profit : row.profit_copper; }
function roi(row) {
  const p=metric(row); return Number.isFinite(p)&&row.crafting_total_copper>0 ? 100*p/row.crafting_total_copper : null;
}
function statusOf(row) {
  const p=metric(row);
  return !Number.isFinite(p)?'unpriced':p>0?'profitable':p<0?'loss':'break_even';
}
function marketStates() {
  const scope=currentScope();
  return (feedState.status?.markets || []).flatMap(m=>{
    const loc=houses.get(Number(m.house_id));
    if (!loc) return [];
    const named={...m,ruleset:loc[0],house:loc[1]};
    return matches(named,scope)?[named]:[];
  });
}
function selectedMarkets() {
  const scope=currentScope();
  const actual=feedState.markets.filter(m=>matches(m,scope));
  const keys=new Set(actual.map(m=>m.region+'|'+m.house_id));
  for (const meta of marketStates()) {
    const key=meta.region+'|'+meta.house_id;
    if (keys.has(key)||meta.revision) continue;
    if (!missingMarkets.has(key)) missingMarkets.set(key,{region:meta.region,house_id:meta.house_id,ruleset:meta.ruleset,house:meta.house,snapshot_utc:null,items:{}});
    actual.push(missingMarkets.get(key));
  }
  return actual;
}
function sameSeries(a,b) { return a.length===b.length && a.every((value,i)=>value===b[i]); }
function sourceInfo() {
  const {catalog,status,error,loading}=feedState;
  const scanning=Boolean(status?.refreshing);
  $('refresh-prices').disabled=scanning;
  $('refresh-prices').textContent=scanning?'Checking prices…':isWeb?'Check published prices':'Refresh prices now';
  const scope=currentScope();
  const snapshots=imported ? imported.rows.filter(m=>matches(m,scope)) : selectedMarkets();
  const timestamps=[...new Set(snapshots.map(m=>Date.parse(m.snapshot_utc)).filter(Number.isFinite))].sort((a,b)=>a-b);
  const pending=marketStates().filter(m=>m.pending);
  const ages=new Set(timestamps.map(stamp=>freshness(stamp)));
  const prefix=ages.size>1?'Mixed snapshot ages':[...ages][0];
  $('snapshot').textContent=timestamps.length?prefix+' · '+utc(timestamps[0])+(timestamps.length>1?' – '+utc(timestamps.at(-1)):''):imported?'Report has no snapshot time':loading?'Loading market snapshot…':'Awaiting matching feeds';
  $('refresh-mode').textContent=imported?'Imported CSV':'Hourly updates';
  $('source-current').textContent=imported ? imported.name+' · Cooking report · Build '+imported.build : catalog ? 'Manufacturing catalog · '+fmt.format(catalog.recipes.length)+' recipes · Build '+catalog.build : 'Connecting to the manufacturing catalog.';
  const allPending=(status?.markets||[]).filter(m=>m.pending).map(m=>[m.region,...(houses.get(Number(m.house_id))||[m.house_id])].join(' '));
  $('last-check').textContent=[status?.checked_at?(isWeb?'Last feed check · ':'Last local check · ')+utc(status.checked_at)+'.':'',allPending.length?'Houses awaiting a matched snapshot · '+allPending.join(', ')+'.':''].filter(Boolean).join(' ');
  let note='';
  if (imported) note='Viewing '+imported.name+' for this visit. Batch quantities come from the file.';
  else if (error) note=error;
  else if (status && !status.markets.some(m=>m.revision) && scanning) note='Downloading the first auction snapshots. Recipes will fill in as each house arrives.';
  else if (pending.length) {
    const limited=selectedMarkets().filter(m=>m.limited_depth).length;
    const retained=pending.filter(m=>m.snapshot_utc).length-limited;
    note=(pending.length===1?[pending[0].region,pending[0].ruleset,pending[0].house].join(' ')+' is':pending.length+' selected auction houses are')+' awaiting matching feeds. '+(limited?'Limited auction depth · The book verifies only some purchase quantities. ':'')+(retained>0?'Retained prices use the previous matched book. ':'')+'Delayed houses retry automatically.';
  } else if (status?.checked_at && Date.now()-Date.parse(status.checked_at)>2*3600000) note='Price checks are delayed. Showing the last matched market prices.';
  $('report-message').textContent=note; $('report-notice').hidden=!note; $('resume-updates').hidden=!imported;
}
function setProfession(preferred) {
  const professions=imported?['Cooking']:[...new Set((feedState.catalog?.recipes||[]).map(r=>r.profession))].sort();
  field('profession',[['*','All professions'],...professions.map(p=>[p,p])],preferred);
}
function setPlanMarket() {
  if (view!=='plan') return;
  const scope=currentScope();
  const id=[...houses].find(([,loc])=>loc[0]===scope.ruleset && loc[1]===scope.house)?.[0];
  const key=scope.region+'|'+id;
  if(!missingMarkets.has(key))missingMarkets.set(key,{...scope,house_id:id,snapshot_utc:null,items:{}});
  const market=selectedMarkets().find(m=>m.snapshot_utc)||missingMarkets.get(key);
  const meta=marketStates()[0];
  let status='';
  if(market.snapshot_utc){
    status=snapshotLabel(market.snapshot_utc,{pending:meta?.pending,limited:market.limited_depth});
    if(meta?.pending)status+=' · Waiting for matching feeds.';
    if(feedState.error)status+=' · '+feedState.error;
  }else if(feedState.error)status=feedState.error;
  else if(meta?.pending)status='Waiting for matching auction feeds. The plan updates automatically.';
  else status=feedState.loading||meta?.revision?'Loading this auction house…':'Waiting for the first auction snapshot.';
  plan.setMarket(feedState.catalog,market,$('basis').value,status);
}
async function reprice() {
  const ticket=++generation;
  setPlanMarket();
  sourceInfo();
  if (view==='plan') {pricing=false;return;}
  const scope=currentScope(), profession=$('profession').value;
  if (imported) {
    pricing=false;
    rows=imported.rows.filter(r=>matches(r,scope)&&[r.profession,'*'].includes(profession)&&(view!=='favorites'||favorites.has(favoriteId(r))));
    render();return;
  }
  const catalog=feedState.catalog,markets=selectedMarkets().map(plan.priceBook);
  if (!catalog || !markets.length) {pricing=feedState.loading;rows=[];render();return;}
  const recipes=catalog.recipes.filter(r=>(profession==='*'||r.profession===profession)&&(view!=='favorites'||favorites.has(String(r.id))));
  const crafts=Number($('crafts').value),basis=$('basis').value;
  const next=[];
  let lastYield=performance.now();
  pricing=true;
  $('results').setAttribute('aria-busy','true');
  for (const m of markets) {
    let marketRows=cache.get(m);
    if (!marketRows) {marketRows=new Map();cache.set(m,marketRows);}
    for (const r of recipes) {
      let result=marketRows.get(r.id);
      if (!result) {
        result=priceRecipe(r,catalog,m,{crafts,basis,secondsPerCraft:overrides[r.id]??undefined,extraCostPerCraft:overheads[r.id]??0});
        marketRows.set(r.id,result);
      }
      next.push(result);
      if (next.length%180===0 && performance.now()-lastYield>16) {
        if (next.length===180 || !rows.length) $('page-range').textContent='Pricing selected recipes…';
        await new Promise(resolve=>setTimeout(resolve,0));
        if (ticket!==generation) return;
        lastYield=performance.now();
      }
    }
  }
  rows=next;pricing=false;render();
}
function updateCatalog(incoming) {
  const previous=feedState,prevMarkets=selectedMarkets();
  if (!incoming.error&&previous.error) announce('');
  feedState=incoming;
  if (previous.catalog!==incoming.catalog) {
    recipesById=new Map((incoming.catalog?.recipes||[]).map(r=>[String(r.id),r]));
    cache=new WeakMap();evaluations.clear();
    if (!imported) setProfession(prefs.profession);
  }
  handleFactoryLink();
  if (imported) {sourceInfo();refreshProvenance();return;}
  if(view==='plan'){setPlanMarket();sourceInfo();return;}
  if (previous.catalog!==incoming.catalog || !sameSeries(prevMarkets,selectedMarkets()) || !rows.length) reprice();
  else {
    sourceInfo();
    refreshProvenance();
  }
}
const feed=createMarketFeed({onUpdate:updateCatalog,onError:message=>{if (!imported) announce(message);}});
function setNav() {
  for (const [id,target] of [['explorer-nav','explorer'],['watch-nav','favorites'],['plan-nav','plan']]) {
    const active=view===target;
    $(id).classList.toggle('active',active);
    if (active) $(id).setAttribute('aria-current','page'); else $(id).removeAttribute('aria-current');
  }
  for(const id of scopeIds){
    const all=$(id).querySelector('option[value="*"]');
    if(all){all.disabled=view==='plan';all.hidden=view==='plan';}
  }
  $('explorer-grid').hidden=view==='plan'; $('plan-host').hidden=view!=='plan';
  document.querySelector('.stats').hidden=view==='plan';
  $('profession-label').hidden=view==='plan'; $('batch-label').hidden=view==='plan';
  $('factory-filter-label').hidden=view==='plan'||Boolean(imported);
  $('factory-character-label').hidden=view==='plan'||Boolean(imported)||$('factory-filter').value!=='character';
  $('result-title').textContent=view==='favorites'?'Favorite recipes':'Recipe explorer';
  $('watch-count').textContent=fmt.format(favorites.size);
  $('plan-count').textContent=fmt.format(plan.count());
}
function navigate(target,recipeMarket=null,explicitMarket=false) {
  if (target===view) return;
  if (target==='plan'&&imported) return;
  if (view==='favorites') $('status').value=priorStatus;
  if (target==='favorites') {priorStatus=$('status').value;$('status').value='all';}
  const previousScope=currentScope();
  if(target==='plan'){
    explorerScopeBeforePlan=previousScope;
    const preferred=read('plan-market',null);
    const concrete=scope=>scope&&scopeIds.every(id=>scope[id]!=='*' && Object.hasOwn(scopeLabels[id],scope[id]));
    const chosen=explicitMarket ? recipeMarket : [recipeMarket,previousScope,preferred,...selectedMarkets().filter(m=>m.snapshot_utc),...marketStates()].find(m=>concrete(m)&&matches(m,previousScope));
    for(const id of scopeIds)$(id).value=chosen?.[id] || (previousScope[id]==='*'?defaults[id]:previousScope[id]);
    persist('plan-market',currentScope());
  }else if(view==='plan'&&explorerScopeBeforePlan){
    for(const id of scopeIds)$(id).value=explorerScopeBeforePlan[id];
    explorerScopeBeforePlan=null;
  }
  view=target;page=1;selected=null;$('search').value='';setNav();
  if(scopeIds.some(id=>previousScope[id]!==currentScope()[id])){rows=[];feed.setScope(currentScope());}
  reprice();
}
function totals() {
  const recipeIds=new Set(),profitable=new Set();let best=null;
  for (const r of rows) {
    const id=favoriteId(r),p=metric(r);recipeIds.add(id);
    if (p>0) profitable.add(id);
    if (Number.isFinite(p)&&(best===null||p>best)) best=p;
  }
  $('stat-recipes').textContent=fmt.format(recipeIds.size);$('stat-profit').textContent=fmt.format(profitable.size);$('stat-best').innerHTML=coins(best);
}
function sortRows(items) {
  const by=$('sort').value;
  const getters={profit:metric,roi,cost:r=>r.crafting_total_copper,hour:r=>r.profit_per_hour_copper,volume:r=>r.inferred_units_sold_24h};
  const get=getters[by];
  return items.sort((a,b)=>{
    if (get) {
      const x=get(a),y=get(b);
      if (Number.isFinite(x)!==Number.isFinite(y)) return Number.isFinite(x)?-1:1;
      if (Number.isFinite(x)&&x!==y) return by==='cost'?x-y:y-x;
    }
    return a.recipe.localeCompare(b.recipe)||String(a.key).localeCompare(String(b.key));
  });
}
function toggleFavorite(row) {
  const id=favoriteId(row),on=favorites.has(id);
  if (on) favorites.delete(id); else favorites.add(id);
  persist('favorites',[...favorites]);$('watch-count').textContent=fmt.format(favorites.size);
  if (view==='favorites'&&on) {if ($('recipe-dialog').open) $('recipe-dialog').close();reprice();} else render();
}
function rowSource(row) {
  const same=m=>m.region===row.region && m.house_id===row.house_id;
  return {imported:Boolean(imported),pending:!imported&&feedState.status?.markets?.find(same)?.pending,
    limitedDepth:!imported&&feedState.markets.find(same)?.limited_depth};
}
function rowCaption(row) {
  const source=rowSource(row), parts=[row.profession];
  if(scopeIds.some(id=>$(id).value==='*')) parts.push(row.region,row.ruleset,row.house);
  const age=freshness(row.snapshot_utc);
  if(age!=='Recent snapshot') parts.push(age);
  if(source.limitedDepth)parts.push('Limited depth');else if(source.pending&&row.snapshot_utc)parts.push('Previous book');
  return parts.filter(Boolean).join(' · ');
}
function refreshProvenance(){
  for(const [index,tr] of Array.from($('recipe-rows').rows).entries()){
    const row=shownRows[index],caption=tr.querySelector('.recipe-label small');
    if(row&&caption)caption.textContent=rowCaption(row);
  }
  if(!selected)return;
  const {pending,limitedDepth,imported:report}=rowSource(selected);
  const text=snapshotLabel(selected.snapshot_utc,{pending,limited:limitedDepth,imported:report})+' · '+basisLabel($('basis').value);
  for(const note of document.querySelectorAll('.rd-data-note'))note.textContent=text;
}
function detail() {
  const recipe=selected&&recipesById.get(favoriteId(selected));
  const settings={saved:selected&&favorites.has(favoriteId(selected)),basis:$('basis').value,catalog:feedState.catalog,recipe,
    characters:selected&&recipe&&!imported?peers(selected).map(c=>({character:c,result:eligibility(c,recipe)})):null,
    ...(selected&&rowSource(selected)),timingOverride:overrides[recipe?.id],onToggle:toggleFavorite,
    onOverhead:imported||!recipe?null:copper=>{
      if (copper>0) overheads[recipe.id]=copper;else delete overheads[recipe.id];
      persist('craft-overheads',overheads);cache=new WeakMap();reprice();
      addon?.updateOverheads().catch(error=>announce('Could not update addon crafting costs. '+error.message));
    },
    onTime:imported||!recipe?null:seconds=>{
      if (seconds===null) delete overrides[recipe.id]; else overrides[recipe.id]=seconds;
      persist('craft-seconds',overrides);
      cache=new WeakMap();
      reprice();
    },
    onAdd:imported||!recipe?null:characterId=>{
      const row=selected;
      if (characterId && !peers(row).some(c=>c.id===characterId && evaluateEligibility(c,recipe).eligible===true)) {
        announce('This character is no longer eligible for the selected recipe.');return;
      }
      if (!plan.add(recipe.id,row.crafts,characterId)) {
        announce('This plan is reserved, the recipe already has a different assignment, or the line is full. Review the existing plan.');return;
      }
      if ($('recipe-dialog').open) $('recipe-dialog').close();
      navigate('plan',row);$('plan-nav').focus({preventScroll:true});
    }
  };
  renderDetail($('detail-host'),selected,settings);
  if ($('recipe-dialog').open) renderDetail($('mobile-detail'),selected,settings);
}
function pick(row) {
  selected=row;
  for (const tr of $('recipe-rows').rows) {
    const active=tr.dataset.key===String(row.key);tr.classList.toggle('selected',active);
    const link=tr.querySelector('.recipe-link');
    if (active) link.setAttribute('aria-current','true');else link.removeAttribute('aria-current');
  }
  if (smallerScreen.matches&&!$('recipe-dialog').open) {lastFocusKey=String(row.key);$('recipe-dialog').showModal();}
  detail();
}
function rowHTML(row) {
  const status=statusOf(row),active=selected?.key===row.key,on=favorites.has(favoriteId(row));
  const market=[row.region,row.ruleset,row.house].join(' · ');
  const ratio=roi(row);
  const metricValue=$('sort').value==='hour'?coins(row.profit_per_hour_copper):$('sort').value==='volume'?(row.inferred_units_sold_24h==null?'—':fmt.format(row.inferred_units_sold_24h)):ratio===null?'—':ratioFormat.format(ratio)+'%';
  const action=on?'Remove from favorites':'Add to favorites';
  const compactMetric=$('sort').value==='hour'?'<small class="metric-mobile">'+metricValue+' / h</small>':$('sort').value==='volume'?'<small class="metric-mobile">'+metricValue+' inferred / 24h</small>':'';
  return '<tr data-key="'+esc(row.key)+'"'+(active?' class="selected"':'')+'><td><button class="recipe-link recipe-cell" '+(active?'aria-current="true" ':'')+'aria-label="'+esc('Inspect '+row.recipe+', '+market)+'">'+picture(row.output_item_id,feedState.catalog,'recipe-icon',row.profession)+'<span class="recipe-label"><strong>'+esc(row.recipe)+'</strong><small>'+esc(rowCaption(row))+'</small></span></button></td>'+
    '<td class="numeric cost-col">'+coins(row.crafting_total_copper)+'</td><td class="numeric net '+(status==='profitable'?'gain':status==='loss'?'loss':'')+'">'+coins(metric(row),true)+compactMetric+'</td><td class="numeric roi-col muted">'+metricValue+'</td>'+
    '<td class="save-col"><button class="save '+(on?'on':'')+'" aria-pressed="'+on+'" aria-label="'+esc(action+' · '+row.recipe)+'" title="'+action+'">'+icon('star')+'</button></td></tr>';
}
function pageControls(n) {
  if (!n) return '';
  const shown=[...new Set([1,page-1,page,page+1,n])].filter(p=>p>0&&p<=n).sort((a,b)=>a-b);
  return shown.map((p,i)=>(i>0&&p-shown[i-1]>1?'<span class="pagination-gap">…</span>':'')+'<button class="page-button" aria-label="Page '+p+'" '+(page===p?'aria-current="page"':'')+' data-page="'+p+'">'+p+'</button>').join('');
}
function render() {
  totals();setNav();
  $('results').setAttribute('aria-busy',String(pricing));
  const query=$('search').value.trim().toLowerCase(),status=$('status').value;
  const personal=$('factory-filter').value,selectedCharacter=$('factory-character').value;
  const personalMatch=row=>imported||personal==='all'||matchesFactoryFilter(personal,
    peers(row).map(c=>eligibility(c,recipesById.get(favoriteId(row)))),metric(row),selectedCharacter);
  visibleRows=sortRows(rows.filter(r=>personalMatch(r)&&(status==='all'||statusOf(r)===status)&&(!query||[r.recipe,r.output_item,r.ingredient_purchases,r.profession].some(v=>typeof v==='string'&&v.toLowerCase().includes(query)))));
  const count=visibleRows.length,numPages=Math.ceil(count/pageSize);
  page=Math.min(page,Math.max(1,numPages));
  shownRows=visibleRows.slice((page-1)*pageSize,page*pageSize);
  selected=shownRows.find(r=>r.key===selected?.key)||shownRows[0]||null;
  $('metric-heading').textContent=$('sort').value==='hour'?'Est. gold/hour':$('sort').value==='volume'?'Inferred sales (24h)':'ROI';
  $('recipe-rows').innerHTML=shownRows.map(rowHTML).join('');
  $('result-total').textContent=fmt.format(count);
  $('page-range').textContent=count?fmt.format((page-1)*pageSize+1)+'–'+fmt.format(Math.min(count,page*pageSize))+' of '+fmt.format(count):'0 results';
  $('pagination').innerHTML=pageControls(numPages);
  const noSaved=view==='favorites'&&!favorites.size;
  $('empty').hidden=count>0;
  if (!count) {
    const loading=pricing||(!imported&&feedState.loading&&!rows.length);
    $('empty-title').textContent=loading?'Loading market data…':noSaved?'Your favorites are empty':'No matching recipes';
    $('empty-text').textContent=loading?'Checking prices for the selected auction house.':noSaved?'Use the star beside a recipe to follow it across auction houses.':'Try another profession, market, search term or profit status.';
    $('empty-action').hidden=loading;$('empty-action').textContent=noSaved?'Explore recipes':'Clear recipe filters';
  }
  if (!selected&&$('recipe-dialog').open) $('recipe-dialog').close();
  detail();
}
for (const id of ['factory-filter','factory-character']) $(id).addEventListener('change',()=>{page=1;render();});
for (const id of listFields) $(id).addEventListener('change',()=>{
  if (id==='crafts') $('crafts').value=Math.min(10000,Math.max(1,Math.floor(Number($('crafts').value)||1)));
  if (['crafts','basis'].includes(id)) cache=new WeakMap();
  page=1;selected=null;saveSettings();announce('');
  if (scopeIds.includes(id)&&!imported) {if(view==='plan')persist('plan-market',currentScope());rows=[];feed.setScope(currentScope());}
  if (['sort','status'].includes(id)) render();else reprice();
});
$('search').addEventListener('input',()=>{page=1;render();});
$('recipe-rows').addEventListener('click',e=>{
  const tr=e.target.closest('tr[data-key]');
  const row=tr&&shownRows.find(r=>String(r.key)===tr.dataset.key);
  if (!row) return;
  if (e.target.closest('.save')) {
    toggleFavorite(row);
    const newTr=[...$('recipe-rows').rows].find(r=>r.dataset.key===tr.dataset.key);
    (newTr?.querySelector('.save')||$('watch-nav')).focus({preventScroll:true});
  } else pick(row);
});
$('pagination').addEventListener('click',e=>{
  const btn=e.target.closest('[data-page]');
  if (btn) {page=Number(btn.dataset.page);render();$('pagination').querySelector('[aria-current]')?.focus({preventScroll:true});}
});
$('empty-action').onclick=()=>{
  if (view==='favorites'&&!favorites.size) navigate('explorer');
  else {$('factory-filter').value='all';$('profession').value='*';$('status').value='all';$('search').value='';page=1;saveSettings();reprice();}
};
$('explorer-nav').onclick=()=>navigate('explorer');
$('watch-nav').onclick=()=>navigate('favorites');
$('plan-nav').onclick=()=>navigate('plan');
document.querySelector('.brand').onclick=e=>{e.preventDefault();navigate('explorer');window.scrollTo({top:0});};
function enableCSVMode(on) {
  $('crafts').disabled=on;$('plan-nav').disabled=on;
  $('sort').querySelector('[value=hour]').disabled=on;
  $('crafts').title=on?'Batch size was set when this file was generated.':'';
}
$('import').onclick=()=>$('upload').click();
$('upload').onchange=async()=>{
  const file=$('upload').files[0];
  if (!file) return;
  try {
    const text=await file.text();
    const header=text.split(/\r?\n/,1)[0].replaceAll('"','').split(',').map(s=>s.trim());
    if (header.includes('recipe_id') && header.includes('profession')) throw new Error('Choose a cooking scanner CSV. Manufacturing results can be opened in a spreadsheet.');
    const report=parseReport(text);
    if (!imported) beforeImport=prefsNow();
    imported={...report,name:file.name,rows:report.rows.map(r=>({...r,profession:'Cooking',recipe_id:'Cooking:'+r.recipe_spell_id}))};
    view='explorer';setProfession('Cooking');
    for (const id of scopeIds) {
      const values=new Set(report.rows.map(r=>r[id]));
      field(id,Object.entries(scopeLabels[id]).filter(([value])=>value==='*'||values.has(value)),values.has($(id).value)?$(id).value:[...values][0]);
    }
    const reportBases=report.rows.some(r=>r.sell_at==='recent')?bases:bases.filter(([key])=>key==='ask');
    field('basis',reportBases,$('basis').value);enableCSVMode(true);
    $('crafts').value=report.rows.every(r=>r.crafts===report.rows[0].crafts)?report.rows[0].crafts:'';
    if ($('sort').value==='hour') $('sort').value='profit';
    page=1;selected=null;$('search').value='';$('method-dialog').close();announce('');reprice();
  } catch(e) {$('method-dialog').close();announce('Could not open this cooking report. '+e.message);}
  $('upload').value='';
};
$('resume-updates').onclick=()=>{
  imported=null;const previous=beforeImport||prefs;enableCSVMode(false);
  for (const id of scopeIds) field(id,Object.entries(scopeLabels[id]),previous[id]);
  setProfession(previous.profession);field('basis',bases,previous.basis);
  for (const id of ['crafts','status','sort']) $(id).value=previous[id];
  page=1;selected=null;$('search').value='';cache=new WeakMap();rows=[];
  feed.setScope(currentScope());feed.refresh();reprice();announce('');
};
$('download-report').onclick=e=>{
  if (!visibleRows.length||view==='plan'||pricing) {e.preventDefault();return;}
  const fields=Object.keys(visibleRows[0]).filter(k=>k!=='key'&&(visibleRows[0][k]===null||typeof visibleRows[0][k]!=='object'));
  const cell=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  const exportRow=row=>{
    if (!imported||row.sell_at===$('basis').value) return row;
    const {unit,gross,fee,profit}=figures(row,$('basis').value);
    return {...row,sell_at:$('basis').value,sell_unit_copper:unit,gross_sale_copper:gross,ah_fee_copper:fee,net_proceeds_copper:Number.isFinite(gross)&&Number.isFinite(fee)?gross-fee:null,
      profit_copper:profit,profit_gold:Number.isFinite(profit)?profit/10000:null,roi_pct:roi(row),status:statusOf(row)};
  };
  const lines=[fields.join(','),...visibleRows.map(source=>{const row=exportRow(source);return fields.map(k=>cell(row[k])).join(',');})];
  if (previousExport) URL.revokeObjectURL(previousExport);
  previousExport=URL.createObjectURL(new Blob([lines.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}));
  $('download-report').href=previousExport;
};
$('refresh-prices').onclick=async()=>{
  const button=$('refresh-prices'), feedback=$('refresh-feedback');
  button.disabled=true;feedback.textContent='';
  if (isWeb) {
    await feed.refresh();
    feedback.textContent=feedState.error || 'Checked the published auction snapshots.';
    button.disabled=false;
    return;
  }
  try {
    const response=await fetch('/api/v2/refresh',{method:'POST'});
    if (!response.ok) throw new Error();
    feedback.textContent='Price check requested.';
    await feed.refresh();
  } catch {
    feedback.textContent='Could not start the price check. Try again.';
    button.disabled=false;
  }
};
for (const id of ['method','updates','basis-help']) $(id).onclick=()=>{
  const canExport=view!=='plan'&&!pricing&&visibleRows.length>0;
  $('download-report').hidden=!canExport;
  $('method-dialog').showModal();
};
$('close-method').onclick=()=>$('method-dialog').close();
$('close-detail').onclick=()=>$('recipe-dialog').close();
$('recipe-dialog').setAttribute('aria-label','Recipe details');
$('recipe-dialog').onclose=()=>{
  if (view==='plan') {$('plan-nav').focus({preventScroll:true});return;}
  const tr=[...$('recipe-rows').rows].find(r=>r.dataset.key===lastFocusKey);
  (tr?.querySelector('.recipe-link')||$('search')).focus({preventScroll:true});
};
smallerScreen.addEventListener('change',()=>{if (!smallerScreen.matches&&$('recipe-dialog').open) $('recipe-dialog').close();});
for (const dialog of document.querySelectorAll('dialog')) dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
document.addEventListener('error',e=>{
  const img=e.target;
  if (img instanceof HTMLImageElement && img.matches('.recipe-icon img,.rd-pic img')) img.remove();
},true);
setNav();render();feed.setScope(currentScope());feed.start();
factoryClient.subscribe(updateFactory);
factoryClient.load().catch(()=>{});
// The addon importer can advance the document without a renderer command. Check
// only its revision while this page is visible, independently of slow market feeds.
const refreshFactory=()=>factoryClient.refresh().catch(()=>{});
const refreshVisibleFactory=()=>{if(!document.hidden)refreshFactory();};
window.addEventListener('focus',refreshFactory);
document.addEventListener('visibilitychange',refreshVisibleFactory);
setInterval(refreshVisibleFactory,10000);
