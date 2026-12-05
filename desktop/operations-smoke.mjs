import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {digest,marketKey} from './markets/feeds.mjs';

// The smoke launcher supplies a fresh temporary userData path, and never starts
// the production price fetcher. Exercise locally cached, matched prices offline.
export async function seedSmokeMarket(dir){
  const stamp=new Date().toISOString(),region='NA',house_id=114,limited_depth=false;
  const quote=(price,sale)=>({kind:'c',lowest:price,lots:[[price,100]],listed:100,sold:100,value:sale*100});
  const market={region,house_id,snapshot_utc:stamp,limited_depth,items:{2672:quote(10,5),2679:quote(100,100)}};
  const state={region,house_id,snapshot_utc:stamp,checked_at:stamp,revision:digest(JSON.stringify(market)),limited_depth,pending:false};
  await mkdir(dir,{recursive:true});
  await writeFile(join(dir,marketKey(region,house_id)+'.json'),JSON.stringify({state,market,fullCheck:Date.now()}));
}

async function exerciseOrders(){
  const {factoryClient:client}=await import('/factory/client.js');
  const el=id=>document.getElementById(id);
  const q=selector=>document.querySelector(selector);
  async function waitFor(probe){
    const until=Date.now()+14000;
    do{
      const answer=probe();if(answer)return answer;
      await new Promise(resolve=>setTimeout(resolve,30));
    }while(Date.now()<until);
    throw new Error('Operations did not finish · '+[location.hash,el('factory-error')?.textContent,q('[data-dialog-error]')?.textContent,el('workspace').innerText.slice(0,2000)].join(' / '));
  }
  await client.load();
  const data=await client.change('saveCharacter',{character:{name:'Pepper',account:'Fixture',realm:'Testing',region:'NA',ruleset:'PvE',faction:'Horde',
    professions:[{kind:'secondary',name:'Cooking',skill:150,maxSkill:150}],stations:['Cooking Fire']}});
  const cook=data.characters.find(c=>c.name==='Pepper');
  await client.change('setOwnership',{id:cook.id,recipeIds:['Cooking:2538'],state:'learned'});
  await client.change('saveInventory',{entry:{characterId:cook.id,itemId:2672,location:'warehouse',binding:'unbound',quantity:1,strategicReserve:0,acquisitionUnitCopper:3}});
  location.hash='operations/availability';
  let form=await waitFor(()=>q('[data-ops-settings]'));form.elements.timeZone.value='Europe/Amsterdam';
  form.elements.list.value='2';form.requestSubmit();
  await waitFor(()=>client.data.operationsSettings?.timeZone==='Europe/Amsterdam');
  location.hash='operations/suggestions';
  function set(key,value){const input=q('[name="'+key+'"]');input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));}
  await waitFor(()=>q('[name="ops-region"]'));set('ops-region','NA');set('ops-house','114');
  (await waitFor(()=>q('[data-ops-proposal]'))).click();
  form=await waitFor(()=>q('#ops-dialog[open] form'));form.elements.name.value='Camp supper';form.requestSubmit();
  await waitFor(()=>q('[data-ops-approve]'));
  const proposal=client.data.chainPlans.find(p=>p.name==='Camp supper');
  const noHold=!client.data.reservations.some(r=>r.planId===proposal.id);
  q('[data-ops-approve]').requestSubmit();(await waitFor(()=>q('#confirm-dialog[open] #confirm-yes'))).click();
  await waitFor(()=>client.data.orders.some(o=>o.name==='Camp supper')&&q('[data-ops-confirm]'));
  const id=client.data.orders.find(o=>o.name==='Camp supper').id;
  location.hash='operations/today';
  const checklist=(await waitFor(()=>q('.ops-checklist'))).textContent;
  location.hash='operations/orders?order='+id;
  (await waitFor(()=>q('[data-ops-reprice]'))).click();
  await waitFor(()=>client.data.orders.find(o=>o.id===id)?.latest);
  for(const type of ['craft','list']){
    const op=client.data.orders.find(o=>o.id===id).original.operations.find(o=>o.type===type);
    (await waitFor(()=>q('[data-ops-confirm="'+op.id+'"]'))).click();
    (await waitFor(()=>q('#ops-dialog[open] form'))).requestSubmit();
    await waitFor(()=>client.data.orders.find(o=>o.id===id).completions.some(e=>e.operationId===op.id)&&!q('#ops-dialog[open]'));
  }
  const order=client.data.orders.find(o=>o.id===id);
  location.hash='operations/cooldowns';
  await waitFor(()=>q('[name="ops-region"]'));set('ops-region','EU');set('ops-house','113');
  const device=await waitFor(()=>[...document.querySelectorAll('[data-ops-observe]')].find(b=>JSON.parse(b.dataset.opsObserve)[1]==='Action:19566'));
  device.closest('details').open=true;device.click();
  (await waitFor(()=>q('#ops-dialog[open] form'))).requestSubmit();
  await waitFor(()=>client.data.cooldownRecords.some(r=>r.recipeId==='Action:19566'&&r.source==='manual'));
  return {noHold,checklist:checklist.includes('Pepper')&&checklist.includes('Charred Wolf Meat'),status:order.status,
    repriced:!!order.latest,listed:client.data.inventory.find(i=>i.location==='auction'&&i.characterId===cook.id)?.quantity};
}

export async function verifyOperations(window,home){
  await window.loadURL(home+'factory.html#operations');
  const result=await window.webContents.executeJavaScript('('+exerciseOrders.toString()+')()');
  assert.deepEqual(result,{noHold:true,checklist:true,status:'completed',repriced:true,listed:1});
  const chainId=await window.webContents.executeJavaScript("(async()=>(await (await fetch('/api/factory')).json()).chainPlans.find(p=>p.name==='Camp supper').id)()");
  await window.loadURL(home+'index.html?chain='+encodeURIComponent(chainId));
  const open=await window.webContents.executeJavaScript(`(async()=>{
    const end=Date.now()+10000;
    while(!document.querySelector('[data-mc-edit]')&&Date.now()<end)await new Promise(r=>setTimeout(r,40));
    return {name:document.getElementById('mc-name')?.value,visible:!document.getElementById('plan-host').hidden,house:document.getElementById('house').value};
  })()`);
  assert.deepEqual(open,{name:'Camp supper',visible:true,house:'Horde'});
}
