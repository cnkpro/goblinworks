import {escape, options, characterText} from './view.js';
import {utc} from '../provenance.js';

export function setupSync(client) {
  const $=id=>document.getElementById(id);
  if(document.documentElement.dataset.platform==='web'){
    $('open-sync').hidden=true;
    $('data-dialog').querySelector('#data-title + p').textContent='Your factory is saved in this browser on this device. Export the JSON file to back it up or move it between the web and desktop apps. The desktop app can sync your characters directly from WoW.';
    return;
  }
  const dialog=$('sync-dialog'),host=$('sync-details');
  let timer,busy=false,sequence=0,previous='';
  function draw(status) {
    // Keep an in-progress market choice when status changes during a background check.
    const choices=new Map([...host.querySelectorAll('[data-candidate]')].map(form=>[form.dataset.candidate,[...form.querySelectorAll('select')].map(el=>[el.name,el.value])]));
    const lines=[
      ['Installation',status.connected?status.installation||'Connected':'No game folder connected'],
      ['Last successful import',utc(status.lastSuccessfulImport)||'No saved observations imported'],
      ['Characters discovered',status.charactersDiscovered],['Profession records imported',status.professionsImported],
      ['Known recipes imported',status.recipesImported],['Inventory records imported',status.inventoryImported]
    ];
    host.innerHTML='<dl class="fx-dl">'+lines.map(([k,v])=>'<dt>'+k+'</dt><dd>'+escape(v??'Unknown')+'</dd>').join('')+'</dl>'+
      (!status.connected?'<p>Open <a href="index.html">Market explorer → WoW addon</a> to connect a game folder. You can also enter characters and warehouse stock manually.</p>':'')+
      (status.warnings||[]).map(s=>'<p class="fx-error">'+escape(s)+'</p>').join('')+
      (status.candidates?.length?'<h3>Match saved characters</h3><p>Choose the observed character’s market before importing their data.</p>':'')+
      (status.candidates||[]).map(c=>{
        const profiles=client.data.characters.filter(p=>!p.archived&&p.name.toLowerCase()===c.name.toLowerCase()&&p.realm.toLowerCase()===c.realm.toLowerCase()&&p.faction===c.faction&&(!c.region||p.region===c.region));
        return '<form class="fx-sync-match" data-candidate="'+escape(c.key)+'"><strong>'+escape([c.name,c.account,c.realm,c.faction].filter(Boolean).join(' · '))+'</strong><div class="fx-fields">'+
          (c.region?'<span>Region · '+escape(c.region)+'</span>':'<label class="fx-label">Region<select name="region" required>'+options([['','Choose region'],'EU','NA'],'')+'</select></label>')+
          '<label class="fx-label">Ruleset<select name="ruleset" required>'+options([['','Choose ruleset'],'PvP','PvE','RP','RP-PvP'],'')+'</select></label>'+
          '<label class="fx-label">Factory profile<select name="characterId">'+options([['','Create or match by identity'],...profiles.map(p=>[p.id,characterText(p)])],'')+'</select></label></div>'+
          '<button class="subtle-btn" type="submit">Import this character</button></form>';
      }).join('');
    for(const form of host.querySelectorAll('[data-candidate]')){
      for(const [key,val] of choices.get(form.dataset.candidate)||[])if(form.elements.namedItem(key))form.elements.namedItem(key).value=val;
      form.onsubmit=event=>{
        event.preventDefault();const settings=Object.fromEntries([...new FormData(form)].filter(([,v])=>v));
        refresh(true,{key:form.dataset.candidate,...settings});
      };
    }
    $('sync-now').disabled=busy||!status.connected;
  }
  async function refresh(importNow=false,options={}) {
    if(!dialog.open||busy)return;
    const ticket=++sequence;
    if(importNow){busy=true;$('sync-now').disabled=true;$('sync-message').textContent='Reading saved character observations…';}
    try {
      const response=await fetch(importNow?'/api/factory/sync':'/api/factory/sync-status',importNow
        ?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(options)}:{cache:'no-store'});
      const status=await response.json();
      if(!response.ok)throw new Error(status.error||'Could not read character sync status.');
      if(ticket!==sequence)return;
      if(importNow || (status.lastSuccessfulImport&&status.lastSuccessfulImport!==client.data.lastSuccessfulImport))await client.load();
      if(importNow)$('sync-message').textContent='Import check complete.';
      const key=JSON.stringify([status,client.data.revision]);
      if(key!==previous||importNow){previous=key;draw(status);}
      $('sync-now').disabled=!status.connected;
    } catch(error) {
      if(ticket===sequence){$('sync-message').textContent=error.message;$('sync-now').disabled=false;}
    } finally {if(importNow)busy=false;}
  }
  $('open-sync').onclick=()=>{previous='';host.textContent='Reading synchronization status…';$('sync-message').textContent='';$('sync-now').disabled=true;dialog.showModal();refresh();timer=setInterval(()=>refresh(),10_000);};
  $('sync-close').onclick=()=>dialog.close();$('sync-now').onclick=()=>refresh(true);
  dialog.addEventListener('close',()=>{clearInterval(timer);sequence++;busy=false;});
}
