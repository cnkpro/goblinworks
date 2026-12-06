import test from 'node:test';
import assert from 'node:assert/strict';

test('staging isolates player records, legacy migrations and factory storage while stable keys stay compatible', async t => {
  const keys = [
    'goblinworks:favorites', 'goblinworks:production-plan:v1', 'goblinworks:preferences',
    'goblinworks:craft-overheads', 'goblinworks:craft-seconds', 'goblinworks:factory-character',
    'copper-ladle:watchlist', 'copper-ladle:preferences'
  ];
  const entries = new Map(keys.map(key => [key, 'existing stable value']));
  for (const name of ['document', 'localStorage']) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() => saved ? Object.defineProperty(globalThis, name, saved) : delete globalThis[name]);
  }
  Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:{
    getItem:key => entries.get(key) ?? null,
    setItem:(key, value) => entries.set(key, value)
  }});
  async function platform(label, dataset) {
    Object.defineProperty(globalThis, 'document', {configurable:true, value:{documentElement:{dataset}}});
    return import('../public/platform.js?' + label);
  }
  const stable = await platform('stable', {platform:'web'});
  const staging = await platform('staging', {platform:'web', environment:'staging'});
  const desktop = await platform('desktop', {});

  for (const key of keys) {
    assert.equal(stable.profileStorage.getItem(key), 'existing stable value');
    assert.equal(desktop.profileStorageKey(key), key);
    assert.equal(staging.profileStorage.getItem(key), null);
    staging.profileStorage.setItem(key, 'tester value');
    assert.equal(stable.profileStorage.getItem(key), 'existing stable value');
    assert.equal(staging.profileStorage.getItem(key), 'tester value');
  }
  const db = 'goblinworks-factory:/goblinworks/app/';
  assert.equal(stable.profileStorageKey(db), db);
  assert.notEqual(staging.profileStorageKey(db), db);
});
