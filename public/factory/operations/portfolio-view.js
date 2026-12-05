import {escape as h} from '../view.js';
import {snapshotLabel,basisLabel} from '../../provenance.js';
import {box,list,label,select,input,button,empty,time,localValue,money,objectives} from './display.js';
import {auctionHouses} from '../eligibility.js';

export function marketControls(ctx){
  const {market,basis,region,houseId}=ctx;
  return '<div class="fx-controls">'+label('Region',select('ops-region',['EU','NA'],region))+
    label('Auction house',select('ops-house',[...auctionHouses].map(([id,n])=>[String(id),n.join(' · ')]),String(houseId)))+
    label('Sale basis',select('ops-basis',['recent','ask'].map(k=>[k,basisLabel(k)]),basis))+'</div>'+
    '<p class="fx-meta">'+h(snapshotLabel(market?.snapshot_utc,{limited:market?.limited_depth,pending:ctx.pending}))+'</p>';
}
export function cooldownView(ctx,rows,grouping){
  const groups=new Map();
  for(const row of rows){
    const key=grouping==='character'?ctx.names.person(row.characterId):grouping==='profession'?row.profession:grouping==='group'?(row.groupKey||'Individual action'):grouping==='status'?row.status:'Estimated profit per use';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const groupOptions=[['character','Character'],['profession','Profession'],['group','Shared capacity'],['status','Availability'],['profit','Profit per use']];
  return box('Cooldown portfolio',marketControls(ctx)+label('Group by',select('ops-group',groupOptions,grouping))+
    (!rows.length?empty('No recorded characters with cooldown recipes or applicable tool actions for this house.'):[...groups].map(([key,values])=>{
      if(grouping==='profit')values.sort((a,b)=>(b.profit??-Infinity)-(a.profit??-Infinity));
      return '<h3>'+h(key)+'</h3>'+list(values.map(r=>{
        const ready=Date.parse(r.readyAt),remaining=ready>Date.now()?Math.ceil((ready-Date.now())/60000)+' minutes remaining':'';
        const inputs=(r.inputs||[]).map(i=>ctx.names.item(i.itemId??i.item)+' × '+(i.quantity??i.count)+' ('+i.available+' available, '+i.reserved+' held)');
        return '<details data-ops-key="'+h(r.characterId+'|'+r.recipeId)+'"><summary><strong>'+h(ctx.names.recipe(r.recipeId))+'</strong> · '+h(r.status)+' · '+money(r.profit)+'</summary>'+
        '<p>'+h([ctx.names.person(r.characterId),r.profession,r.groupKey,r.readyAt?'Available '+time(r.readyAt,ctx.zone):'',remaining].filter(Boolean).join(' · '))+'</p>'+
        '<p>Estimated profit / cooldown day '+money(r.perDay)+' · Potential uses in seven days before play windows '+h(r.weeklyCapacity??'Unknown')+'</p>'+
        (inputs.length?'<p>'+h(inputs.join(' · '))+'</p>':'')+
        '<p class="fx-meta">'+h([r.source||'No observation',r.confidence,'Verified '+time(r.verifiedAt,ctx.zone),'Next capacity '+time(r.nextAvailableAt,ctx.zone)].join(' · '))+'</p>'+
        (r.blockers.length?'<p class="fx-meta">'+h(r.blockers.join(' · '))+'</p>':'')+
        (r.blockedBy?.length?'<p>Reserved by '+r.blockedBy.map(id=>'<a class="fx-link" href="#operations/orders?order='+encodeURIComponent(id)+'">'+h(ctx.doc.orders.find(o=>o.id===id)?.name||id)+'</a>').join(', ')+'</p>':'')+
        button('Record observed availability…','data-ops-observe',JSON.stringify([r.characterId,r.recipeId]))+'</details>';
      }));
    }).join('')));
}
export function observationForm(actor,recipeId,ctx){
  return '<p>'+h(ctx.names.person(actor)+' · '+ctx.names.recipe(recipeId))+'</p><p class="fx-meta">Use the cooldown reported in game. If you have checked that the action is ready, use the current time.</p>'+
    label('Next available ('+ctx.zone+')',input('ready','datetime-local',localValue(Date.now(),ctx.zone),'required'));
}
const numberField=(key,text,value,min,max)=>label(text,input(key,'number',value,'min="'+min+'" max="'+max+'" required step="1"'));
export function recommendationView(ctx,settings,result,skipped){
  const {ranked=[],unpriced=[],excluded=[]}=result||{};
  const form='<form data-ops-risk><div class="fx-controls">'+label('Objective',select('objective',objectives,settings.objective||'profit'))+
    numberField('maxBatch','Maximum batch (crafts)',settings.maxBatch??1,1,1000)+numberField('horizonDays','Planning horizon (days)',settings.horizonDays??7,1,90)+
    numberField('demandSharePct','Maximum share of inferred demand (%)',settings.demandSharePct??10,1,100)+
    numberField('maxExposure','Maximum unsold units per product',settings.maxExposure??5,1,1000000)+
    numberField('maxAgeHours','Maximum quote age (hours)',settings.maxAgeHours??24,1,168)+
    numberField('protectedCopper','Protected cash per payer (copper)',settings.protectedCopper??0,0,Number.MAX_SAFE_INTEGER)+
    '</div><button type="submit" class="subtle-btn">Apply limits</button> '+button('Reset form','data-ops-reset','','text-btn')+'</form>';
  function rows(entries,action){
    return list(entries.map(r=>'<div><strong>'+h(ctx.names.recipe(r.recipeId)+' × '+r.quantity)+'</strong><small>'+h(ctx.names.person(r.characterId))+
      ' · estimated profit '+money(r.result?.financials.profit)+' · cash '+money(r.result?.financials.cash)+' · per active hour '+money(r.ratePerHour)+'</small>'+
      '<small>'+h((r.reasons||[]).join(' · '))+'</small></div>'+
      (action&&!skipped.has(r.characterId+'|'+r.recipeId)?'<div class="fx-actions">'+button('Save proposal…','data-ops-proposal',ranked.indexOf(r))+button('Dismiss','data-ops-dismiss',ranked.indexOf(r),'text-btn')+'</div>':'')
    ));
  }
  return box('Production recommendations',marketControls(ctx)+form+'<p class="fx-meta">'+(result?.omitted?result.omitted+' lower-ranked candidates fell outside the detailed search. ':'')+'Ranked for this house and your limits. Inferred market sales describe the whole house. Saving a proposal leaves stock and gold available until you approve it.</p>')+
    box('Feasible suggestions',(ranked.some(r=>!skipped.has(r.characterId+'|'+r.recipeId))?rows(ranked.filter(r=>!skipped.has(r.characterId+'|'+r.recipeId)),true):empty('No suggestions meet the selected limits, or all have been dismissed.'))+(skipped.size?button('Show dismissed suggestions','data-ops-clear-dismissed') :''))+
    (unpriced.length?box('Incomplete prices',rows(unpriced,false)):'')+
    (excluded.length?'<details class="fx-box"><summary>Other candidates ('+excluded.length+')</summary>'+rows(excluded,false)+'</details>':'');
}
