import {buildChain,compareChains} from './chain.js';
import {chainSummary,comparison,strategies} from './chain-summary.js';
import {escape as h,options} from '../view.js';
import {auctionHouses,characterLabel,characterMatchesMarket} from '../eligibility.js';
import {recipeGraph} from './graph.js';
import {hasStockConflict} from '../stock.js';
import {snapshotLabel,basisLabel} from '../../provenance.js';

export function planningTabs(chain){
  return '<div class="mc-tabs" role="group" aria-label="Production plan view"><button type="button" class="subtle-btn" data-mc-tab="compact" aria-pressed="'+!chain+'">Compact plan</button>'+
    '<button type="button" class="subtle-btn" data-mc-tab="chain" aria-pressed="'+chain+'">Manufacturing chain</button></div>';
}
const modes=new Set(strategies.map(([key])=>key));
function marketText(m){
  return [m.region,...(auctionHouses.get(m.houseId)||[]),basisLabel(m.basis)].join(' · ');
}

export function createChainView(host,{changeFactory,refresh}){
  let active=false,context=null,draft=null,current=null,record=null,name='',message='',query='',busy=false,dirty=false,compared=false,revision=null;
  let savedRevision=null, pending=null, depthRows=[],selected='';
  const panel=()=>host.querySelector('.mc-workspace');
  function factory(){return context.doc;}
  const optionsForPeople=all=>[['','Choose eligible crafter automatically'],...all.map(c=>[c.id,characterLabel(c)])];
  function defaultDraft(id){
    const recipe=context.catalog?recipeGraph(context.catalog).recipes.get(id):null;
    const crafts=Number(context.compact.lines[id])||1;
    return {recipeId:id,quantity:Math.max(1,crafts*(recipe?.quantity||1)),characterId:context.compact.assignments[id]||null,mode:'cash',choices:{},sellSurplus:[],bankerId:null};
  }
  function newDraft(id=''){
    record=null;savedRevision=null;draft=defaultDraft(id);dirty=false;name='';message='';compared=false;selected='';pending=null;
  }
  function open(saved,revision=factory().revision){
    record=structuredClone(saved);draft=structuredClone(saved.request);name=saved.name;
    selected=saved.id;savedRevision=revision;dirty=false;compared=false;pending=null;message='';query='';
  }
  function sameMarket(saved){
    return saved.market.region===context.market?.region && saved.market.houseId===context.market?.house_id && saved.market.basis===context.basis;
  }
  function computeArgs(){
    return {plan:draft,catalog:context.catalog,market:context.book,doc:factory(),basis:context.basis,overheads:context.overheads};
  }
  function render(next){
    context=next;
    const {catalog,market,basis,book,compact,doc}=context;
    if(!draft)newDraft(Object.keys(compact.lines)[0]||'');
    const oldFocus=host.ownerDocument.activeElement;
    const focusId=host.contains(oldFocus)?oldFocus?.id:'';
    const selection=focusId&&oldFocus.type==='search'?[oldFocus.selectionStart,oldFocus.selectionEnd]:null;
    const opened=new Set([...host.querySelectorAll('details[open]')].map(e=>e.dataset.mcPanel?'panel:'+e.dataset.mcPanel:e.dataset.mcNode?'node:'+e.dataset.mcNode:null).filter(Boolean));
    const saved=doc.chainPlans||[],recordLatest=record?saved.find(p=>p.id===record.id):null;
    const held=recordLatest && doc.reservations?.find(r=>r.planId===recordLatest.id);
    const shortage=held?.allocations.some(a=>{const lot=doc.inventory.find(i=>i.id===a.inventoryId);return !lot||hasStockConflict(lot,doc);});
    const frozen=!!record && !dirty;
    const matching=record?sameMarket(record):true;
    const scope=frozen?record.market:market?{region:market.region,houseId:market.house_id,basis,snapshotUtc:market.snapshot_utc}:null;
    const recipes=catalog?recipeGraph(catalog).recipes:new Map();
    const recipe=recipes.get(draft.recipeId);
    const people=(doc.characters||[]).filter(c=>characterMatchesMarket(c,scope?{region:scope.region,house_id:scope.houseId}:market));
    const selectedPeople=optionsForPeople(people);
    if(draft.characterId&&!people.some(c=>c.id===draft.characterId))selectedPeople.push([draft.characterId,'Unavailable character']);
    current=null;depthRows=[];
    const canCalculate=Boolean(catalog&&market&&draft.recipeId);
    if(frozen)current=record.result;
    else if(canCalculate)current=buildChain(computeArgs());
    if(!frozen && current)depthRows=current.shopping.filter(r=>r.method==='auction').map(r=>({id:r.itemId,buy:r.quantity,covered:r.covered||0,cost:r.cost}));
    revision=doc.revision;
    const selectedRecipes=new Map();
    const product=r=>{const output=catalog?.items[r.output_id]?.name;return output&&output!==r.name?output+' · '+r.name:r.name;};
    if(draft.recipeId)selectedRecipes.set(draft.recipeId,recipe?product(recipe):'Retired recipe · '+draft.recipeId);
    const lower=query.trim().toLocaleLowerCase();
    for(const id of Object.keys(compact.lines)){
      const r=recipes.get(id);
      if(r)selectedRecipes.set(id,product(r)+' · '+r.profession);
    }
    const terms=lower.split(/\s+/);
    const matches=lower?[...recipes.values()].filter(r=>{
      const text=[product(r),r.id,catalog?.items[r.tool_item_id]?.name].join(' ').toLocaleLowerCase();
      return terms.every(term=>text.includes(term));
    }):[];
    for(const r of matches.slice(0,40))selectedRecipes.set(r.id,product(r)+' · '+r.profession);
    const savedOptions=[['','Choose a saved chain'],...saved.map(p=>[p.id,p.name+' · '+marketText(p.market)])];
    const disabled=frozen?' disabled':'',noSave=busy||!changeFactory||!current||!Number.isSafeInteger(doc.revision);
    const snapshot=scope?snapshotLabel(scope.snapshotUtc):'Waiting for auction house';
    const dashboard=current&&catalog?chainSummary(current,{catalog,doc,plan:draft,frozen}):'<p>Choose a product from the compact plan or search the recipe catalog.</p>';
    let detail=dashboard;
    if(compared && current && !frozen){
      const rows=compareChains(computeArgs());
      detail+=comparison(rows);
    }
    host.innerHTML=planningTabs(true)+'<div class="mc-workspace"><h2>Manufacturing chain</h2>'+
      '<div class="mc-controls mc-library"><label>Saved chains<select id="mc-saved">'+options(savedOptions,selected)+'</select></label>'+
      '<button class="subtle-btn" data-mc-new>New chain</button></div>'+
      (scope?'<p class="pl-scope">'+h(marketText(scope))+' · '+h(snapshot)+(frozen?' · Saved calculation':'')+'</p>':'')+
      '<div class="mc-controls"><label>Find a recipe<input id="mc-query" type="search" value="'+h(query)+'" placeholder="Product or recipe ID" '+disabled+'></label>'+
      '<label>Finished product<select id="mc-recipe"'+disabled+'>'+options([['','Choose a recipe'],...selectedRecipes],draft.recipeId)+'</select></label></div>'+
      (lower && !frozen?'<p class="mc-hint">'+(matches.length>40?'Showing the first 40 of '+matches.length+' matches. Refine your search.':matches.length+' matching recipes.')+'</p>':'')+
      (draft.recipeId?'<div class="mc-controls"><label>Desired output units<input id="mc-quantity" type="number" min="1" max="1000000" step="1" value="'+h(draft.quantity)+'"'+disabled+'></label>'+
      '<label>Finished product crafter<select id="mc-character"'+disabled+'>'+options(selectedPeople,draft.characterId||'')+'</select></label>'+
      '<label>Sourcing strategy<select id="mc-mode"'+disabled+'>'+options(strategies,draft.mode)+'</select></label>'+
      '<label>Send output to<select id="mc-banker"'+disabled+'>'+options([['','Keep with crafter'],...selectedPeople.slice(1)],draft.bankerId||'')+'</select></label></div>':'')+
      (current?'<div class="mc-controls mc-save"><label>Chain name<input id="mc-name" maxlength="120" value="'+h(name)+'" placeholder="'+h(recipe?.name||'Name this chain')+'"'+disabled+'></label>'+
        (frozen?'<a class="text-btn" href="factory.html#operations/orders?plan='+encodeURIComponent(record.id)+'">Review production order</a> <button class="subtle-btn" data-mc-edit '+(!matching||!recordLatest?'disabled':'')+'>Edit &amp; reprice</button>'+
          (held?'<button class="subtle-btn" data-mc-release>Release stock</button>':'')+
          '<button class="text-btn" data-mc-delete>Delete chain</button>':
          '<button class="subtle-btn" data-mc-save '+(noSave?'disabled':'')+'>'+(held?'Save and release stock':'Save chain')+'</button>'+
          '<button class="subtle-btn" data-mc-reserve '+(noSave||!current.allocations?.length?'disabled':'')+'>'+(held?'Save and update reservation':'Save and reserve stock')+'</button>'+
          '<button class="text-btn" data-mc-compare aria-expanded="'+compared+'">'+(compared?'Hide comparison':'Compare strategies')+'</button>')+'</div>':'')+
      (frozen&&!matching?'<p class="pl-warning">Select '+h(marketText(record.market))+' above to edit or reprice this saved chain.</p>':'')+
      (held?'<p>Warehouse stock is reserved for this chain.</p>':'')+
      (shortage?'<p class="pl-warning" role="alert">A game observation found a shortage in stock held for this chain. Review Warehouse and reprice the chain before using those materials.</p>':'')+
      (pending?'<p role="alert">'+h(pending.prompt)+' <button class="subtle-btn" data-mc-confirm>Continue</button> <button class="text-btn" data-mc-cancel>Cancel</button></p>':'')+
      '<p class="pl-notice" aria-live="polite">'+h(message)+'</p>'+detail+'</div>';
    for(const e of host.querySelectorAll('details[data-mc-panel],details[data-mc-node]')){
      if(opened.has(e.dataset.mcPanel?'panel:'+e.dataset.mcPanel:'node:'+e.dataset.mcNode))e.open=true;
    }
    if(focusId){const el=host.ownerDocument.getElementById(focusId);if(el&&host.contains(el)&&!el.disabled){el.focus({preventScroll:true});if(selection)el.setSelectionRange(...selection);}}
  }
  function alter(){dirty=true;pending=null;message='';}
  function confirm(prompt,run){pending={prompt,run};refresh();host.querySelector('[data-mc-cancel]')?.focus();}
  function replaceDraft(run){
    if(dirty)confirm('Discard the changes to this calculation?',run);else{run();refresh();}
  }
  host.addEventListener('input',e=>{
    if(!active)return;
    const el=e.target;
    if(el.id==='mc-name'){name=el.value;alter();return;}
    if(el.id==='mc-query'){query=el.value;refresh();}
  });
  host.addEventListener('change',e=>{
    if(!active||busy)return;
    const el=e.target;
    if(el.id==='mc-saved'){
      const id=el.value,p=factory().chainPlans?.find(p=>p.id===id);
      if(p){replaceDraft(()=>open(p));}return;
    }
    if(el.id==='mc-recipe'){
      if(!el.value)return;
      const id=el.value;
      replaceDraft(()=>newDraft(id));return;
    }
    if(record&&!dirty)return;
    if(el.id==='mc-quantity'){
      const qty=Number(el.value);
      if(!el.value||!el.checkValidity()||!Number.isSafeInteger(qty)){el.reportValidity();return;}
      draft.quantity=qty;
    }else if(el.id==='mc-character')draft.characterId=el.value||null;
    else if(el.id==='mc-banker')draft.bankerId=el.value||null;
    else if(el.id==='mc-mode'&&modes.has(el.value))draft.mode=el.value;
    else if(el.hasAttribute('data-mc-source')){
      const id=el.dataset.mcSource,choice=draft.choices[id]||{};
      if(el.value==='auto')draft.choices[id]={method:'auto',useStock:choice.useStock};
      else {const [method,recipeId,characterId]=JSON.parse(el.value);
        draft.choices[id]={method,useStock:choice.useStock,...(recipeId?{recipeId}:{}),...(characterId?{characterId}:{})};}
    }else if(el.hasAttribute('data-mc-stock')){
      const id=el.dataset.mcStock;draft.choices[id]={...draft.choices[id],method:draft.choices[id]?.method||'auto',useStock:el.value==='auto'?undefined:el.value==='yes'};
    }else if(el.hasAttribute('data-mc-surplus')){
      const ids=new Set(draft.sellSurplus||[]),id=Number(el.dataset.mcSurplus);if(el.checked)ids.add(id);else ids.delete(id);draft.sellSurplus=[...ids];
    }else return;
    alter();refresh();
  });
  async function change(action,payload,expected){
    if(busy)return;busy=true;
    try{
      const data=await changeFactory(action,payload,expected);
      if(action==='deleteChain'){newDraft();message='Chain deleted and its reservations released.';}
      else {const saved=data.chainPlans.find(p=>p.id===(payload.id||record?.id));if(saved)open(saved);
        message=action==='releaseChain'?'Stock released.':payload.reserve?'Chain saved and available stock reserved.':'Chain saved.';}
    }catch(error){message=error.message;}finally{busy=false;pending=null;refresh();}
  }
  function save(reserve){
    if(!current||!changeFactory||busy)return;
    if(!name.trim()){host.querySelector('#mc-name')?.focus();message='Enter a name for this chain.';host.querySelector('.pl-notice').textContent=message;return;}
    if(record && savedRevision!==factory().revision){message='Factory data changed. Reopen this chain before saving edits.';refresh();return;}
    const id=record?.id||crypto.randomUUID();
    const payload={id,name:name.trim(),request:{...draft,id},market:{region:context.market.region,houseId:context.market.house_id,basis:context.basis,snapshotUtc:context.book.snapshot_utc??null},
      result:current,reserve,overheads:context.overheads};
    const oldHold=factory().reservations?.some(r=>r.planId===id);
    const expected=revision,run=()=>change('saveChain',payload,expected);
    if(oldHold)confirm(reserve?'Replace this chain’s saved calculation and stock reservation?':'Save your changes and release this chain’s reserved stock?',run);
    else run();
  }
  host.addEventListener('click',async e=>{
    const button=e.target.closest('button');
    if(!button||busy)return;
    if(button.hasAttribute('data-mc-tab')){
      active=button.dataset.mcTab==='chain';refresh();return;
    }
    if(!active)return;
    if(button.hasAttribute('data-mc-confirm')){const run=pending?.run;pending=null;await run?.();refresh();return;}
    if(button.hasAttribute('data-mc-cancel')){pending=null;refresh();return;}
    if(button.hasAttribute('data-mc-new')){replaceDraft(()=>newDraft());return;}
    if(button.hasAttribute('data-mc-edit')){if(!record||!sameMarket(record))return;dirty=true;savedRevision=factory().revision;message='Review the new calculation before saving.';refresh();return;}
    if(button.hasAttribute('data-mc-save')||button.hasAttribute('data-mc-reserve')){save(button.hasAttribute('data-mc-reserve'));return;}
    if(button.hasAttribute('data-mc-release') && record){const id=record.id,expected=revision;confirm('Release this chain’s warehouse stock?',()=>change('releaseChain',{id},expected));return;}
    if(button.hasAttribute('data-mc-delete') && record){const id=record.id,expected=revision;confirm('Delete this saved chain and release its warehouse reservations?',()=>change('deleteChain',{id},expected));return;}
    if(button.hasAttribute('data-mc-compare')){compared=!compared;refresh();if(compared)host.querySelector('caption.sr')?.closest('table')?.scrollIntoView({block:'nearest'});return;}
    if(button.hasAttribute('data-mc-copy')&&current){
      const txt=current.shopping.map(s=>s.quantity+' × '+(context.catalog.items[s.itemId]?.name||s.itemId)+' ('+s.method+')').join('\n');
      try{await navigator.clipboard.writeText(txt);message='Shopping list copied.';refresh();}catch{const area=document.createElement('textarea');area.value=txt;area.setAttribute('aria-label','Shopping list to copy');panel().append(area);area.select();}
    }
  });
  return {get active(){return active;},get depthRows(){return depthRows;},render,openSaved(saved,revision){active=true;open(saved,revision);},showCompact(){active=false;}};
}
