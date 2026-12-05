// Runs in the packaged binary on each release platform with a disposable profile.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {app} from 'electron';
import {verifyOperations} from './operations-smoke.mjs';
import {verifyChain} from './chain-smoke.mjs';
import {verifyWarehouse} from './warehouse-smoke.mjs';
import {verifyRoster} from './factory-smoke.mjs';
import {join} from 'node:path';

export async function verifyWindow(window, home) {
  const {webContents} = window;
  const verify = await webContents.executeJavaScript(`(async () => {
    const catalog = await (await fetch('/assets/catalog.json')).json();
    const status = await (await fetch('/api/v2/status')).json();
    const engine = await import('/production.js');
    await document.fonts.load('16px Barlow');
    const limit = Date.now() + 12000;
    while ((document.querySelector('#profession')?.options.length || 0) < 2 && Date.now() < limit) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    localStorage.setItem('goblinworks:smoke-test', 'saved');
    return {secure:isSecureContext, origin:location.origin, recipeCount:catalog.recipes.length,
      houses:status.markets.length, priceEngine:typeof engine.priceRecipe, fonts:document.fonts.check('16px Barlow'),
      rendererReady:document.querySelector('#profession').options.length > 1,
      sandboxed:typeof require === 'undefined' && typeof process === 'undefined'};
  })()`);
  assert.equal(verify.secure, true);
  assert.equal(verify.origin, 'app://goblinworks');
  assert.equal(verify.houses, 24);
  assert.ok(verify.recipeCount > 0);
  assert.equal(verify.priceEngine, 'function');
  assert.ok(verify.fonts && verify.rendererReady && verify.sandboxed, JSON.stringify(verify));

  const expectedVersion = JSON.parse(await readFile(join(app.getAppPath(),'package.json'),'utf8')).version;
  const updates = await webContents.executeJavaScript("(async()=>{document.getElementById('updates').click(); const status=await (await fetch('/api/software/status')).json();document.getElementById('close-method').click();return status;})()");
  assert.equal(updates.currentVersion, expectedVersion);
  assert.equal(updates.phase, 'unavailable'); // Smoke runs never contact GitHub.

  const planCheck = await webContents.executeJavaScript(`(async () => {
    const el = id => document.getElementById(id);
    el('status').value='all'; el('status').dispatchEvent(new Event('change'));
    el('search').value='Charred Wolf Meat'; el('search').dispatchEvent(new Event('input'));
    const until = Date.now()+10000;
    while (!el('recipe-rows').querySelector('.save') && Date.now()<until) await new Promise(r=>setTimeout(r,30));
    const row=el('recipe-rows').querySelector('tr');
    row.querySelector('.save').click(); el('watch-nav').click();
    el('detail-host').querySelector('.rd-add').click();
    const qty=el('plan-host').querySelector('[data-quantity]'); qty.value=3; qty.dispatchEvent(new Event('change',{bubbles:true}));
    const stock=el('plan-host').querySelector('[data-owned]'); stock.value=1; stock.dispatchEvent(new Event('change',{bubbles:true}));
    const state=JSON.parse(localStorage.getItem('goblinworks:production-plan:v1'));
    return {favorite:JSON.parse(localStorage.getItem('goblinworks:favorites')).includes('Cooking:2538'),
      crafts:state.lines['Cooking:2538'], owned:Object.values(state.stock['EU:110']).includes(1)};
  })()`);
  assert.deepEqual(planCheck,{favorite:true,crafts:3,owned:true});

  // The smoke process supplies a disposable _forever_/Interface/AddOns chooser.
  const connection = await webContents.executeJavaScript(`(async () => {
    const byId = id => document.getElementById(id);
    async function waitFor(probe) {
      const until = Date.now()+15000;
      do {
        if (!byId('addon-error').hidden) throw new Error(byId('addon-error').textContent);
        if (probe()) return;
        await new Promise(resolve=>setTimeout(resolve,30));
      } while (Date.now()<until);
      throw new Error('Addon setup did not complete.');
    }
    byId('open-addon').click();
    await waitFor(()=>!byId('addon-primary').disabled);
    byId('addon-region').value='NA'; byId('addon-house').value='116'; byId('addon-basis').value='ask';
    byId('addon-primary').click();
    await waitFor(()=>!byId('addon-status').hidden && !byId('addon-primary').disabled);
    const status=await (await fetch('/api/addon/status')).json();
    byId('addon-basis').value='recent'; byId('addon-primary').click();
    await waitFor(()=>byId('addon-market').textContent.includes('Inferred sales (24h)') && !byId('addon-primary').disabled);
    byId('addon-disconnect').click();
    await waitFor(()=>byId('addon-status').hidden && !byId('addon-primary').disabled);
    byId('close-addon').click();
    return status;
  })()`);
  assert.equal(connection.connected,true);
  assert.equal(connection.region,'NA');
  assert.equal(connection.houseId,116);
  assert.equal(connection.basis,'ask');
  const snapshot = await readFile(join(connection.folder,'Snapshot.lua'),'utf8');
  assert.match(snapshot,/GoblinworksSnapshot\s*=/);
  assert.match(snapshot,/basis\s*=\s*"recent"/);
  assert.match(await readFile(join(connection.folder,'Goblinworks.toc'),'utf8'), /Snapshot\.lua/);

  await verifyRoster(window,home);
  await verifyWarehouse(window,home);
  await verifyChain(window,home);
  await verifyOperations(window,home);
  await window.loadURL(home + 'tutorial.html');
  assert.match(await webContents.getTitle(), /Getting started/);
  assert.equal(await webContents.executeJavaScript("document.querySelector('a[href=\"/\"]').href"), home);
  await window.loadURL(home);
  assert.equal(await webContents.executeJavaScript("localStorage.getItem('goblinworks:smoke-test')"), 'saved');
}
