import {escape, options, sorted} from './view.js';

const roles = ['Main','Gatherer','Manufacturer','Banker','Specialist'];
const professions = ['Alchemy','Blacksmithing','Cooking','Enchanting','Engineering','First Aid','Fishing','Herbalism','Leatherworking','Mining','Skinning','Tailoring'];
const secondary = new Set(['Cooking','Fishing','First Aid']);
const field = (label,name,value,attrs='') => '<label>'+label+'<input name="'+name+'" value="'+escape(value)+'" '+attrs+'></label>';
const select = (label,name,values,value) => '<label>'+label+'<select name="'+name+'">'+options(values,value)+'</select></label>';
const area = (label,name,value,hint) => '<label>'+label+'<textarea name="'+name+'" rows="2">'+escape(value)+'</textarea><span class="fx-field-note">'+hint+'</span></label>';
const nullableNumber = text => text.trim()===''?null:Number(text);

function pairs(text, convert) {
  const values = Object.create(null);
  for (const raw of text.split('\n').map(s=>s.trim()).filter(Boolean)) {
    const divider=raw.lastIndexOf('=');
    if (divider<1) throw new Error('Use one name = value entry per line.');
    const key=raw.slice(0,divider).trim(), value=raw.slice(divider+1).trim();
    if (!key || Object.hasOwn(values,key)) throw new Error('Each entry needs a unique name.');
    values[key]=value==='?'?null:convert(value);
  }
  return values;
}
const pairText = object => Object.entries(object || {}).map(([k,v])=>k+' = '+(v ?? '?')).join('\n');
const list = text => [...new Set(text.split('\n').map(s=>s.trim()).filter(Boolean))];

