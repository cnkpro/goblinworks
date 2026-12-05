import {verifyFactoryPlan} from './factory-plan-smoke.mjs';
import assert from 'node:assert/strict';

// Executed in the sandbox of the packaged release on a disposable userData path.
async function exerciseRoster() {
  const panel = document.querySelector('#workspace');
  async function waitFor(probe) {
    const until = Date.now()+12000;
    do {
      const match = probe();
      if (match) return match;
      await new Promise(resolve=>setTimeout(resolve,35));
    } while (Date.now()<until);
    throw new Error('Factory screen did not finish: '+panel.textContent.slice(0,500));
  }
  document.querySelector('a[href="#characters"]').click();
  const add=await waitFor(()=>[...panel.querySelectorAll('button')].find(b=>/add character/i.test(b.textContent)));
  add.click();
  const form=document.querySelector('#profile-dialog form');
  for (const [name,value] of Object.entries({name:'Thistle', account:'Fixture', realm:'Example', region:'EU', ruleset:'PvP', faction:'Horde', className:'Hunter'})) {
    form.elements[name].value=value;
  }
  for(const name of ['Herbalism','Skinning']) {
    form.querySelector('#add-profession').click();
    const row=form.querySelector('#profession-entries').lastElementChild;
    row.querySelector('[name=profName]').value=name;
    row.querySelector('[name=skill]').value='300';
    row.querySelector('[name=maxSkill]').value='300';
  }
  form.requestSubmit();
  await waitFor(()=>!document.querySelector('#profile-dialog').open && panel.textContent.includes('Thistle'));
  const {factoryClient}=await import('/factory/client.js');
  const hunter=(await factoryClient.load()).characters.find(c=>c.name==='Thistle');
  await factoryClient.change('setOwnership',{id:hunter.id,recipeIds:['Cooking:2538'],state:'not-learned'});
  const exported=structuredClone(factoryClient.data);
  await factoryClient.change('archiveCharacter',{id:hunter.id,archived:true});
  await factoryClient.restore(exported);
  return {skills:hunter.professions.map(p=>p.skill), count:factoryClient.data.characters.length};
}

export async function verifyRoster(window,home) {
  await window.loadURL(home+'factory.html');
  assert.match(await window.webContents.getTitle(),/My Factory/);
  const result=await window.webContents.executeJavaScript('('+exerciseRoster.toString()+')()');
  assert.deepEqual(result,{skills:[300,300],count:1});
  await window.loadURL(home+'factory.html#characters');
  const reloaded=await window.webContents.executeJavaScript("(async()=>{const doc=await (await fetch('/api/factory')).json();return doc.characters[0];})()");
  assert.equal(reloaded.recipes['Cooking:2538'],'not-learned');
  assert.equal(reloaded.archived,false);
  const characterId=await window.webContents.executeJavaScript(`(async()=>{
    const {factoryClient}=await import('/factory/client.js');
    const doc=await factoryClient.change('saveCharacter',{character:{name:'Ember',account:'Fixture',realm:'Example',
      region:'EU',ruleset:'PvP',faction:'Horde',professions:[{name:'Cooking',kind:'secondary',skill:110,maxSkill:150}],
      stations:['Cooking Fire']}});
    const id=doc.characters.find(c=>c.name==='Ember').id;
    await factoryClient.change('setOwnership',{id,recipeIds:['Cooking:4094'],state:'learned'});
    return id;
  })()`);
  const query=new URLSearchParams({planRecipe:'Cooking:4094',character:characterId,region:'EU',house:'113',basis:'ask'});
  await window.loadURL(home+'index.html?'+query);
  const assignment=await window.webContents.executeJavaScript(`(async()=>{
    const el=id=>document.getElementById(id);
    async function waitFor(probe){
      const end=Date.now()+10000;
      do { if(probe()) return; await new Promise(resolve=>setTimeout(resolve,35)); }while(Date.now()<end);
      throw new Error('Production assignment unavailable · '+el('alert').textContent);
    }
    await waitFor(()=>!el('plan-host').hidden && el('plan-host').querySelector('[data-assignee="Cooking:4094"]'));
    const assignment=el('plan-host').querySelector('[data-assignee="Cooking:4094"]').value;
    const planMarket=el('house').value,basis=el('basis').value;
    el('explorer-nav').click();
    for(const [id,value] of [['region','EU'],['ruleset','PvP'],['house','Horde'],['status','all'],['factory-filter','character'],['factory-character',assignment]]){
      el(id).value=value;el(id).dispatchEvent(new Event('change'));
    }
    await waitFor(()=>el('detail-host').querySelector('.rd-assignee') && el('recipe-rows').textContent.includes('Barbecued Buzzard Wing'));
    return {assignment,planMarket,basis,count:el('result-total').textContent,query:location.search};
  })()`);
  assert.deepEqual(assignment,{assignment:characterId,planMarket:'Horde',basis:'ask',count:'1',query:''});
  await verifyFactoryPlan(window.webContents);
}
