import {latestCooldowns} from './resources.js';
import {escape as h} from '../view.js';
import {playWindows as scheduledWindows} from './play-windows.js';
import {box,list,empty,info,link,label,input,button,time,verbs} from './display.js';

const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const short=dayNames.map(s=>s.slice(0,3));
export function playWindows(settings){
  const windows=settings.windows||[],dates=settings.unavailableDates||[],taskMinutes=settings.taskMinutes||{};
  return box('Gameplay availability','<form data-ops-settings><div class="fx-controls">'+
    label('Timezone',input('timeZone','text',settings.timeZone||'UTC','required list="ops-zones"'))+
    '<datalist id="ops-zones">'+(Intl.supportedValuesOf?.('timeZone')||['UTC']).map(v=>'<option>'+h(v)+'</option>').join('')+'</datalist>'+
    label('Maximum session (minutes, 0 for no limit)',input('maxSessionMinutes','number',settings.maxSessionMinutes??0,'min="0" max="1440" required'))+'</div>'+
    '<h3>Weekly windows</h3><div data-windows>'+windows.map(windowFields).join('')+'</div>'+
    button('Add play window','data-window-add')+
    '<p class="fx-meta">Times use the timezone above. An end before the start continues into the next day. An empty weekly schedule allows any day.</p>'+
    label('Unavailable dates (YYYY-MM-DD, separated by commas)',input('unavailableDates','text',dates.join(', '),'placeholder="2026-12-24, 2026-12-25"'))+
    '<h3>Task estimates</h3><p class="fx-meta">Leave an estimate blank when the duration is unknown.</p><div class="fx-controls">'+
    ['purchase','transfer','list','gather'].map(k=>label(verbs[k]+' (minutes)',input(k,'number',taskMinutes[k]??'','min="0" max="1440"'))).join('')+
    label('Transfer delivery delay (minutes)',input('transferDelayMinutes','number',settings.transferDelayMinutes??'','min="0" max="10080"'))+
    '</div><button class="fx-primary" type="submit">Save availability</button> '+button('Reset form','data-ops-reset','','text-btn')+'</form>');
}
export function windowFields(w={days:[1,2,3,4,5],start:'18:00',end:'23:00'}){
  return '<fieldset class="ops-window" data-window><legend>Play window</legend><div class="fx-controls">'+short.map((d,i)=>
    '<label class="fx-check"><input aria-label="'+dayNames[i]+'" type="checkbox" name="day" value="'+i+'" '+(w.days.includes(i)?'checked':'')+'>'+d+'</label>').join('')+'</div><div class="fx-controls">'+
    label('Start',input('start','time',w.start,'required'))+label('End',input('end','time',w.end==='24:00'?'00:00':w.end,'required'))+button('Remove window','data-window-remove')+'</div></fieldset>';
}
export function parseWindows(form,old){
  const val=k=>form.elements.namedItem(k).value.trim(),optional=k=>val(k)===''?null:Number(val(k));
  const timeZone=val('timeZone');new Intl.DateTimeFormat('en',{timeZone});
  const windows=[...form.querySelectorAll('[data-window]')].map(w=>{
    const days=[...w.querySelectorAll('[name=day]:checked')].map(x=>Number(x.value));
    if(!days.length)throw new Error('Select at least one weekday for each play window.');
    const start=w.querySelector('[name=start]').value,entered=w.querySelector('[name=end]').value,end=entered==='00:00'?'24:00':entered;
    if(end===start)throw new Error('Choose a different start and end for each window.');
    return {days,start,end};
  });
  const taskMinutes={};
  for(const key of ['purchase','transfer','list','gather']){const n=optional(key);if(n!==null)taskMinutes[key]=n;}
  return {...old,timeZone,windows,unavailableDates:[...new Set(val('unavailableDates').split(/[,\s]+/).filter(Boolean))],maxSessionMinutes:Number(val('maxSessionMinutes')),taskMinutes,transferDelayMinutes:optional('transferDelayMinutes')};
}
function taskTitle(task,ctx){
  if(task.type==='transfer')return 'Send '+ctx.names.item(task.itemId)+' × '+task.quantity+' to '+ctx.names.person(task.characterId);
  return (verbs[task.type]||task.type)+' '+ctx.names.item(task.itemId)+' × '+task.quantity;
}
function taskInfo(task,ctx){
  const order=ctx.doc.orders.find(o=>o.id===task.orderId);
  const scope={order:task.orderId},start=task.earliestStart?time(task.earliestStart,ctx.zone):'Unscheduled',end=task.estimatedEnd?time(task.estimatedEnd,ctx.zone):'Unknown';
  return '<div><strong>'+h(taskTitle(task,ctx))+'</strong><small>'+h([ctx.names.person(task.type==='transfer'?task.fromCharacterId:task.characterId),task.status,task.classification].filter(Boolean).join(' · '))+'</small><small>'+h(start)+' → '+h(end)+'</small>'+
    (task.reasons?.length?'<small>'+h(task.reasons.join(' · '))+'</small>':'')+link(order?.name||'View order','orders',scope)+'</div>';
}
export function calendar(panel,ctx){
  const {schedule,zone}=ctx,pending=schedule.tasks.filter(t=>t.status!=='done');
  const now=Date.now(),releaseRows=latestCooldowns(ctx.doc.cooldownRecords).filter(r=>Date.parse(r.nextAvailableAt)>now)
    .sort((a,b)=>a.nextAvailableAt.localeCompare(b.nextAvailableAt));
  const orderByTime=(a,b)=>(Date.parse(a.earliestStart)||Infinity)-(Date.parse(b.earliestStart)||Infinity);
  const today=time(Date.now(),zone,true);
  const groups=panel==='today'?[
    ['Ready now',pending.filter(t=>t.status==='ready')],
    ['Later today',pending.filter(t=>t.status==='upcoming'&&time(t.earliestStart,zone,true)===today).sort(orderByTime)],
    ['Blocked',pending.filter(t=>t.status==='blocked')]
  ]:panel==='upcoming'?[
    ['Upcoming work',pending.filter(t=>t.status==='upcoming').sort(orderByTime)],
    ['Without a scheduled start',pending.filter(t=>!t.earliestStart)]
  ]:Object.entries(Object.groupBy([...pending].sort(orderByTime),t=>t.earliestStart?time(t.earliestStart,zone,true):'Unscheduled'));
  const ready=pending.filter(t=>t.status==='ready'),people=Object.entries(Object.groupBy(ready,t=>(t.type==='transfer'?t.fromCharacterId:t.characterId)||''));
  const check=people.map(([id,rows])=>ctx.names.person(id)+'\n'+rows.map(t=>'[ ] '+taskTitle(t,ctx)).join('\n')).join('\n\n');
  return box(panel==='today'?'Today’s tasks':panel==='upcoming'?'Upcoming production':'Production timeline','<p class="fx-meta">'+h(today+' · '+zone)+'</p>'+
    (groups.length?groups.map(([name,tasks])=>'<h3>'+h(name)+' ('+tasks.length+')</h3>'+(tasks.length?list(tasks.map(t=>taskInfo(t,ctx))):empty('No tasks in this group.'))).join(''):empty('Approve an order to see its schedule.')))+
    (panel==='upcoming'&&releaseRows.length?box('Upcoming cooldown releases',list(releaseRows.map(r=>info(ctx.names.recipe(r.recipeId),ctx.names.person(r.characterId)+' · '+time(r.nextAvailableAt,zone))))):'')+
    (panel==='timeline'&&ctx.doc.operationsSettings?.windows?.length?box('Next play windows',list(scheduledWindows(ctx.doc.operationsSettings,now,7).slice(0,20).map(([a,b])=>info(time(a,zone),time(b,zone))))):'')+
    (panel==='today'?box('Session checklist',check?'<pre class="ops-checklist">'+h(check)+'</pre>'+button('Copy checklist','data-ops-copy'):empty('Ready tasks will appear here, grouped by character.')):'');
}
