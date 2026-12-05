import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppHandler, home, isDocument} from '../desktop/http.mjs';
import {createFactoryClient} from '../public/factory/client.js';

function setup() {
  let doc = {schemaVersion:1, revision:0, characters:[]};
  const calls = [];
  const save = (revision, name, ...args) => {
    if (revision !== doc.revision) throw Object.assign(new Error('Factory data changed. Review it and retry.'), {status:409});
    calls.push([name,...args]);
    doc = {...doc, revision:doc.revision + 1};
    return doc;
  };
  const factory = {
    read:() => doc, revision:()=>doc.revision, change:(rev,...args) => save(rev,'change',...args),
    restore:(rev,obj) => save(rev,'restore',obj), restoreBackup:rev => save(rev,'backup'),
  };
  const handle = createAppHandler({publicDir:'.', service:{}, factory});
  const fetcher = (path, options) => handle(new Request(new URL(path,home),options));
  const post = (body, headers={}, path='/api/factory/change') => fetcher(path,{
    method:'POST', headers:{'Content-Type':'application/json',...headers},
    body:typeof body === 'string' ? body : JSON.stringify(body),
  });
  return {calls, fetcher, post};
}
test('factory commands are local, bounded and explicitly allowlisted', async () => {
  const {calls,post,fetcher} = setup();
  assert.ok(isDocument(home+'factory.html#characters'));
  const valid = {revision:0, action:'saveCharacter', payload:{character:{name:'Example'}}};
  assert.equal((await post(valid, {Origin:'https://example.org'})).status,403);
  assert.equal((await fetcher('/api/factory',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
  assert.equal((await post(valid, {'Content-Type':'text/plain'})).status,415);
  assert.equal((await post({}, {}, '/api/factory/arbitrary')).status,404);
  assert.equal((await post({...valid, path:'/tmp'})).status,400);
  assert.equal((await post('invalid json')).status,400);
  assert.equal((await post('x'.repeat(16*1024*1024+1025))).status,413);
  assert.equal((await post({...valid,revision:0.2})).status,400);
  assert.deepEqual(calls,[]);
  assert.equal((await post(valid)).status,200);
  assert.deepEqual(calls,[['change',valid.action,valid.payload]]);
});
test('independent factory clients refresh after stale edits without replaying and can import or restore', async () => {
  const {calls,fetcher} = setup();
  const first=createFactoryClient(fetcher), second=createFactoryClient(fetcher);
  await Promise.all([first.load(),second.load()]);
  let latest;
  const off=second.subscribe(doc=>{latest=doc;});
  await first.change('archiveCharacter',{id:'demo',archived:true});
  await assert.rejects(second.restore({}), /changed/);
  assert.equal(latest.revision,1);
  assert.equal(calls.length,1);
  await second.restore({schemaVersion:1,revision:0,characters:[]});
  await second.restoreBackup();
  assert.deepEqual(calls.map(x=>x[0]),['change','restore','backup']);
  assert.equal(latest.revision,3);
  off();
});

test('background checks only notify a visible view after the stored revision advances', async () => {
  const {fetcher}=setup();
  const a=createFactoryClient(fetcher), b=createFactoryClient(fetcher);
  await Promise.all([a.load(),b.load()]);
  let notifications=0;
  a.subscribe(()=>notifications++);
  await a.refresh();assert.equal(notifications,0);
  await b.change('saveCharacter',{character:{name:'Example'}});
  await Promise.all([a.refresh(),a.refresh()]);assert.equal(notifications,1);
  await assert.rejects(a.change('saveCharacter',{character:{name:'Stale editor'}},0),/changed/);
});
