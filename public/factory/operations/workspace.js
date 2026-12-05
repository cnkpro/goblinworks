import {escape as h} from '../view.js';
import {auctionHouses} from '../eligibility.js';
import {scheduleFactory} from './scheduler.js';
import {cooldownPortfolio} from './cooldowns.js';
import {recommendProduction} from './recommendations.js';
import {calendar,parseWindows,playWindows,windowFields} from './calendar-view.js';
import {ordersView,completionForm} from './orders-view.js';
import {cooldownView,recommendationView,observationForm} from './portfolio-view.js';
import {panels,box,button,empty,label,input,link,lookup,localInstant,money,route,url} from './display.js';

export function operationsOverview(doc,catalog){
  const orders=(doc.orders||[]).filter(o=>['approved','paused'].includes(o.status));
  const schedule=catalog&&orders.length?scheduleFactory({doc,catalog}):{tasks:[]};
  const counts=status=>schedule.tasks.filter(t=>t.status===status).length;
  const refs=orders.flatMap(o=>o.commitments||[]);
  const capital=refs.reduce((s,c)=>s+c.amount,0);
  const transfers=schedule.tasks.filter(t=>t.type==='transfer'&&t.status!=='done').length;
  const purchases=schedule.tasks.filter(t=>t.type==='purchase'&&t.status!=='done').length;
  const readyCd=schedule.tasks.filter(t=>t.resource&&t.status==='ready').length;
  const upcomingCd=schedule.tasks.filter(t=>t.resource&&t.status==='upcoming').length;
  return box('Factory operations','<p>'+link(orders.length+' active orders','orders')+' · '+link(counts('ready')+' ready tasks','today')+' · '+
    link(counts('blocked')+' blocked steps','today')+' · '+link(readyCd+' ready and '+upcomingCd+' upcoming cooldown steps','cooldowns')+'</p>'+
    '<p class="fx-meta">Reserved production capital '+money(capital)+' · '+purchases+' pending purchases · '+transfers+' pending transfers</p>'+
    (orders.length?'<details><summary>Approved estimates</summary><ul>'+orders.map(o=>'<li>'+link(o.name,'orders',{order:o.id})+' · '+money(o.original.financials.profit)+'</li>').join('')+'</ul></details>':'')+
    '<div class="fx-actions">'+link('View session checklist','today')+link('Review recommendations','suggestions')+'<a class="fx-link" href="#warehouse">Inspect inventory</a></div>');
}

