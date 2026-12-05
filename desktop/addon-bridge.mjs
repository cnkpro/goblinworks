import {createHash, randomUUID} from 'node:crypto';
import {lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, dirname, isAbsolute, join, resolve} from 'node:path';
import {scheduleFactory} from '../public/factory/operations/scheduler.js';
import {priceRecipe} from '../public/production.js';
import {HOUSES} from './markets/feeds.mjs';

const addonName = 'Goblinworks';
const manifest = 'Goblinworks.toc';
const snapshotFile = 'Snapshot.lua';
// Publish the manifest/version last, once all the files WoW loads are in place.
const managed = ['Goblinworks.lua', 'CharacterExport.lua', snapshotFile, 'LICENSE.txt', manifest];
const marker = /^##\s*X-Goblinworks-Addon:\s*1\s*$/im;
const digest = data => createHash('sha256').update(data).digest('hex');
const defaults = {region:'EU', houseId:110, basis:'recent', overheads:{}};

async function inspect(file) {
  try { return await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function directory(path, create = false) {
  if (create) {
    try { await mkdir(path); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const stat = await inspect(path);
  if (!stat?.isDirectory() || stat.isSymbolicLink()) throw new Error('Expected an existing folder without a symbolic link: ' + path);
}

// A native folder picker supplies this path. All subsequent writes use fixed child names.
async function installLocation(selected, create) {
  if (typeof selected !== 'string' || !isAbsolute(selected)) throw new Error('Choose a local WoW Forever game folder.');
  let root = resolve(selected);
  const last = basename(root).toLowerCase();
  if (last === 'addons') {
    root = dirname(root);
    if (basename(root).toLowerCase() !== 'interface') throw new Error('Choose the AddOns folder inside _forever_/Interface.');
  }
  if (basename(root).toLowerCase() === 'interface') root = dirname(root);
  if (basename(root).toLowerCase() !== '_forever_') {
    if (last === 'addons' || last === 'interface') throw new Error('Choose the WoW Forever client, under _forever_.');
    root = join(root, '_forever_');
  }
  if (!(await inspect(root))?.isDirectory()) throw new Error('The selected location has no _forever_ game folder.');
  root = await realpath(root);
  const ui = join(root, 'Interface'), addons = join(ui, 'AddOns');
  await directory(ui, create);
  await directory(addons, create);
  return join(addons, addonName);
}

async function managedFile(path) {
  const stat = await inspect(path);
  if (stat && (stat.isSymbolicLink() || !stat.isFile())) throw new Error('Expected an ordinary addon file: ' + path);
  return stat;
}

async function replaceFile(path, body) {
  const temporary = join(dirname(path), '.goblinworks-' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, body, {flag:'wx', flush:true});
    await rename(temporary, path);
  } finally { await rm(temporary, {force:true}); }
}

async function assertOurs(target) {
  await directory(target);
  const toc = join(target, manifest);
  if (!await managedFile(toc) || !marker.test(await readFile(toc, 'utf8'))) {
    throw new Error('An existing Goblinworks folder has an unrecognized manifest. Its files were left in place.');
  }
}

async function installCode(source, target, allowNew) {
  const files = await Promise.all(managed.map(async name => [name, await readFile(join(source, name))]));
  const toc = files.find(([name]) => name === manifest)[1].toString('utf8');
  if (!marker.test(toc)) throw new Error('The bundled WoW addon has an invalid manifest.');
  const version = /^##[ \t]*Version:[ \t]*([^\r\n]+)/im.exec(toc)?.[1].trim() || null;
  if (!await inspect(target)) {
    if (!allowNew) throw new Error('The linked Goblinworks addon is missing. Connect its game folder again.');
    const staging = await mkdtemp(join(dirname(target), '.goblinworks-install-'));
    try {
      for (const [name, data] of files) await writeFile(join(staging,name), data, {flag:'wx'});
      await rename(staging, target);
    } finally { await rm(staging, {recursive:true, force:true}); }
    return version;
  }
  await assertOurs(target);
  // Preflight every managed file before changing any. Leave unknown files and previously
  // exported prices in place during desktop upgrades.
  const changes = [];
  for (const [name, data] of files) {
    const dest = join(target, name);
    const stat = await managedFile(dest);
    if (name === snapshotFile && stat) continue;
    const previous = stat ? await readFile(dest) : null;
    if (!previous?.equals(data)) changes.push({name, dest, data, previous});
  }
  if (!changes.length) return version;
  const staging = await mkdtemp(join(target, '.goblinworks-update-'));
  const replaced = [];
  try {
    for (const {name, data, previous} of changes) {
      await writeFile(join(staging,name), data, {flag:'wx',flush:true});
      if (previous) await writeFile(join(staging,name+'.old'), previous, {flag:'wx',flush:true});
    }
    for (const change of changes) {
      await rename(join(staging,change.name), change.dest);
      replaced.push(change);
    }
  } catch (error) {
    // On Windows a running game or addon manager may briefly lock one of the files.
    // Restore every file already switched and let the next check retry the full bundle.
    const restored = await Promise.allSettled(replaced.map(({name,dest,previous}) =>
      previous ? rename(join(staging,name+'.old'),dest) : rm(dest,{force:true})));
    if (restored.some(result => result.status === 'rejected')) {
      throw new Error('Some addon files are busy. Goblinworks will retry the update.');
    }
    throw error;
  } finally { await rm(staging,{recursive:true,force:true}); }
  return version;
}

function normalizeSettings(previous, change, ids) {
  if (!change || typeof change !== 'object' || Array.isArray(change)) throw new Error('Invalid addon settings.');
  const result = {...previous};
  for (const field of ['region','houseId','basis']) if (Object.hasOwn(change, field)) result[field] = change[field];
  if (!['EU','NA'].includes(result.region) || !HOUSES.includes(result.houseId) || !['recent','ask'].includes(result.basis))
    throw new Error('Choose one supported region, auction house and price basis.');
  if (Object.hasOwn(change,'overheads')) {
    if (!change.overheads || typeof change.overheads !== 'object' || Array.isArray(change.overheads)) throw new Error('Invalid recipe costs.');
    result.overheads = Object.create(null);
    for (const [id, value] of Object.entries(change.overheads)) {
      if (!ids.has(id)) continue; // An older catalog may have contained retired recipes.
      if (!Number.isSafeInteger(value) || value < 0 || value > 1e9) throw new Error('Invalid extra cost per craft.');
      if (value) result.overheads[id] = value;
    }
  }
  return result;
}

// WoW uses Lua 5.1 string escapes, including up to three decimal digits per escaped byte.
function luaString(value) {
  return '"' + String(value).replace(/[\x00-\x1f\x7f"\\]/g, c =>
    c === '"' || c === '\\' ? '\\' + c : '\\' + String(c.charCodeAt(0)).padStart(3,'0')) + '"';
}

function checklistRows(doc,catalog,settings) {
  if(!doc?.orders?.length)return [];
  const linked=new Map(doc.characters.filter(c=>c.gameGuid && !c.archived && c.region===settings.region).map(c=>[c.id,c]));
  const orders=new Set(doc.orders.filter(o=>o.status==='approved' && o.market.region===settings.region &&
    o.market.houseId===settings.houseId).map(o=>o.id));
  if(!orders.size || !linked.size)return [];
  const labels={purchase:'Buy',craft:'Craft',transfer:'Receive',list:'List',gather:'Gather',wait:'Check'};
  const byPlayer=new Map();
  function add(characterId,line){
    const who=linked.get(characterId);
    if(!who)return;
    const lines=byPlayer.get(who.gameGuid) || [];
    if(lines.length<12)lines.push(luaString(line));
    byPlayer.set(who.gameGuid,lines);
  }
  for(const task of scheduleFactory({doc,catalog}).tasks){
    if(task.status!=='ready' || !orders.has(task.orderId))continue;
    const name=catalog.items[task.itemId]?.name || 'item '+task.itemId;
    const units=task.resource && task.remainingCrafts>0 ? task.quantity/(task.remainingCrafts+task.completedCrafts) : task.quantity;
    if(task.type==='transfer'){
      const recipient=doc.characters.find(c=>c.id===task.characterId);
      add(task.fromCharacterId,'Send '+units+' × '+name+' to '+(recipient?.name || 'assigned recipient'));
    }
    add(task.characterId,labels[task.type]+' '+units+' × '+name);
  }
  return [...byPlayer].map(([guid,lines])=>'['+luaString(guid)+']={'+lines.join(',')+'},');
}

function render(catalog, recipeItems, settings, book, state, checklist) {
  const market = book || {region:settings.region, house_id:settings.houseId, reason:'Awaiting an auction snapshot.'};
  const rows = [], items = [];
  let priced = 0, label;
  for (const r of catalog.recipes) {
    if (!Number.isSafeInteger(r.spell_id) || r.spell_id <= 0) throw new Error('The recipe catalog contains an invalid spell ID.');
    const row = priceRecipe(r, catalog, market, {basis:settings.basis, crafts:1, extraCostPerCraft:settings.overheads[r.id] || 0});
    label ??= [settings.region, row.ruleset, row.house].join(' · ');
    const data = ['spell=' + r.spell_id, 'name=' + luaString(r.name), 'profession=' + luaString(r.profession)];
    if (Number.isSafeInteger(r.output_id) && r.output_id > 0) data.push('output=' + r.output_id);
    for (const [key, number] of [['cost',row.crafting_total_copper],['net',row.net_proceeds_copper],['profit',row.profit_copper]]) {
      if (Number.isSafeInteger(number)) data.push(key + '=' + number);
    }
    if (Number.isSafeInteger(row.profit_copper)) priced++;
    else data.push('reason=' + luaString(row.pricing_notes.split(' | ')[0] || 'Price unavailable.'));
    rows.push('[' + luaString(r.id) + ']={' + data.join(',') + '},');
  }
  for (const [item, spell] of Object.entries(recipeItems)) {
    if (/^[1-9]\d*$/.test(item) && Number.isSafeInteger(Number(item)) && Number.isSafeInteger(spell) && spell > 0)
      items.push('[' + item + ']=' + spell + ',');
  }
  const snapshotTime = book?.snapshot_utc || null;
  const unix = Math.floor(Date.parse(snapshotTime) / 1000) || 0;
  const limitedDepth = !!book?.limited_depth, pending = !book || !!state?.pending;
  const body = [
    '-- Generated by Goblinworks Desktop. Loaded by WoW at login or /reload.',
    'GoblinworksSnapshot={schema=1,region=' + luaString(settings.region) + ',houseId=' + settings.houseId +
      ',market=' + luaString(label || settings.region) + ',basis=' + luaString(settings.basis) +
      ',snapshotTime=' + unix + ',pending=' + pending + ',limited=' + limitedDepth + ',',
    'recipes={', ...rows, '},recipeItems={', ...items, '},checklist={', ...checklist, '}}', ''
  ].join('\n');
  return {body, info:{snapshotTime, pending, limitedDepth, priced, total:rows.length}};
}

const empty = () => ({snapshotTime:null, exportedAt:null, pending:true, limitedDepth:false, priced:0, total:0});

// The updater and renderer share this single writer. Settings survive window closure and app restarts.
export function createAddonBridge({userData, addonDir, catalog, recipeItems = {}, service, getFactory}) {
  const prefFile = join(userData, 'addon-connection.json');
  const ids = new Set(catalog.recipes.map(r => r.id));
  let config = {...defaults, folder:null}, info = empty(), issue = null, loaded = false, closed = false;
  let previousKey = null, previousSize = -1, previousMtime = -1, queue = Promise.resolve();
  let codeFolder = null, addonVersion = null, retryTimer, checklistTimer, hasWork = false;
  function enqueue(task) {
    const operation = queue.then(task);
    queue = operation.catch(() => {});
    return operation;
  }
  function status() {
    return {connected:!!config.folder, folder:config.folder, region:config.region,
      houseId:config.houseId, basis:config.basis, addonVersion, ...info, error:issue};
  }
  async function load() {
    if (loaded) return;
    try {
      const saved = JSON.parse(await readFile(prefFile,'utf8'));
      const settings = normalizeSettings(defaults, saved, ids);
      if (saved.folder !== null && (typeof saved.folder !== 'string' || !isAbsolute(saved.folder) || basename(saved.folder) !== addonName))
        throw new Error('Invalid saved addon folder.');
      config = {...settings, folder:saved.folder};
    } catch (error) {
      if (error.code !== 'ENOENT') issue = 'Could not load the saved addon connection. Connect your game folder again.';
    }
    loaded = true;
  }
  async function save(next) {
    await mkdir(userData, {recursive:true});
    await replaceFile(prefFile, JSON.stringify(next));
    config = next;
  }
  async function validTarget(folder) {
    const target = await installLocation(dirname(folder), false);
    if (target !== folder) throw new Error('The linked WoW Forever addon folder has moved.');
    await assertOurs(target);
    return target;
  }
  async function syncConnected() {
    if (!config.folder) return status();
    try {
      const target = await validTarget(config.folder);
      if (codeFolder !== target) {
        addonVersion = await installCode(addonDir,target,false);
        codeFolder = target;
      }
      const result = await exportPrices(target);
      clearTimeout(retryTimer); retryTimer = undefined;
      return result;
    } catch (error) {
      codeFolder = null;
      if (!closed && !retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = undefined;
          handle(syncConnected,false);
        },60_000);
        retryTimer.unref?.();
      }
      throw error;
    }
  }
  async function exportPrices(target) {
    const file = join(target, snapshotFile);
    const stat = await managedFile(file);
    const [all, book] = await Promise.all([service.status(), service.getMarket(config.region,config.houseId)]);
    const state = all.markets.find(m => m.region === config.region && m.house_id === config.houseId);
    let checklist=[];
    try {
      const doc=await getFactory?.();
      hasWork=Boolean(doc?.orders?.some(o=>o.status==='approved'));
      checklist=checklistRows(doc,catalog,config);
    }
    catch(error) { console.warn('Could not export gameplay checklist:',error.message); }
    const key = JSON.stringify([checklist, target, config.region, config.houseId, config.basis, config.overheads, state?.revision, !!state?.pending, book?.snapshot_utc]);
    if (key === previousKey && stat && stat.size === previousSize && stat.mtimeMs === previousMtime) {
      issue = null;
      return status();
    }
    const {body, info:metrics} = render(catalog, recipeItems, config, book, state, checklist);
    if (!stat || digest(await readFile(file)) !== digest(body)) await replaceFile(file,body);
    const written = await managedFile(file);
    previousKey = key; previousSize = written.size; previousMtime = written.mtimeMs;
    info = {...metrics, exportedAt:written.mtime.toISOString()}; issue = null;
    return status();
  }
  function handle(task, propagate = true) {
    if (closed) return queue.then(status);
    return enqueue(async () => {
      await load();
      try { return await task(); }
      catch (error) {
        issue = error.message || 'The addon files could not be updated.';
        if (propagate) throw error;
        return status();
      }
    });
  }
  return {
    start:() => {
      if(getFactory && !checklistTimer && !closed){
        checklistTimer=setInterval(()=>{if(config.folder && hasWork)handle(syncConnected,false);},60000);
        checklistTimer.unref?.();
      }
      return handle(syncConnected,false);
    },
    status:() => enqueue(async () => { await load(); return status(); }),
    connect:(folder, settings = {}) => handle(async () => {
      const next = normalizeSettings(config, settings, ids);
      const target = await installLocation(folder, true);
      const version = await installCode(addonDir,target,true);
      await save({...next,folder:target});
      codeFolder = target; addonVersion = version;
      previousKey = null; info = empty();
      return syncConnected();
    }),
    configure:(settings) => handle(async () => {
      const next = normalizeSettings(config, settings, ids);
      const selectionChanged = next.region !== config.region || next.houseId !== config.houseId || next.basis !== config.basis;
      await save(next);
      if (selectionChanged) info = empty();
      if (!config.folder) { issue = null; return status(); }
      return syncConnected();
    }),
    sync:() => handle(syncConnected, false),
    disconnect:() => handle(async () => {
      await save({...config,folder:null});
      codeFolder = null; addonVersion = null; clearTimeout(retryTimer); retryTimer = undefined;
      previousKey = null; info = empty(); issue = null;
      return status();
    }),
    async stop() { closed = true; clearTimeout(retryTimer); clearInterval(checklistTimer); await queue; }
  };
}
