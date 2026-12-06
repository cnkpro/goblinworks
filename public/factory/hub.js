import {profileStorage} from '../platform.js';
import {operationsWorkspace,operationsOverview} from './operations/workspace.js';
import {setupSync} from './sync-ui.js';
import {warehouseWorkspace} from './warehouse-ui.js';
import {dashboard} from './dashboard.js';
import {factoryClient as client} from './client.js';
import {characterEditor} from './characters.js';
import {recipeDirectory} from './knowledge.js';
import {paintOpportunities} from './opportunities.js';
import {createMarketFeed} from '../live.js';
import {icon} from '../icons.js';
import {utc} from '../provenance.js';
import {escape,options,marketText,characterText,professionText,sorted} from './view.js';

const $=id=>document.getElementById(id);
const workspace=$('workspace');
const operationsState={},warehouseState={},recipeViews=new Map();
let warehousePanel=null,lastRevision=null,refreshTimer,lastMarketMinute=null;
setupSync(client);
const sections=['overview','characters','recipes','opportunities','warehouse','operations'];
const section=()=>{const name=location.hash.slice(1).split(/[/?]/)[0];return sections.includes(name)?name:'overview';};
for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=icon(el.dataset.icon);
let selectedId,house,basis,marketState={catalog:null,markets:[],status:null};
try {
  selectedId=profileStorage.getItem('goblinworks:factory-character');
  const pref=JSON.parse(profileStorage.getItem('goblinworks:preferences'));
  basis=pref?.basis==='ask'?'ask':'recent';
} catch {basis='recent';}
let ready=false, editingRecipes=false, showArchived=false;
const active=()=>client.data.characters.filter(c=>!c.archived);
const selected=()=>active().find(c=>c.id===selectedId)||active()[0];
const message=text=>{$('factory-message').textContent=text;};
function showError(text='') {$('factory-error').textContent=text;$('factory-error').hidden=!text;}
function selectCharacter(c) {
  selectedId=c?.id;
  try {if(selectedId)profileStorage.setItem('goblinworks:factory-character',selectedId);}catch {}
  if(house!=='Blackwater')house=c?.faction;
}
function confirm(title,text,action) {
  const box=$('confirm-dialog');
  $('confirm-title').textContent=title;$('confirm-text').textContent=text;$('confirm-yes').textContent=action;
  return new Promise(resolve=>{
    box.returnValue='';
    box.addEventListener('close',()=>resolve(box.returnValue==='yes'),{once:true});
    $('confirm-no').onclick=()=>box.close('cancel');$('confirm-yes').onclick=()=>box.close('yes');
    box.showModal();
  });
}
async function change(action,payload,expectedRevision) {
  showError();
  try{return await client.change(action,payload,expectedRevision);}catch(e){
    if(expectedRevision!==undefined&&expectedRevision!==client.data.revision)
      e=new Error('The local factory changed while this form was open. Close and reopen the editor to review current values.');
    showError(e.message);throw e;
  }
}
let profileRevision;
const editor=characterEditor($('profile-dialog'),async character=>{
  const before=new Set(client.data.characters.map(c=>c.id));
  const next=await change('saveCharacter',{character},profileRevision);
  const c=next.characters.find(x=>character.id?x.id===character.id:!before.has(x.id));
  if(c&&!c.archived)selectCharacter(c);
  render();message('Character saved.');
});
function openEditor(c) {profileRevision=client.data.revision;editor.open(c,sorted((marketState.catalog?.recipes||[]).map(r=>r.profession)));}
const action=(text,attribute,cls='subtle-btn')=>'<button class="'+cls+'" '+attribute+'>'+text+'</button>';
const characterPicker=c=>'<label class="fx-label">Character<select id="choose-character">'+
  options(active().map(item=>[item.id,characterText(item)]),c.id)+'</select></label>';
