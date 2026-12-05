import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createAppHandler, home, isDocument, isSourceLink} from '../desktop/http.mjs';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
test('bundled dashboard loads from an isolated origin with working module and catalog types', async () => {
  const handle = createAppHandler({publicDir, service:{}});
  const index = await handle(new Request(home));
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(await index.text(), /Goblinworks/);
  const script = await handle(new Request(home+'production.js'));
  assert.match(script.headers.get('content-type'), /javascript/);
  const catalog = await handle(new Request(home+'assets/catalog.json'));
  assert.ok((await catalog.json()).recipes.length > 0);
});

test('protocol serves local market cache and coalescible refresh requests', async () => {
  let refreshes = 0;
  const service = {status:async()=>({markets:[{region:'EU',house_id:110}]}),
    getMarket:(region,id)=>region==='EU' && id===110 ? {region,house_id:id} : null,
    refreshNow:()=>{refreshes++;}};
  const handle = createAppHandler({publicDir, service});
  assert.equal((await (await handle(new Request(home+'api/v2/status'))).json()).markets.length, 1);
  assert.equal((await (await handle(new Request(home+'api/v2/markets/EU/110'))).json()).house_id, 110);
  assert.equal((await handle(new Request(home+'api/v2/markets/NA/110'))).status, 404);
  assert.equal((await handle(new Request(home+'api/v2/refresh',{method:'POST'}))).status, 202);
  assert.equal(refreshes, 1);
  assert.equal((await handle(new Request(home+'assets/catalog.json',{method:'POST'}))).status, 405);
});

test('navigation and binary assets stay within the application boundary', async () => {
  const handle = createAppHandler({publicDir, service:{}});
  assert.equal(isDocument(home+'tutorial.html#installation'), true);
  assert.equal(isDocument('app://goblinworks.evil.test/'), false);
  assert.equal(isDocument(home+'app.js'), false);
  assert.equal(isSourceLink('https://github.com/cnkpro/goblinworks'), true);
  assert.equal(isSourceLink('https://github.com.evil.test/cnkpro/goblinworks'), false);
  for (const target of ['app://away/app.js',home+'..%2fdesktop/main.mjs',home+'%5c..%5cdesktop/main.mjs',home+'%00.js',home+'missing.js']) {
    assert.ok((await handle(new Request(target))).status >= 400, target);
  }
  const font = await handle(new Request(home+'assets/barlow-400.woff2',{method:'HEAD'}));
  assert.equal(font.status, 200);
  assert.equal(await font.text(), '');
  assert.equal(font.headers.get('content-type'), 'font/woff2');
});

test('planner depth reads only requested, known items in the selected house and snapshot', async () => {
  const stamp = '2026-12-05T13:18:19.000Z';
  const market = {snapshot_utc:stamp, items:{8959:{kind:'c'}}};
  const calls = [];
  const handle = createAppHandler({
    publicDir, service:{getMarket:(region, houseId) => region === 'EU' && houseId === 113 ? market : null},
    depthReader:{get:async (...args) => { calls.push(args); return {items:{8959:{lots:[[160,174]]}}}; }},
  });
  const request = (items, snapshot = stamp, method = 'GET', house = 'EU/113') => handle(
    new Request(home + 'api/v2/markets/' + house + '/depth?' + new URLSearchParams({items, snapshot}), {method}));
  assert.equal((await request('8959', 'old')).status, 409);
  assert.equal((await request('8959', stamp, 'GET', 'NA/113')).status, 409);
  assert.equal((await request('8959', stamp, 'GET', 'EU/999')).status, 404);
  for (const invalid of ['', '0', '-1', '8959,NaN', '1,'.repeat(24) + '1']) {
    assert.equal((await request(invalid)).status, 400);
  }
  assert.equal((await request('8959', '', 'GET')).status, 400);
  assert.equal((await request('8959', stamp, 'POST')).status, 405);
  const head = await request('8959', stamp, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.deepEqual(await (await request('9999')).json(), {items:{}});
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await request('8959,9999,8959')).json(), {items:{8959:{lots:[[160,174]]}}});
  assert.deepEqual(calls, [['EU',113,market,[8959]]]);
});

test('addon setup accepts validated settings, gets the directory from the native picker and handles cancel', async()=>{
  const settings={region:'NA',houseId:116,basis:'ask',overheads:{}};
  const calls=[];
  const addon={
    status:async()=>({connected:false}),
    connect:async(folder,config)=>{calls.push([folder,config]);return {connected:true};},
    disconnect:async()=>({connected:false}),
  };
  let path=null;
  const handle=createAppHandler({publicDir,service:{},addon,chooseAddonFolder:()=>path});
  const send=(action,body,origin='app://goblinworks')=>handle(new Request(home+'api/addon/'+action,{
    method:'POST',headers:{'Content-Type':'application/json','Origin':origin},body:JSON.stringify(body),
  }));
  assert.equal((await (await send('connect',settings)).json()).cancelled,true);
  path='/picked/by/native/dialog';
  assert.equal((await send('connect',{...settings,folder:'/arbitrary'})).status,400);
  assert.equal((await send('connect',settings,'https://example.org')).status,403);
  assert.equal(calls.length,0);
  assert.equal((await (await send('connect',settings)).json()).connected,true);
  assert.deepEqual(calls,[[path,settings]]);
  assert.equal((await (await send('disconnect',{})).json()).connected,false);
});

test('addon cost changes use only the persisted market and do not write when disconnected',async()=>{
  let connected=true;
  const calls=[];
  const addon={status:()=>({connected}),configure:config=>{calls.push(config);return {connected};}};
  const handle=createAppHandler({publicDir,service:{},addon});
  const send=()=>handle(new Request(home+'api/addon/overheads',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({overheads:{'Cooking:11':12}})}));
  await send();
  connected=false;await send();
  assert.deepEqual(calls,[{overheads:{'Cooking:11':12}}]);
});

test('software controls report state and hand off only local update actions', async()=>{
  let checks=0, restarts=0, phase='idle';
  const software={status:()=>({phase}),check:()=>{checks++;}};
  const handle=createAppHandler({publicDir,service:{},software,restartForUpdate:()=>{
    if(phase!=='ready')return false;
    restarts++;return true;
  }});
  const get=route=>handle(new Request(home+'api/software/'+route));
  const post=(route,headers={'Content-Type':'application/json'})=>handle(
    new Request(home+'api/software/'+route,{method:'POST',headers,body:'{}'}));
  assert.deepEqual(await (await get('status')).json(),{phase:'idle'});
  assert.equal((await get('restart')).status,405);
  assert.equal((await post('check',{'Content-Type':'text/plain'})).status,403);
  assert.equal((await post('restart',{'Content-Type':'application/json',Origin:'https://example.org'})).status,403);
  assert.equal((await post('check')).status,202);
  assert.equal(checks,1);
  assert.equal((await post('restart')).status,409);
  phase='ready';
  assert.equal((await post('restart')).status,202);assert.equal(restarts,1);
});
test('a new renderer sees the same verified depth extension as native chain saving',async()=>{
  const base={region:'EU',house_id:113,snapshot_utc:'2026-03-01T10:00:00Z',items:{4:{lots:[[10,1]]}}};
  const verified={...base,items:{4:{lots:[[10,1],[20,5]]}}};
  const reader={withCachedDepth:market=>{assert.equal(market,base);return verified;}};
  const handle=createAppHandler({publicDir,service:{getMarket:()=>base},depthReader:reader});
  const response=await handle(new Request(home+'api/v2/markets/EU/113'));
  assert.deepEqual(await response.json(),verified);
});