export function operationsWorkspace(host,{doc,catalog,feed,state,selected,change,confirm,notify,render}){
  const {panel,params}=route();
  const expanded=state.lastRoute===location.hash?new Set([...host.querySelectorAll('details[data-ops-key][open]')].map(e=>e.dataset.opsKey)):new Set();
  state.lastRoute=location.hash;state.lastMinute=Math.floor(Date.now()/60_000);
  const settings=doc.operationsSettings||{},zone=settings.timeZone||'UTC';
  const ns=state.scope??={region:selected?.region||'EU',houseId:[...auctionHouses].find(([,a])=>a[0]===selected?.ruleset&&a[1]===selected?.faction)?.[0]||110,basis:'recent'};
  const market=feed.markets.find(m=>m.house_id===ns.houseId&&m.region===ns.region);
  const pending=feed.status?.markets?.find(m=>m.house_id===ns.houseId&&m.region===ns.region)?.pending;
  const ctx={doc,catalog,market,pending,zone,schedule:catalog?scheduleFactory({doc,catalog}):{tasks:[],capacity:[],warnings:[]},names:lookup(doc,catalog),...ns};
  const routeBar='<nav class="factory-nav ops-nav" aria-label="Operations views">'+panels.map(([key,title])=>'<a href="'+url(key)+'"'+(key===panel?' aria-current="page"':'')+'>'+h(title)+'</a>').join('')+'</nav>';
  if(!catalog){host.innerHTML=routeBar+empty(feed.error||'Loading manufacturing catalog…');return;}
  let suggestions,body,overheads={};
  try{overheads=JSON.parse(localStorage.getItem('goblinworks:craft-overheads'))||{};}catch{}
  const savedSettings={...settings,protectedCopper:settings.protectedCopper??0},skipped=state.dismissed??=new Set();
  if(panel==='availability')body=playWindows(settings);
  else if(panel==='orders')body=ordersView(ctx,params);
  else if(panel==='cooldowns'){
    const rows=cooldownPortfolio({...ctx,market:market||{region:ctx.region,house_id:ctx.houseId,items:{}},basis:ctx.basis,now:Date.now(),schedule:ctx.schedule,overheads});
    body=cooldownView(ctx,rows,state.grouping||'character');
  }else if(panel==='suggestions'){
    suggestions=market?recommendProduction({...ctx,basis:ctx.basis,settings:savedSettings,now:Date.now(),overheads}):null;
    body=recommendationView(ctx,savedSettings,suggestions,skipped);
  }else body=calendar(panel,ctx);
  host.innerHTML='<div class="ops-workspace">'+routeBar+body+'<p class="fx-error" data-ops-error role="alert"></p></div>';
  for(const e of host.querySelectorAll('details[data-ops-key]')){if(expanded.has(e.dataset.opsKey))e.open=true;}
  const content=host.querySelector('.ops-workspace'),error=text=>{content.querySelector('[data-ops-error]').textContent=text;};
  function markDraft(form){if(form)form.dataset.opsDirty='true';}
  content.oninput=e=>markDraft(e.target.closest('[data-ops-settings], [data-ops-risk], [data-ops-approve]'));
  const order=doc.orders?.find(o=>o.id===params.get('order'));
  function formDialog(title,body,call,action='Confirm'){
    const dialog=document.getElementById('ops-dialog');
    dialog.innerHTML='<form class="method-body"><h2 id="ops-title">'+h(title)+'</h2>'+body+
      '<p class="fx-error" role="alert" data-dialog-error></p><div class="fx-actions">'+button('Cancel','data-dismiss')+'<button class="fx-primary" type="submit">'+h(action)+'</button></div></form>';
    const form=dialog.firstElementChild,submit=form.querySelector('[type=submit]');
    form.querySelector('[data-dismiss]').onclick=()=>dialog.close();dialog.showModal();
    form.onsubmit=async e=>{e.preventDefault();if(!form.reportValidity()||submit.disabled)return;submit.disabled=true;
      try{await call(new FormData(form));dialog.close();render();}catch(ex){form.querySelector('[data-dialog-error]').textContent=ex.message;}
      finally{submit.disabled=false;}};
  }
  content.onchange=e=>{
    const key=e.target.name,val=e.target.value;
    if(key==='ops-region')ns.region=val;
    else if(key==='ops-house')ns.houseId=Number(val);
    else if(key==='ops-basis')ns.basis=val;
    else if(key==='ops-group')state.grouping=val;
    else if(key==='planId'){location.hash=url('orders',{plan:val});return;}else return;
    render();
  };
  content.onsubmit=async e=>{
    e.preventDefault();const f=e.target,data=new FormData(f);
    if(!f.reportValidity())return;
    try{
      if(f.hasAttribute('data-ops-settings')){
        await change('saveOperationsSettings',{settings:parseWindows(f,settings)},doc.revision);render();notify('Gameplay availability saved.');
      }else if(f.hasAttribute('data-ops-risk')){
        const next={...settings};
        for(const [k,v] of data)next[k]=k==='objective'?v:Number(v);
        await change('saveOperationsSettings',{settings:next},doc.revision);render();notify('Recommendation limits saved.');
      }else if(f.hasAttribute('data-ops-approve')){
        const id=data.get('planId'),plan=doc.chainPlans.find(p=>p.id===id);
        if(!plan)return;
        const targetAt=localInstant(data.get('target'),zone),budget=data.get('budget');
        if(!await confirm('Approve '+plan.name+'?', 'This commits eligible physical stock and estimated spending for '+plan.request.quantity+' finished units. Each operation requires separate confirmation.','Approve order'))return;
        const newId=crypto.randomUUID();
        await change('approveOrder',{id:newId,planId:id,priority:Number(data.get('priority')),targetAt,...(budget===''?{}:{budgetCopper:Number(budget)})},doc.revision);
        location.hash=url('orders',{order:newId});notify('Order approved.');
      }
    }catch(ex){error(ex.message);}
  };
  content.onclick=async e=>{
    const b=e.target.closest('button');
    if(!b)return;
    try{
      if(b.hasAttribute('data-ops-reset')){render();return;}
      if(b.hasAttribute('data-window-add')){markDraft(b.closest('form'));content.querySelector('[data-windows]').insertAdjacentHTML('beforeend',windowFields());return;}
      if(b.hasAttribute('data-window-remove')){markDraft(b.closest('form'));b.closest('fieldset').remove();return;}
      if(b.hasAttribute('data-ops-copy')){
        const value=content.querySelector('.ops-checklist').textContent;
        try{await navigator.clipboard.writeText(value);notify('Checklist copied.');}catch{const area=document.createElement('textarea');area.value=value;area.setAttribute('aria-label','Checklist to copy');b.after(area);area.select();}return;
      }
      if(b.hasAttribute('data-ops-observe')){
        const [characterId,recipeId]=JSON.parse(b.dataset.opsObserve);
        formDialog('Record observed cooldown',observationForm(characterId,recipeId,ctx),async data=>{
          await change('observeCooldown',{characterId,recipeId,nextAvailableAt:localInstant(data.get('ready'),zone)},doc.revision);
          notify('Observed availability saved.');
        },'Save observation');return;
      }
      if(b.hasAttribute('data-ops-dismiss')){
        const r=suggestions.ranked[Number(b.dataset.opsDismiss)];skipped.add(r.characterId+'|'+r.recipeId);render();return;
      }
      if(b.hasAttribute('data-ops-clear-dismissed')){skipped.clear();render();return;}
      if(b.hasAttribute('data-ops-proposal')){
        const r=suggestions.ranked[Number(b.dataset.opsProposal)],id=crypto.randomUUID();
        formDialog('Save production proposal',label('Proposal name',input('name','text',ctx.names.recipe(r.recipeId),'required maxlength="120"'))+
          '<p>'+h(r.reasons.join(' · '))+'</p>',async data=>{
          await change('saveChain',{id,name:data.get('name'),request:{...r.plan,id},market:{region:market.region,houseId:market.house_id,basis:ctx.basis,snapshotUtc:market.snapshot_utc},result:r.result,overheads,reserve:false},doc.revision);
          location.hash=url('orders',{plan:id});notify('Proposal saved. Review its assumptions before approval.');
        },'Save proposal');return;
      }
      if(!order)return;
      if(b.hasAttribute('data-ops-status')){
        const status=b.dataset.opsStatus;
        const details=status==='cancelled'?'Release the remaining reservations and capital. Previously confirmed work stays recorded.':status==='paused'?'Keep its stock and capital reserved while work is paused.':'Resume scheduling the remaining operations.';
        if(await confirm('Change '+order.name+'?',details,status==='cancelled'?'Cancel order':status==='paused'?'Pause order':'Resume order')){
          await change('setOrderStatus',{id:order.id,status},doc.revision);notify('Order status saved.');
        }return;
      }
      if(b.hasAttribute('data-ops-reprice')){
        const book=feed.markets.find(m=>m.region===order.market.region&&m.house_id===order.market.houseId);
        if(!book?.snapshot_utc)throw new Error('No compatible market snapshot is available yet.');
        await change('repriceOrder',{id:order.id,snapshotUtc:book.snapshot_utc},doc.revision);notify('Latest quote saved alongside the original.');return;
      }
      if(b.hasAttribute('data-ops-confirm')){
        const op=order.original.operations.find(r=>r.id===b.dataset.opsConfirm);
        formDialog('Record completed operation',completionForm(op,order,ctx),async data=>{
          const at=data.get('at')?localInstant(data.get('at'),zone):new Date().toISOString();
          await change('confirmOperation',{id:order.id,operationId:op.id,actualQuantity:Number(data.get('quantity')),at,
            ...(data.has('cash')?{actualCash:Number(data.get('cash'))}:{})},doc.revision);
          notify('Actual operation recorded.');
        },'Record completion');
      }
    }catch(ex){error(ex.message);}
  };
}
