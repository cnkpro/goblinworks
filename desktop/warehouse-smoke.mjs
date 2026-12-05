import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// verifyWindow runs only with a fresh temporary profile and game-folder chooser.
export async function verifyWarehouse(window,home) {
  const {webContents}=window;
  const connected=await webContents.executeJavaScript(`(async()=>{
    const r=await fetch('/api/addon/connect',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({region:'EU',houseId:113,basis:'ask',overheads:{}})});
    if(!r.ok)throw new Error(await r.text());
    return (await (await fetch('/api/factory/sync-status')).json()).installation;
  })()`);
  assert.ok(connected);
  const scope=join(connected,'WTF','Account','Fixture Account','SavedVariables');
  await mkdir(scope,{recursive:true});
  const time=Math.floor(Date.now()/1000);
  await writeFile(join(scope,'Goblinworks.lua'),`GoblinworksAccountData={version=1,characters={["Player-7-Smoke"]={
    guid="Player-7-Smoke",name="Tanner",realm="Example",region="EU",faction="Horde",observedAt=${time},
    professions={Leatherworking={name="Leatherworking",kind="primary",skillLine=165,skill=300,maxSkill=300,
      learned={[19058]=true},observedAt=${time}}},
    inventory={bags={complete=true,observedAt=${time},items={{itemId=8170,quantity=10,binding="unbound"}}}}}}}`);
  await window.loadURL(home+'factory.html#warehouse');
  const result=await webContents.executeJavaScript(`(async()=>{
    const el=id=>document.getElementById(id);
    async function waitFor(probe){
      const until=Date.now()+14000;
      do {const value=probe();if(value)return value;await new Promise(r=>setTimeout(r,40));}while(Date.now()<until);
      throw new Error('Warehouse action did not finish: '+[el('sync-message')?.textContent,el('factory-error')?.textContent,el('workspace')?.textContent?.slice(0,200)].join(' '));
    }
    await waitFor(()=>el('new-stock'));el('open-sync').click();
    await waitFor(()=>el('sync-details').querySelector('dl') && !el('sync-now').disabled);el('sync-now').click();
    const form=await waitFor(()=>document.querySelector('[data-candidate]'));
    form.elements.ruleset.value='PvP';form.requestSubmit();
    await waitFor(()=>!document.querySelector('[data-candidate]') && el('sync-message').textContent.includes('complete'));
    el('sync-close').click();
    const leather=await waitFor(()=>[...document.querySelectorAll('[data-reverse]')].find(e=>e.textContent==='Rugged Leather'));
    leather.click();await waitFor(()=>el('reverse-title'));
    const doc=await (await fetch('/api/factory')).json(), character=doc.characters.find(c=>c.name==='Tanner');
    return {heading:el('reverse-title').textContent,learned:character.recipes['Leatherworking:19058'],
      quantity:doc.inventory.find(i=>i.characterId===character.id && i.itemId===8170)?.quantity};
  })()`);
  assert.match(result.heading,/Rugged Leather/);
  assert.equal(result.learned,'learned');assert.equal(result.quantity,10);
}
