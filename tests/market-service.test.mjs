import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createMarketService } from '../desktop/markets/index.mjs';
import { digest, priceBook, applyOverview, priceIndex } from '../desktop/markets/feeds.mjs';

const encode = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const START = Date.UTC(2026, 11, 5, 14), STAMP = START / 1000 - 120;
const HEAD = '#qmp 1\nregion=eu\nhouse=110\nsnapshot=';
const ROW = '\nc 42 100 100 150 7 2 100x4,150x3\n';
const attrs = ['ask', 'ask2', 'listed', 'listings', 'depth5', 'vol24', 'value24'];
function overview(stamp, ask = 100) {
  return { house: { key: 'eu-2-110' }, t: stamp * 1000, f: attrs,
    items: [{ id: 42, o: [ask, ask + 50, 7, 2, 4, 9, 900] }] };
}
function sources() {
  const mock = { calls: [], price: STAMP, sale: STAMP, wrongBody: false, offline: false };
  mock.fetch = async href => {
    const url = new URL(href);
    mock.calls.push(url.pathname);
    if (mock.offline) throw new Error('Offline');
    const book = encode(HEAD + mock.price + ROW), sha = digest(book);
    const line = '#qmi 1\nfile=eu-110.txt region=eu house=110 snapshot=' + mock.price + ' bytes=' + book.length + ' sha256=' + sha;
    if (url.pathname.endsWith('/index.txt')) return new Response(line);
    if (url.pathname.endsWith('/eu-110.txt')) return new Response(book);
    if (url.pathname.endsWith('/markets')) return Response.json({ houses: [
      { region: 'eu', house: 110, key: 'eu-2-110', snapshot: mock.sale * 1000 }
    ] });
    if (url.pathname.endsWith('/m/eu-2-110')) return Response.json(overview(mock.wrongBody ? mock.sale - 1 : mock.sale));
    throw new Error('Unexpected public URL');
  };
  return mock;
}
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'goblinworks-market-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let time = START;
  const feeds = sources();
  const options = { dataDir, catalog: { items: { 42: { name: 'Material' } } }, fetchImpl: feeds.fetch, now: () => time };
  const make = () => {
    const service = createMarketService(options);
    t.after(() => service.stop());
    return service;
  };
  return { make, dataDir, feeds, advance: ms => { time += ms; } };
}
const row = async service => (await service.status()).markets.find(r => r.region === 'EU' && r.house_id === 110);

test('start reads cached prices offline and skips network while the cache is fresh', async t => {
  const { make, feeds } = await fixture(t);
  const a = make();
  assert.equal((await a.status()).markets.length, 24);
  assert.equal(await a.getMarket('NA', 110), null);
  const [first, second] = await Promise.all([a.refreshNow(), a.refreshNow()]);
  assert.equal(first.markets.length, second.markets.length);
  assert.equal(feeds.calls.filter(x => x.endsWith('/index.txt')).length, 1);
  const verified = await a.getMarket('EU', 110);
  assert.deepEqual(verified.items[42], { kind: 'c', lowest: 100, listed: 7, lots: [[100, 4], [150, 3]], sold: 9, value: 900 });
  assert.equal((await row(a)).pending, false);
  await a.stop();
  feeds.offline = true;
  const calls = feeds.calls.length, b = make();
  await b.start();
  await b.checkDue();
  assert.equal(feeds.calls.length, calls);
  assert.deepEqual(await b.getMarket('EU', 110), verified);
  await b.refreshNow();
  assert.deepEqual(await b.getMarket('EU', 110), verified);
  assert.equal((await row(b)).pending, true);
});

test('retry promotes a matching preview, ignores stale feeds, and scans after sleep', async t => {
  const { make, feeds, advance } = await fixture(t);
  feeds.price -= 3600;
  const s = make();
  await s.refreshNow();
  const preview = await s.getMarket('EU', 110);
  assert.equal(preview.limited_depth, true);
  assert.deepEqual(preview.items[42].lots, [[100, 4]]);
  const previewRevision = (await row(s)).revision;
  await s.start();
  feeds.price = feeds.sale;
  const before = feeds.calls.length;
  advance(299_000);
  await s.checkDue();
  assert.equal(feeds.calls.length, before);
  advance(1_000);
  await s.checkDue();
  const full = await s.getMarket('EU', 110);
  assert.equal((await row(s)).pending, false);
  assert.notEqual((await row(s)).revision, previewRevision);
  assert.equal(full.limited_depth, false);
  assert.deepEqual(full.items[42].lots, [[100, 4], [150, 3]]);
  advance(300_000);
  feeds.calls.length = 0;
  await s.checkDue();
  assert.deepEqual(feeds.calls.map(p => p.split('/').at(-1)).sort(), ['index.txt', 'markets']); // Only other, delayed houses are due.
  advance(3_600_000);
  feeds.sale += 3600;
  await s.checkDue();
  assert.equal((await row(s)).pending, true);
  assert.deepEqual(await s.getMarket('EU', 110), full);
  feeds.sale = feeds.price -= 50;
  await s.refreshNow();
  assert.deepEqual(await s.getMarket('EU', 110), full);
});

test('mismatched overview is rejected; corrupt cache files do not prevent other houses from loading', async t => {
  const { make, feeds, dataDir } = await fixture(t);
  feeds.wrongBody = true;
  const s = make();
  await s.refreshNow();
  assert.equal(await s.getMarket('EU', 110), null);
  assert.equal((await row(s)).pending, true);
  feeds.wrongBody = false;
  await s.refreshNow();
  await writeFile(join(dataDir, 'EU-113.json'), 'unfinished');
  const reopened = make();
  assert.ok(await reopened.getMarket('EU', 110));
  assert.equal(await reopened.getMarket('EU', 113), null);
  assert.equal((await reopened.status()).markets.length, 24);
});

test('price source verification covers digest, house, timestamp and depth', () => {
  const wanted = new Set([42]);
  const check = (text, stamp = STAMP, region = 'EU') => {
    const b = encode(text);
    return priceBook(b, { stamp, size: b.length, hash: digest(b) }, region, 110, wanted);
  };
  assert.throws(() => check(HEAD + STAMP + ROW, STAMP + 1), /timestamp/);
  assert.throws(() => check(HEAD + STAMP + ROW, STAMP, 'NA'), /house/);
  assert.throws(() => check(HEAD + STAMP + ROW.replace('100x4', '100x5')), /quantities/);
  assert.throws(() => priceBook(encode('bad'), { size: 3, hash: '0'.repeat(64) }, 'EU', 110, wanted), /changed/);
  assert.throws(() => priceIndex(encode('unsupported')), /index/);
});

test('preview depth keeps indivisible stack and unknown sales uncertainty', () => {
  const input = overview(STAMP), wanted = new Set([42]);
  const item = input.items[0];
  item.nc = 1;
  item.o[6] = 0;
  let quote = applyOverview(encode(input), 'EU', 110, STAMP, wanted)[42];
  assert.deepEqual(quote.lots, []);
  assert.equal(quote.value, null);
  item.o[2] = item.o[3] = 4;
  quote = applyOverview(encode(input), 'EU', 110, STAMP, wanted)[42];
  assert.deepEqual(quote.lots, [[100, 1], [100, 1], [100, 1], [100, 1]]);
});
