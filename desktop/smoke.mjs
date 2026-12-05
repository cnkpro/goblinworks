// Runs in the packaged binary on each release platform with a disposable profile.
import assert from 'node:assert/strict';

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

  await window.loadURL(home + 'tutorial.html');
  assert.match(await webContents.getTitle(), /Getting started/);
  assert.equal(await webContents.executeJavaScript("document.querySelector('a[href=\"/\"]').href"), home);
  await window.loadURL(home);
  assert.equal(await webContents.executeJavaScript("localStorage.getItem('goblinworks:smoke-test')"), 'saved');
}