function profile(c) {
  const learned=Object.values(c.recipes).filter(s=>s==='learned').length;
  return '<article class="fx-card"><div class="fx-row"><h3>'+escape(c.name)+'</h3>'+
    (c.archived?'<span class="counter">Archived</span>':'')+'</div><p class="fx-meta">'+escape([c.account,marketText(c)].join(' · '))+'</p>'+
    '<p>'+escape([c.level?'Level '+c.level:'',c.race,c.className,...c.roles].filter(Boolean).join(' · '))+'</p>'+
    '<p class="fx-progress">'+escape(c.professions.map(professionText).join(' · ')||'No professions recorded')+'</p>'+
    '<p class="fx-meta">'+learned+' learned recipes · '+(c.lastSync?'Last sync '+escape(utc(c.lastSync)):'No game sync recorded')+'</p>'+
    '<div class="fx-actions">'+(c.archived?'':action('Recipes','data-go="recipes" data-id="'+escape(c.id)+'"')+action('Opportunities','data-go="opportunities" data-id="'+escape(c.id)+'"'))+
    action('Edit','data-edit="'+escape(c.id)+'"','text-btn')+action(c.archived?'Unarchive':'Archive','data-archive="'+escape(c.id)+'"','text-btn')+
    (c.archived?action('Delete…','data-delete="'+escape(c.id)+'"','text-btn fx-danger'):'')+'</div></article>';
}
function roster(all) {
  const people=all?client.data.characters.filter(c=>!c.archived||showArchived):active();
  return '<section class="fx-box"><div class="fx-head"><div><h2>'+ (all?'Characters':'Character roster') +'</h2>'+
    (!people.length?'<p>Add your first character and record their professions.</p>':'')+'</div><div class="fx-actions">'+
    (all?'<label class="fx-check"><input id="include-archived" type="checkbox"'+(showArchived?' checked':'')+'> Include archived</label>':'')+
    action('Add character','data-add','fx-primary')+'</div></div>'+
    (people.length?'<div class="fx-grid">'+people.map(profile).join('')+'</div>':'')+'</section>';
}
function operationSummary(){return operationsOverview(client.data,marketState.catalog);}
function overview(){
  return '<div id="factory-dashboard">'+operationSummary()+dashboard(client.data,marketState.catalog,marketState,basis)+'</div>'+roster(false);
}
function content(title,c) {
  return '<section class="fx-box"><div class="fx-head"><h2>'+title+'</h2>'+(c?characterPicker(c):'')+'</div>'+
    (c?'<div id="factory-content"></div>':'<p class="fx-empty">Add an active character to use this workspace.</p>'+action('Add character','data-add','fx-primary'))+'</section>';
}
function marketScope(){
  if(['warehouse','overview','operations'].includes(section()))return {region:'*',ruleset:'*',house:'*'};
  const c=selected();
  if(!c) return {region:'EU',ruleset:'PvP',house:'Alliance'};
  if(house!=='Blackwater')house=c.faction;
  return {region:c.region,ruleset:c.ruleset,house};
}
function marketPanel(){
  const c=selected(),host=$('factory-content');
  if(!host||!c||section()!=='opportunities')return;
  const scope=marketScope(),market=marketState.markets.find(m=>m.region===scope.region&&m.ruleset===scope.ruleset&&m.house===scope.house);
  const pending=market&&marketState.status?.markets?.find(m=>m.region===market.region&&m.house_id===market.house_id)?.pending;
  const viewKey=JSON.stringify([c.id,client.data.revision,marketState.catalog?.build,market?.revision,market?.snapshot_utc,
    pending,marketState.error,house,basis,Math.floor(Date.now()/60_000)]);
  if(host.dataset.viewKey===viewKey)return;
  host.dataset.viewKey=viewKey;
  const openSections=[...host.querySelectorAll('details')].map(e=>e.open);
  paintOpportunities(host,{character:c,catalog:marketState.catalog,market,pending,feedError:marketState.error,house,basis,
    updateMarket(nextHouse,nextBasis){house=nextHouse;basis=nextBasis;feed.setScope(marketScope());marketPanel();}});
  host.querySelectorAll('details').forEach((el,i)=>{el.open=!!openSections[i];});
}
const feed=createMarketFeed({
  onUpdate(next){
    const prior=marketState;
    const hadCatalog=Boolean(prior.catalog);marketState=next;
    const currentMinute=Math.floor(Date.now()/60_000);
    const changed=currentMinute!==lastMarketMinute || prior.catalog!==next.catalog || prior.markets.length!==next.markets.length ||
      next.markets.some((m,i)=>m!==prior.markets[i]) || prior.status?.checked_at!==next.status?.checked_at ||
      prior.error!==next.error || prior.status?.markets?.some((m,i)=>m.pending!==next.status?.markets?.[i]?.pending);
    lastMarketMinute=currentMinute;
    if(section()==='warehouse'&&ready&&changed){if(!hadCatalog&&next.catalog)render();else warehousePanel?.update(next);return;}
    if(section()==='overview'&&ready&&changed&&$('factory-dashboard')){
      const panel=$('factory-dashboard'),expanded=[...panel.querySelectorAll('details')].map(e=>e.open);
      panel.innerHTML=operationSummary()+dashboard(client.data,next.catalog,next,basis);panel.querySelectorAll('details').forEach((el,i)=>{el.open=!!expanded[i];});return;
    }
    if(section()==='operations'&&ready&&changed&&!document.querySelector('dialog[open]')&&!workspace.querySelector('[data-ops-dirty]')&&!workspace.querySelector('[data-ops-settings], [data-ops-risk], [data-ops-approve]')?.contains(document.activeElement)){render();return;}
    if(section()==='opportunities')marketPanel();
    else if(!hadCatalog&&next.catalog&&section()==='recipes'&&ready)render();
  }
});
function render(){
  if(!ready)return;
  const current=section(), c=selected();
  lastRevision=client.data.revision;
  warehousePanel=null;workspace.onclick=null;
  $('recovery-status').hidden=!client.recoveredAt;
  if(client.recoveredAt)$('recovery-status').textContent='Goblinworks recovered this profile from its local backup on '+utc(client.recoveredAt)+'.';
  document.querySelectorAll('.factory-nav a').forEach(a=>{if(a.hash==='#'+current)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  feed.setScope(marketScope());
  if(current==='overview'){workspace.innerHTML=overview();return;}
  if(current==='operations'){
    operationsWorkspace(workspace,{doc:client.data,catalog:marketState.catalog,feed:marketState,state:operationsState,selected:c,change,confirm,notify:message,render});return;
  }
  if(current==='characters'){workspace.innerHTML=roster(true);return;}
  if(current==='warehouse'){
    warehousePanel=warehouseWorkspace(workspace,{doc:client.data,catalog:marketState.catalog,feed:marketState,state:warehouseState,
      selectedId:c?.id,change,confirm,notify:message});return;
  }
  workspace.innerHTML=content(current==='recipes'?'Known recipes':'Manufacturing opportunities',c);
  if(!c)return;
  $('choose-character').onchange=e=>{selectCharacter(client.data.characters.find(c=>c.id===e.target.value));message('');render();};
  if(current==='opportunities'){marketPanel();return;}
  if(!marketState.catalog){$('factory-content').textContent=marketState.error||'Loading manufacturing catalog…';return;}
  if(!recipeViews.has(c.id))recipeViews.set(c.id,{});
  recipeDirectory($('factory-content'),c,marketState.catalog,async(recipeIds,state)=>{
    editingRecipes=true;
    try{const data=await change('setOwnership',{id:c.id,recipeIds,state});lastRevision=data.revision;message('Recipe ownership saved.');return data;}
    catch(e){render();throw e;}finally{editingRecipes=false;}
  },confirm,recipeViews.get(c.id));
}
workspace.addEventListener('change',e=>{if(e.target.id==='include-archived'){showArchived=e.target.checked;render();}});
workspace.addEventListener('click',async e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  const {edit,archive,id,go}=btn.dataset, remove=btn.dataset.delete;
  const c=client.data.characters.find(v=>v.id===(edit||archive||remove||id));
  if(btn.hasAttribute('data-add')){openEditor(null);return;}
  if(edit&&c){openEditor(c);return;}
  if(go&&c){selectCharacter(c);location.hash=go;return;}
  try{
    if(archive&&c){
      if(!c.archived && !await confirm('Archive '+c.name+'?', 'This keeps the profile and its recipes and removes the character from active factory work.','Archive character'))return;
      await change('archiveCharacter',{id:c.id,archived:!c.archived});message(c.archived?'Character restored.':'Character archived.');
    }
    if(remove&&c&&await confirm('Delete '+c.name+'?','This permanently removes the character and their factory records. Export the profile first if you need a separate copy.','Delete character')){
      await change('deleteCharacter',{id:c.id});message('Character deleted.');
    }
  }catch(e){showError(e.message);}
});
window.addEventListener('hashchange',()=>{message('');render();});
$('manage-data').onclick=()=>{$('data-error').textContent='';$('data-dialog').showModal();};
$('data-close').onclick=()=>$('data-dialog').close();
$('export-file').onclick=async()=>{
  try{
    const documentData=await client.load();
    const url=URL.createObjectURL(new Blob([JSON.stringify(documentData)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='goblinworks-factory-'+new Date().toISOString().slice(0,10)+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),30_000);
  }catch(e){$('data-error').textContent=e.message;}
};
$('import-file').onclick=()=>$('factory-file').click();
$('factory-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{
    if(file.size>16*1024*1024)throw new Error('Choose a factory JSON file of 16 MB or smaller.');
    const data=JSON.parse(await file.text());
    if(!await confirm('Replace the local factory?',file.name+' will replace this computer’s factory records. The current profile becomes the previous local backup.','Import profile'))return;
    await client.restore(data);$('data-dialog').close();message('Factory profile imported.');
  }catch(e){$('data-error').textContent=e.message;}
};
$('restore-backup').onclick=async()=>{
  if(!await confirm('Restore the previous factory?','Replace the current factory records with the previous local backup.','Restore backup'))return;
  try{await client.restoreBackup();$('data-dialog').close();message('Previous local backup restored.');}
  catch(e){$('data-error').textContent=e.message;}
};
client.subscribe(doc=>{
  if(editingRecipes||doc.revision===lastRevision||section()==='operations'&&workspace.querySelector('[data-ops-dirty]'))return;
  const field=document.activeElement;
  const focused=workspace.contains(field)?field.id:null;
  const cursor=focused&&field.type==='search'?[field.selectionStart,field.selectionEnd]:null;
  render();
  if(focused&&$(focused)){
    $(focused).focus({preventScroll:true});
    if(cursor)$(focused).setSelectionRange(...cursor);
  }
});
function checkFactory(){
  if(document.hidden||document.querySelector('dialog[open]')||editingRecipes||!ready)return;
  client.refresh().catch(error=>showError(error.message));
  const view=location.hash.slice(1).split(/[/?]/)[1]||'today';
  if(section()==='operations'&&['today','upcoming','timeline','cooldowns'].includes(view)&&operationsState.lastMinute!==Math.floor(Date.now()/60_000)&&
    !workspace.querySelector('[data-ops-dirty]')&&!workspace.contains(document.activeElement?.closest('input,select,button'))){
    render();
  }
}
document.addEventListener('visibilitychange',checkFactory);
window.addEventListener('focus',checkFactory);
async function start(){
  try{await client.load();showError();}
  catch(e){showError(e.message);workspace.innerHTML=action('Retry loading factory data','id="factory-retry"');$('factory-retry').onclick=start;return;}
  ready=true;render();feed.start();clearInterval(refreshTimer);refreshTimer=setInterval(checkFactory,15_000);
}
start();
window.addEventListener('pagehide',()=>{feed.stop();clearInterval(refreshTimer);});
window.addEventListener('pageshow',e=>{if(e.persisted){client.load().catch(error=>showError(error.message));feed.start();clearInterval(refreshTimer);refreshTimer=setInterval(checkFactory,15_000);}});