export function characterEditor(dialog, save) {
  let existing=null;
  function professionRow(p={},catalogNames=[]) {
    const choices=sorted([...professions,...catalogNames,...(p.name?[p.name]:[])]);
    return '<div class="fx-prof">'+select('Profession','profName',[['','Choose…'],...choices],p.name||'')+
      select('Type','profKind',[['primary','Primary'],['secondary','Secondary']],p.kind||'primary')+
      field('Current skill','skill',p.skill,'type="number" step="1" min="0"')+
      field('Maximum skill','maxSkill',p.maxSkill,'type="number" step="1" min="0"')+
      field('Specialization','specialization',p.specialization,'maxlength="100"')+
      '<button class="text-btn" type="button" data-remove aria-label="Remove profession">Remove</button></div>';
  }
  function open(character=null,catalogNames=[]) {
    existing=character;
    const c=character||{};
    dialog.innerHTML='<div class="method-body"><button type="button" class="dialog-close" aria-label="Close character editor">×</button><h2 id="profile-title">'+(character?'Edit character':'Add character')+'</h2><form class="fx-form">'+
      '<fieldset><legend>Character identity</legend><div class="fx-fields">'+
      field('Name','name',c.name,'required maxlength="100" autocomplete="off"')+
      field('Account label','account',c.account??'Default','required maxlength="100"')+
      field('Realm','realm',c.realm,'required maxlength="100"')+
      select('Region','region',['EU','NA'],c.region||'EU')+
      select('Ruleset','ruleset',['PvP','PvE','RP','RP-PvP'],c.ruleset||'PvP')+
      select('Faction','faction',['Alliance','Horde'],c.faction||'Alliance')+
      field('Race','race',c.race,'maxlength="100"')+field('Class','className',c.className,'maxlength="100"')+
      field('Character level','level',c.level,'type="number" min="1" step="1"')+field('Gold balance (copper)','goldCopper',c.goldCopper,'type="number" min="0" max="9007199254740991" step="1"')+
      '</div></fieldset><fieldset><legend>Roles</legend><div class="fx-checks">'+[...new Set([...roles,...c.roles||[]])].map(role=>'<label class="fx-check"><input type="checkbox" name="role" value="'+escape(role)+'"'+(c.roles?.includes(role)?' checked':'')+'>'+escape(role)+'</label>').join('')+
      '</div></fieldset><fieldset><legend>Professions</legend><div id="profession-entries">'+(c.professions||[]).map(p=>professionRow(p,catalogNames)).join('')+'</div><button id="add-profession" type="button" class="subtle-btn">Add profession</button></fieldset>'+
      '<details><summary>Tools, stations and progression</summary><p class="fx-hint">Use the names shown in recipe requirements.</p><div class="fx-fields">'+
      area('Known crafting tools','tools',c.tools?.join('\n'),'One tool or tool category per line.')+
      area('Available crafting stations','stations',c.stations?.join('\n'),'One station per line.')+
      area('Legacy profession perks','perks',c.perks?.join('\n'),'One perk per line.')+
      area('Reputation standings','reputations',pairText(c.reputations),'One faction = rank per line. Use 1 for Hated through 8 for Exalted, or ? for unknown.')+
      area('Cooldown end times','cooldowns',pairText(c.cooldowns),'One recipe ID or group:ID = UTC end time per line. Use an ISO timestamp ending in Z.')+
      '</div></details><p role="alert" class="fx-error" id="form-error"></p><div class="fx-actions"><button type="submit" class="fx-primary">Save character</button><button type="button" class="subtle-btn" data-cancel>Cancel</button></div></form></div>';
    const form=dialog.querySelector('form');
    dialog.querySelector('.dialog-close').onclick=dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    const entries=form.querySelector('#profession-entries');
    form.querySelector('#add-profession').onclick=()=>{entries.insertAdjacentHTML('beforeend',professionRow({},catalogNames));entries.lastElementChild.querySelector('select').focus();};
    entries.onclick=e=>{if(e.target.hasAttribute('data-remove'))e.target.closest('.fx-prof').remove();};
    entries.onchange=e=>{if(e.target.name==='profName')e.target.closest('.fx-prof').querySelector('[name=profKind]').value=secondary.has(e.target.value)?'secondary':'primary';};
    form.onsubmit=async e=>{
      e.preventDefault();
      const error=form.querySelector('#form-error'), button=form.querySelector('[type=submit]');
      try {
        error.textContent='';
        const data=new FormData(form), get=k=>String(data.get(k)??'').trim();
        const next=Object.fromEntries(['name','account','realm','region','ruleset','faction','race','className'].map(k=>[k,get(k)||null]));
        next.roles=data.getAll('role');
        for (const key of ['level','goldCopper']) next[key]=nullableNumber(get(key));
        for (const key of ['perks','tools','stations']) next[key]=list(get(key));
        next.reputations=pairs(get('reputations'),value=>{
          if(!/^[0-8]$/.test(value))throw new Error('Enter a reputation rank from 0 to 8, or ?.');
          return Number(value);
        });
        next.cooldowns=pairs(get('cooldowns'),value=>{
          if(!/^\d{4}-\d\d-\d\dT.*Z$/.test(value)||!Number.isFinite(Date.parse(value)))throw new Error('Enter each cooldown as a UTC date and time ending in Z.');
          return new Date(value).toISOString();
        });
        next.professions=[...entries.children].map(row=>{
          const val=name=>row.querySelector('[name='+name+']').value.trim();
          if(!val('profName'))throw new Error('Choose a profession for each row or remove the empty row.');
          return {name:val('profName'),kind:val('profKind'),skill:nullableNumber(val('skill')),
            maxSkill:nullableNumber(val('maxSkill')),specialization:val('specialization')||null};
        });
        // Blank fields on a new profile remain available for the first game observation.
        const patch=Object.fromEntries(Object.entries(next).filter(([key,value])=>existing
          ? JSON.stringify(existing[key])!==JSON.stringify(value)
          : value!==null && (typeof value!=='object' || Object.keys(value).length>0)));
        if(!existing||Object.keys(patch).length) {
          button.disabled=true;
          await save(existing?{id:existing.id,...patch}:patch);
        }
        dialog.close();
      } catch(e) {error.textContent=e.message;} finally {button.disabled=false;}
    };
    dialog.showModal();
    form.elements.name.focus();
  }
  return {open};
}
