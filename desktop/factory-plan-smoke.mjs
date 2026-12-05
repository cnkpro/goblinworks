import assert from 'node:assert/strict';

async function exerciseReservations() {
  const {factoryClient}=await import('/factory/client.js');
  const doc=await factoryClient.load(),owner=doc.characters.find(c=>c.name==='Thistle'),recipient=doc.characters.find(c=>c.name==='Ember');
  const el=id=>document.getElementById(id), host=el('plan-host');
  async function waitFor(probe){
    const until=Date.now()+10000;
    do {if(probe())return;await new Promise(resolve=>setTimeout(resolve,35));}while(Date.now()<until);
    throw new Error('Production planner did not finish · '+host.innerText.slice(0,2000));
  }
  el('plan-nav').click();
  await waitFor(()=>host.querySelector('[data-owned="3404"]'));
  // An external writer, such as the main-process SavedVariables importer, advances
  // the document without invoking this window's factory client.
  const background=await fetch('/api/factory/change',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({revision:doc.revision,action:'saveInventory',payload:{entry:{characterId:owner.id,itemId:3404,
      location:'warehouse',binding:'unbound',quantity:3,strategicReserve:1,acquisitionUnitCopper:null}}})});
  if(!background.ok)throw new Error('Fixture inventory write failed.');
  const quantityDraft=host.querySelector('[data-quantity="Cooking:4094"]');
  quantityDraft.focus();quantityDraft.value='2';
  window.dispatchEvent(new Event('focus'));
  await waitFor(()=>factoryClient.data.revision>doc.revision);
  const draftKept=quantityDraft===document.activeElement && quantityDraft.value==='2' && host.contains(quantityDraft);
  quantityDraft.value=quantityDraft.defaultValue;quantityDraft.blur();
  await waitFor(()=>host.querySelector('[data-reserve]')&&!host.querySelector('[data-reserve]').disabled);
  const transfers=host.textContent.includes('Transfer from Thistle')&&host.textContent.includes('to Ember');
  const input=host.querySelector('[data-owned="3404"]');
  const automatic=input.value;
  input.value=0;input.dispatchEvent(new Event('change',{bubbles:true}));
  const manual=host.querySelector('[data-reserve]').disabled;
  host.querySelector('[data-auto="3404"]').click();
  host.querySelector('[data-plan-name]').value='Smoke batch';
  host.querySelector('[data-reserve]').click();
  await waitFor(()=>host.querySelector('[data-new-draft]'));
  const reserved=factoryClient.data.reservations.find(r=>r.label==='Smoke batch');
  const locked=host.querySelector('[data-assignee="Cooking:4094"]').disabled;
  host.querySelector('[data-new-draft]').click();
  await waitFor(()=>host.querySelector('[data-open-draft]')&&!host.querySelector('[data-open-draft]').disabled);
  const empty=!host.querySelector('[data-quantity]');
  host.querySelector('[data-open-draft]').click();
  await waitFor(()=>host.querySelector('[data-new-draft]'));
  host.querySelector('[data-release]').click();
  await waitFor(()=>!factoryClient.data.reservations.length && host.querySelector('[data-reserve]')&&!host.querySelector('[data-reserve]').disabled);
  return {transfers,automatic,manual,locked,empty,draftKept,quantity:reserved.allocations[0].quantity,
    matches:reserved.allocations[0].characterId===recipient.id,restored:host.querySelector('[data-owned="3404"]').value};
}
export async function verifyFactoryPlan(webContents) {
  const result=await webContents.executeJavaScript('('+exerciseReservations.toString()+')()');
  assert.deepEqual(result,{transfers:true,automatic:'1',manual:true,locked:true,empty:true,draftKept:true,quantity:1,matches:true,restored:'1'});
}
