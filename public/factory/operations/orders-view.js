import {escape as h} from '../view.js';
import {box,list,label,select,input,button,link,empty,time,marketText,money,verbs} from './display.js';

export function ordersView(ctx,params){
  const {doc,names,zone}=ctx,plans=doc.chainPlans||[],orders=doc.orders||[];
  const p=plans.find(p=>p.id===params.get('plan'))||plans[0];
  const order=orders.find(o=>o.id===params.get('order'));
  if(order)return orderDetail(order,ctx);
  const items=orders.map(o=>{
    const tasks=ctx.schedule.tasks.filter(t=>t.orderId===o.id);
    return '<div>'+link(o.name,'orders',{order:o.id})+'<small>'+h(names.recipe(o.request.recipeId)+' × '+o.request.quantity+' · '+workStatus(o,tasks)+' · Priority '+o.priority)+'</small></div>'+
      '<small>'+tasks.filter(t=>t.status==='done').length+' of '+o.original.operations.length+' operations confirmed</small>';
  });
  const approvals=!p?empty('Save a manufacturing chain in Production plan to prepare an order.'):
    '<form data-ops-approve><div class="fx-controls">'+label('Saved manufacturing chain',select('planId',plans.map(x=>[x.id,x.name]),p.id))+
    label('Priority',select('priority',[['5','5 · Highest'],['4','4'],['3','3 · Normal'],['2','2'],['1','1 · Lowest']],'3'))+
    label('Maximum total spend (copper)',input('budget','number',p.result.financials.cash??'','min="0" step="1"'))+
    label('Target finish ('+zone+')',input('target','datetime-local','',''))+'</div>'+
    '<p class="fx-meta">'+h(names.recipe(p.request.recipeId)+' × '+p.request.quantity+' · '+marketText(p.market)+' · quoted '+time(p.market.snapshotUtc,zone))+'</p>'+
    '<a class="fx-link" href="index.html?chain='+encodeURIComponent(p.id)+'">Inspect saved calculation</a><p>Estimated cash '+money(p.result.financials.cash)+' · Expected profit '+money(p.result.financials.profit)+'</p>'+
    (p.result.blockers.length?'<details><summary>Planning blockers ('+p.result.blockers.length+')</summary>'+list(p.result.blockers.map(b=>h(b)))+'</details>':'')+
    '<p class="fx-meta">Approval commits eligible warehouse stock and production capital. Confirm individual steps after performing them in game.</p>'+
    '<button class="fx-primary" type="submit">Review approval…</button> '+button('Reset form','data-ops-reset','','text-btn')+'</form>';
  return box('Production orders',items.length?list(items):empty('No production orders yet.'))+box('Approve a saved chain',approvals);
}
function workStatus(order,tasks){
  if(order.status!=='approved')return order.status;
  const open=tasks.filter(t=>t.status!=='done');
  if(!open.length)return order.status;
  if(open.every(t=>t.type==='list'))return 'Ready for distribution';
  if(open.some(t=>t.type==='craft'&&t.status==='ready'))return 'Ready for production';
  if(open.some(t=>['purchase','gather','transfer'].includes(t.type)&&t.status==='ready'))return 'Awaiting materials';
  if(open.every(t=>t.status==='blocked'))return 'Blocked';
  return order.completions.length?'In progress':'Approved';
}
function priceChanges(order,ctx){
  if(!order.latest)return '';
  const previous=order.original,next=order.latest.result,labels=[['cash','Cash required'],['revenue','External proceeds'],['profit','Estimated economic profit']];
  const compare=(title,a,b)=>'<tr><th scope="row">'+h(title)+'</th><td>'+money(a)+'</td><td>'+money(b)+'</td></tr>';
  const changed=labels.map(([k,v])=>compare(v,previous.financials[k],next.financials[k]));
  const lines=(group,key,field)=>{
    const rows=r=>(r[group]||[]).map(s=>[s.itemId+':'+(s.method||''),s]),a=new Map(rows(previous)),b=new Map(rows(next));
    for(const id of new Set([...a.keys(),...b.keys()])){const left=a.get(id),right=b.get(id);
      if(left?.[field]===right?.[field]&&left?.quantity===right?.quantity)continue;
      changed.push(compare(key+' · '+ctx.names.item((left||right).itemId)+' × '+(left?.quantity||0)+' → '+(right?.quantity||0),left?.[field],right?.[field]));
    }
  };
  lines('shopping','Purchase','cost');lines('sales','Sale proceeds','net');
  const notes=[...next.blockers,...next.warnings].filter(n=>![...previous.blockers,...previous.warnings].includes(n));
  return '<h3>Repricing comparison</h3><p class="fx-meta">Latest compatible snapshot · '+h(time(order.latest.market.snapshotUtc,ctx.zone))+'</p><div class="ops-table"><table><thead><tr><th>Measure</th><th>Approval</th><th>Latest quote</th></tr></thead><tbody>'+changed.join('')+'</tbody></table></div>'+
    (notes.length?'<h4>New constraints</h4>'+list(notes.map(n=>h(n))):'');
}
function orderDetail(order,ctx){
  const {names,zone}=ctx;
  const closed=['completed','cancelled'].includes(order.status),tasks=new Map(ctx.schedule.tasks.filter(t=>t.orderId===order.id).map(t=>[t.operationId,t]));
  const events=Object.groupBy(order.completions||[],e=>e.operationId);
  const operations=order.original.operations.map(op=>{
    const row=tasks.get(op.id),history=events[op.id]||[],complete=op.type==='craft'?history.reduce((n,e)=>n+e.crafts,0)>=op.crafts:history.length>0;
    const completion=history.at(-1),reasons=row?.reasons||op.blockers||[];
    return '<div><strong>'+h((verbs[op.type]||op.type)+' '+names.item(op.itemId)+' × '+op.quantity)+'</strong><small>'+
      h(names.person(op.characterId)+(op.fromCharacterId?' · from '+names.person(op.fromCharacterId):'')+' · '+(complete?'Confirmed':row?.status||order.status))+'</small>'+
      (op.type==='craft'&&op.crafts>1?'<small>'+h(history.reduce((n,e)=>n+e.crafts,0)+' of '+op.crafts+' crafts confirmed')+'</small>':'')+
      (completion?'<small>'+h(time(completion.at,zone)+' · '+completion.actualQuantity+' actual units')+(completion.actualCash!=null?' · paid '+money(completion.actualCash):'')+'</small>':
        '<small>'+h(reasons.join(' · '))+'</small>')+'</div>'+
      (!closed&&order.status!=='paused'&&!complete?button('Record actual…','data-ops-confirm',op.id):'');
  });
  const commitments=(order.commitments||[]).map(v=>h(names.person(v.characterId))+' · '+money(v.amount));
  return box(order.name,'<div class="ops-order-meta">'+h([names.recipe(order.request.recipeId)+' × '+order.request.quantity,workStatus(order,[...tasks.values()]),'Priority '+order.priority,marketText(order.market)].join(' · '))+'</div>'+
    '<p class="fx-meta">Approved '+h(time(order.createdAt,zone))+' · Original snapshot '+h(time(order.market.snapshotUtc,zone))+' · Target '+h(order.targetAt?time(order.targetAt,zone):'Unscheduled')+'</p>'+
    '<p>Original cash '+money(order.original.financials.cash)+' · Original estimated profit '+money(order.original.financials.profit)+'</p>'+
    '<p class="fx-meta">Remaining approved spending limit '+money(order.budgetCopper-order.completions.reduce((n,e)=>n+(e.actualCash||0),0))+'</p>'+
    (commitments.length?'<p>Reserved capital · '+commitments.join(' · ')+'</p>':'')+
    '<div class="fx-actions">'+button('Reprice against latest snapshot','data-ops-reprice')+
    (closed?'':button(order.status==='paused'?'Resume order':'Pause order','data-ops-status',order.status==='paused'?'approved':'paused')+button('Cancel order…','data-ops-status','cancelled','text-btn'))+'</div>'+
    priceChanges(order,ctx),link('All orders','orders'))+box('Operations',list(operations));
}
export function completionForm(op,order,ctx){
  const timed=op.type==='craft'&&(op.cooldownSeconds>0||op.cooldownGroup!=null),qty=timed?op.quantity/op.crafts:op.quantity;
  const cash=op.type==='purchase'||(op.type==='craft'&&(order.overheads?.[op.recipeId]??0)>0);
  return '<p>'+h((verbs[op.type]||op.type)+' '+ctx.names.item(op.itemId)+' · '+ctx.names.person(op.characterId))+'</p>'+
    '<p class="fx-meta">Record the units actually completed and any copper spent. Completed steps update this order and its warehouse records.</p><div class="fx-fields">'+
    label(timed?'Actual units from this cooldown use':'Actual units',input('quantity','number',qty,'required min="1" step="1"'))+
    (cash?label('Actual copper spent',input('cash','number','','required min="0" step="1"')):'')+
    label('Completed at ('+ctx.zone+', blank for now)',input('at','datetime-local','',''))+'</div>';
}
