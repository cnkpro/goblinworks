import {escape as h,options} from '../view.js';
import {coins} from '../../detail.js';
import {auctionHouses,characterLabel} from '../eligibility.js';
import {basisLabel} from '../../provenance.js';

export const panels=[['today','Today'],['upcoming','Upcoming'],['timeline','Timeline'],['orders','Orders'],['cooldowns','Cooldowns'],['suggestions','Recommendations'],['availability','Play windows']];
export const verbs={craft:'Make',purchase:'Purchase',transfer:'Transfer',list:'List manually',gather:'Gather',wait:'Verify supply'};
export const objectives=[['profit','Highest estimated profit'],['spending','Lowest additional spending'],['stock','Process existing inventory'],['cooldown','Prioritize available cooldowns'],['hour','Profit per active hour']];
export const money=n=>Number.isSafeInteger(n)?coins(n):'<span class="fx-meta">Unknown</span>';
export const heading=(title,body='')=>'<div class="fx-head"><h2>'+h(title)+'</h2>'+body+'</div>';
export const box=(title,body,aside='')=>'<section class="fx-box">'+heading(title,aside)+body+'</section>';
export const button=(label,attr,value='',cls='subtle-btn')=>'<button type="button" class="'+cls+'" '+attr+'="'+h(value)+'">'+h(label)+'</button>';
export const label=(title,control)=>'<label class="fx-label">'+h(title)+control+'</label>';
export const input=(key,type,value,attrs='')=>'<input name="'+key+'" type="'+type+'" value="'+h(value)+'" '+attrs+'>';
export const select=(key,choices,value)=>'<select name="'+key+'">'+options(choices,value)+'</select>';
export const empty=msg=>'<p class="fx-empty">'+h(msg)+'</p>';
export const list=rows=>'<ul class="fx-rows">'+rows.map(s=>'<li class="fx-row">'+s+'</li>').join('')+'</ul>';
export const info=(title,note='')=>'<div><strong>'+h(title)+'</strong>'+(note?'<small>'+h(note)+'</small>':'')+'</div>';
export const url=(panel='today',params={})=>'#operations/'+panel+(Object.keys(params).length?'?'+new URLSearchParams(params):'');
export const link=(title,panel,params={})=>'<a class="fx-link" href="'+h(url(panel,params))+'">'+h(title)+'</a>';
export const marketText=m=>m?[m.region,...(auctionHouses.get(m.houseId??m.house_id)||[]),basisLabel(m.basis)].join(' · '):'Unspecified market';
export const time=(stamp,zone,onlyDay=false)=>{
  const t=new Date(stamp);
  if(stamp==null||!Number.isFinite(t.getTime()))return 'Unknown';
  return new Intl.DateTimeFormat('en-GB',{timeZone:zone,dateStyle:'medium',...(onlyDay?{}:{timeStyle:'short'})}).format(t);
};
export function localValue(stamp,zone){
  const values=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(stamp)).map(p=>[p.type,p.value]));
  return values.year+'-'+values.month+'-'+values.day+'T'+values.hour+':'+values.minute;
}
// Match a wall-clock minute to a UTC instant. A skipped or repeated DST minute
// needs another player-entered time to avoid storing the wrong occurrence.
export function localInstant(value,zone){
  if(!value)return null;
  const seed=Date.parse(value+'Z'),possibilities=[];
  const minutes=60_000;
  for(let offset=-14*60;offset<=14*60;offset+=15){
    const stamp=seed-offset*minutes;
    if(localValue(stamp,zone)===value)possibilities.push(stamp);
  }
  if(possibilities.length!==1)throw new Error('Choose a different minute. This local time is skipped or repeated by the timezone change.');
  return new Date(possibilities[0]).toISOString();
}
export function actualCompletion(data,zone){
  const values={actualQuantity:Number(data.get('quantity'))};
  // The main process stamps "now" inside the same transaction that checks it.
  if(data.get('at'))values.at=localInstant(data.get('at'),zone);
  if(data.has('cash'))values.actualCash=Number(data.get('cash'));
  return values;
}
export function lookup(doc,catalog){
  const people=new Map(doc.characters.map(c=>[c.id,characterLabel(c)]));
  const recipes=new Map([...(catalog?.recipes||[]),...(catalog?.actions||[])].map(r=>[r.id,r]));
  return {person:id=>people.get(id)||(id?'Archived character':'Unassigned'),item:id=>catalog?.items?.[id]?.name||'Item '+id,recipe:id=>recipes.get(id)?.name||id,recipes};
}
export function route(){
  const [path,search='']=location.hash.slice(1).split('?');
  const panel=path.split('/')[1];
  return {panel:panels.some(([k])=>k===panel)?panel:'today',params:new URLSearchParams(search)};
}
