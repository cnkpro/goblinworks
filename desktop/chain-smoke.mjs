import assert from 'node:assert/strict';

async function exerciseChain(){
  const {factoryClient}=await import('/factory/client.js');
  const el=id=>document.getElementById(id);
  const host=el('plan-host');
  async function waitFor(probe){
    const until=Date.now()+15000;
    do{
      const answer=probe();
      if(answer)return answer;
      await new Promise(resolve=>setTimeout(resolve,35));
    }while(Date.now()<until);
    throw new Error('Chain did not finish · '+host.innerText.slice(0,2000));
  }
  await factoryClient.load();
  const grower=factoryClient.data.characters.find(c=>c.name==='Thistle');
  async function crafter(name,professions,recipeIds,stations=[]){
    const doc=await factoryClient.change('saveCharacter',{character:{name,account:'Fixture',realm:'Example',
      region:'EU',ruleset:'PvP',faction:'Horde',professions:professions.map(name=>({name,kind:'primary',skill:300,maxSkill:300})),stations}});
    const actor=doc.characters.find(c=>c.name===name);
    await factoryClient.change('setOwnership',{id:actor.id,recipeIds,state:'learned'});
    return actor;
  }
  const alchemist=await crafter('Juniper',['Alchemy','Leatherworking'],['Alchemy:11473'],['Fermenter']);
  const tailor=await crafter('Linen',['Tailoring','Enchanting'],['Tailoring:18416','Tailoring:18401']);
  await factoryClient.change('saveInventory',{entry:{characterId:grower.id,itemId:8845,
    location:'warehouse',binding:'unbound',quantity:8,strategicReserve:2,acquisitionUnitCopper:null}});
  const set=(id,value,event='change')=>{
    const input=el(id);input.value=value;input.dispatchEvent(new Event(event,{bubbles:true}));
  };
  el('plan-nav').click();
  (await waitFor(()=>host.querySelector('[data-mc-tab="chain"]'))).click();
  set('mc-query','Ghostweave Vest','input');set('mc-recipe','Tailoring:18416');
  set('mc-quantity','2');set('mc-character',tailor.id);set('mc-mode','make');
  const tree=[...host.querySelectorAll('details[data-mc-node]')];
  const transfers=host.querySelector('[data-mc-panel="transfers"]')?.textContent||'';
  const sequence=host.querySelector('[data-mc-panel="sequence"]')?.textContent||'';
  host.querySelector('[data-mc-compare]').click();
  const comparison=host.querySelector('.mc-workspace .pl-scroll tbody')?.textContent||'';
  if(!comparison.includes('Lowest economic cost'))throw new Error('Strategy comparison unavailable · '+host.innerText.slice(-2000));
  set('mc-name','Ghostweave batch','input');
  host.querySelector('[data-mc-reserve]').click();
  await waitFor(()=>host.querySelector('[data-mc-edit]'));
  const saved=factoryClient.data.chainPlans.find(p=>p.name==='Ghostweave batch');
  const hold=factoryClient.data.reservations.find(r=>r.planId===saved.id);
  host.querySelector('[data-mc-new]').click();
  set('mc-saved',saved.id);
  await waitFor(()=>host.querySelector('[data-mc-release]'));
  return {dye:tree.some(n=>n.querySelector('strong')?.textContent==='Ghost Dye'),
    mushroom:tree.some(n=>n.querySelector('strong')?.textContent==='Ghost Mushroom'),transfer:transfers.includes('Thistle')&&transfers.includes('Juniper'),
    sequence:sequence.includes('Ghost Dye')&&sequence.includes('Ghostweave Vest'),comparison:comparison.includes('Lowest economic cost'),
    alchemist:saved.result.operations.find(o=>o.recipeId==='Alchemy:11473')?.characterId===alchemist.id,
    amount:saved.request.quantity,held:hold.allocations.reduce((n,a)=>n+a.quantity,0),frozen:el('mc-quantity').disabled};
}

export async function verifyChain(window,home){
  await window.loadURL(home+'index.html?region=EU&house=113&basis=ask');
  await window.webContents.executeJavaScript(`(async()=>{
    const el=id=>document.getElementById(id);
    const until=Date.now()+12000;
    while(!el('profession')?.options?.[1] && Date.now()<until)await new Promise(r=>setTimeout(r,40));
    for(const [id,value] of [['region','EU'],['ruleset','PvP'],['house','Horde'],['basis','ask']]){
      el(id).value=value;el(id).dispatchEvent(new Event('change'));
    }
  })()`);
  const result=await window.webContents.executeJavaScript('('+exerciseChain.toString()+')()');
  assert.deepEqual(result,{dye:true,mushroom:true,transfer:true,sequence:true,comparison:true,alchemist:true,amount:2,held:6,frozen:true});
}
