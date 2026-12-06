import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {publishMarkets} from '../scripts/publish-markets.mjs';
import {digest, HOUSES, REGIONS} from '../desktop/markets/feeds.mjs';
import {createWebDepthRequest} from '../public/web-depth.js';

test('new runners restore matched houses, retry only delayed houses, and keep published books through outages', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'goblinworks-pages-'));
  t.after(() => rm(temp, {recursive:true, force:true}));
  let time = Date.UTC(2026, 11, 6, 14), priceStamp = time / 1000 - 120;
  let previous, delayed = true, offline = false, corrupt = false;
  const calls = [];
  const houses = Object.values(REGIONS).flatMap(region => HOUSES.map(house => ({region, house, key:region + '-2-' + house})));
  const sale = h => (priceStamp + (delayed && h.key === 'us-2-111' ? 1 : 0)) * 1000;
  const book = h => '#qmp 1\nregion=' + h.region + '\nhouse=' + h.house + '\nsnapshot=' + priceStamp + '\nc 42 100 100 150 7 2 100x4,150x3\n';
  const fetchImpl = async href => {
    const url = new URL(href);
    if (url.hostname === 'pages.example') {
      if (!previous) return new Response(null, {status:404});
      if (corrupt && url.pathname.includes('/EU/110-')) return Response.json({});
      const file = url.pathname.slice('/market/'.length);
      return Response.json(JSON.parse(await readFile(join(previous, file), 'utf8')));
    }
    calls.push(url.pathname);
    if (offline) return new Response(null, {status:503});
    if (url.pathname.endsWith('/index.txt')) {
      const entries = houses.map(h => {
        const text = book(h);
        return 'file=' + h.region + '-' + h.house + '.txt region=' + h.region + ' house=' + h.house +
          ' snapshot=' + priceStamp + ' bytes=' + Buffer.byteLength(text) + ' sha256=' + digest(text);
      });
      return new Response('#qmi 1\n' + entries.join('\n'));
    }
    if (url.pathname.endsWith('/markets')) return Response.json({houses:houses.map(h => ({...h, snapshot:sale(h)}))});
    const h = houses.find(h => url.pathname.endsWith('/' + h.region + '-' + h.house + '.txt') || url.pathname.endsWith('/' + h.key));
    assert.ok(h, 'expected a house URL');
    if (url.pathname.endsWith('.txt')) return new Response(book(h));
    return Response.json({house:{key:h.key}, t:sale(h), f:['ask','ask2','listed','listings','depth5','vol24','value24'],
      items:[{id:42, o:[100, 150, 7, 2, 4, 9, 900]}]});
  };
  async function run(label) {
    calls.length = 0;
    const outputDir = join(temp, label, 'public');
    const result = await publishMarkets({dataDir:join(temp, label, 'private'), outputDir, previousUrl:'https://pages.example/market/',
      fetchImpl, now:() => time, catalog:{items:{42:{}}}});
    previous = outputDir;
    return result;
  }

  const a = await run('first');
  assert.equal(a.changed, true);
  assert.equal(a.status.markets.length, 24);
  assert.equal(a.status.markets.filter(m => !m.pending).length, 23);
  const target = status => status.markets.find(m => m.region === 'NA' && m.house_id === 111);
  assert.equal(target(a.status).limited_depth, true);

  time += 60_000;
  const b = await run('fresh');
  assert.equal(b.changed, false);
  assert.deepEqual(calls, []);

  // The lagging price feed advances to meet the newer sales timestamp.
  time += 4 * 60_000;
  delayed = false;
  priceStamp += 1;
  const c = await run('retry');
  assert.equal(c.changed, true);
  assert.equal(c.status.markets.some(m => m.pending), false);
  assert.equal(target(c.status).limited_depth, false);
  assert.notEqual(target(c.status).revision, target(a.status).revision);
  assert.deepEqual(calls.map(s => s.split('/').pop()).sort(), ['index.txt','markets','us-111.txt','us-2-111']);
  assert.equal(c.status.scheduler.last_full_check, a.status.scheduler.last_full_check);

  time += 55 * 60_000;
  offline = true;
  const d = await run('offline');
  assert.ok(d.status.markets.every(m => m.pending));
  assert.deepEqual(d.status.markets.map(m => m.revision), c.status.markets.map(m => m.revision));
  assert.equal(d.status.scheduler.last_full_check, time);
  assert.deepEqual(calls.map(s => s.split('/').pop()).sort(), ['index.txt','markets']);

  corrupt = true;
  await assert.rejects(run('bad-restore'), /Invalid published market EU-110/);
  assert.deepEqual(calls, []);
  await assert.rejects(readFile(join(temp, 'bad-restore', 'public', 'status.json')), {code:'ENOENT'});
});

test('web planner enriches prices from same-snapshot public depth without custom CORS headers', async () => {
  const stamp = '2026-12-06T14:00:00.000Z', epoch = Date.parse(stamp);
  const market = {region:'EU', house_id:111, snapshot_utc:stamp, items:{42:{kind:'c',lowest:200,listed:12,lots:[[200,3]]}}};
  let calls = 0;
  const read = createWebDepthRequest({fetchImpl:async (url, init) => {
    calls++;
    assert.deepEqual(init.headers, {Accept:'application/json'});
    assert.equal(new URL(url).pathname, '/api/m/eu-2-111/item/42');
    return Response.json({house:{key:'eu-2-111', snapshot:epoch}, item:{id:42}, bookT:epoch,
      bookMore:0, book:[[200,9,3],[300,3,1]], series:{t:[epoch], listed:[12],ask:[200],listings:[4]}});
  }});
  const result = await read('/depth?items=42&snapshot=' + encodeURIComponent(stamp), market);
  assert.deepEqual((await result.json()).items[42].lots, [[200,9],[300,3]]);
  assert.equal((await read('/depth?items=42&snapshot=older', market)).status, 409);
  assert.equal(calls, 1);
});
