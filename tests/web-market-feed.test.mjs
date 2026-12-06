import test from 'node:test';
import assert from 'node:assert/strict';

test('an open Pages tab keeps the prior book while delayed and picks up a later matching publication', async t=>{
  const events=new EventTarget();
  events.documentElement={dataset:{platform:'web'}};
  t.mock.method(globalThis,'setInterval',()=>0);
  globalThis.document=events;
  globalThis.window=new EventTarget();

  const {createMarketFeed}=await import('../public/live.js');
  const base={region:'NA',house_id:110,limited_depth:false};
  const stamps=['2026-12-05T05:00:00Z','2026-12-05T06:00:00Z'];
  let revision=1, pending=true, failNext=false;
  const fetched=[];
  t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target,'https://example.org/goblinworks/app/');
    if(url.pathname.endsWith('/assets/catalog.json'))return Response.json({recipes:[]});
    if(url.pathname==='/goblinworks/app/data/markets/status.json')return Response.json({
      markets:[{...base,revision:String(revision),snapshot_utc:stamps[revision-1],pending}]
    });
    assert.equal(url.pathname,'/goblinworks/app/data/markets/NA/110-'+revision+'.json');
    fetched.push(url.pathname);
    if(failNext){failNext=false;return new Response(null,{status:404});}
    return Response.json({...base,snapshot_utc:stamps[revision-1],items:{123:{lowest:revision*100}}});
  });
  const first=Promise.withResolvers();
  let state;
  const feed=createMarketFeed({onUpdate:value=>{state=value;if(!value.loading)first.resolve();}});
  feed.setScope({region:'NA',ruleset:'PvP',house:'Alliance'});
  t.after(()=>{feed.stop();delete globalThis.document;delete globalThis.window;});
  feed.start();
  await first.promise;
  assert.equal(state.markets[0].items[123].lowest,100);
  await feed.refresh();
  assert.equal(fetched.length,1);
  assert.equal(state.status.markets[0].pending,true);

  revision=2;pending=false;failNext=true;
  await feed.refresh();
  assert.match(state.error,/download delayed/);
  assert.equal(state.markets[0].items[123].lowest,100);
  await feed.refresh();
  assert.equal(state.error,'');
  assert.equal(state.markets[0].revision,'2');
  assert.equal(state.markets[0].items[123].lowest,200);
});
