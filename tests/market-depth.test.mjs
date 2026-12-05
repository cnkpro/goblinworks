import test from 'node:test';
import assert from 'node:assert/strict';
import {createDepthReader} from '../desktop/markets/depth.mjs';
import {ingredientQuote} from '../public/production.js';

const stamp = Date.parse('2026-12-05T13:18:19Z');
const id = 8959, region = 'EU', houseId = 113, houseKey = 'eu-2-113';
const fish = {kind:'c',lowest:160,listed:200,lots:Array.from({length:5},()=>[160,1]),sold:528,value:88725};
const base = {region,house_id:houseId,snapshot_utc:new Date(stamp).toISOString(),items:{[id]:fish}};
const book = () => ({
  item:{id}, house:{key:houseKey,snapshot:stamp}, bookT:stamp, bookMore:0,
  book:[[160,174,58],[166,26,6]],
  series:{t:[stamp],ask:[160],listed:[200],listings:[64]},
});
const get = (reader, market=base, ids=[id]) => reader.get(region, houseId, market, ids);
const readerFor = data => createDepthReader({fetchImpl:async()=>Response.json(data)});

test('same-snapshot order book prices one planned commodity at multiple levels and keeps original records intact',async()=>{
  let requests = 0;
  const reader = createDepthReader({fetchImpl:async(url, init)=>{
    requests++;
    const u=new URL(url);
    assert.equal(u.pathname,'/api/m/eu-2-113/item/8959');
    assert.equal(u.searchParams.get('hours'),'1');
    assert.equal(u.searchParams.get('v'),String(stamp));
    assert.match(init.headers['User-Agent'],/Goblinworks/);
    return Response.json(book());
  }});
  const [first,second] = await Promise.all([get(reader,base,[id,id,55]), get(reader)]);
  assert.equal(requests,1);
  assert.deepEqual(Object.keys(first.items),[String(id)]);
  const status={markets:[{region,house_id:houseId,snapshot_utc:base.snapshot_utc}]};
  const rev=reader.statusWithDepth(status).markets[0].depth_revision;
  assert.ok(rev>0);await get(reader);assert.equal(reader.statusWithDepth(status).markets[0].depth_revision,rev);
  assert.equal(reader.statusWithDepth({markets:[{...status.markets[0],snapshot_utc:'new snapshot'}]}).markets[0].depth_revision,undefined);
  const augmented=reader.withCachedDepth(base);
  assert.deepEqual(augmented.items,first.items);
  const replacement={...base};
  assert.equal(reader.withCachedDepth(replacement),replacement);
  assert.equal(reader.withCachedDepth(null),null);
  assert.equal(ingredientQuote(id,20,augmented).cost,3200);
  assert.equal(ingredientQuote(id,180,augmented).cost,174*160+6*166);
  assert.equal(first.items[id].sold,528);
  assert.equal(ingredientQuote(id,20,base).cost,null);
  first.items[id].lots[0][1]=2;
  assert.equal(second.items[id].lots[0][1],174);
  assert.equal((await get(reader)).items[id].lots[0][1],174);
  assert.equal(requests,1);
});

test('rejects a foreign book, stale sales series, conflicting depth or inconsistent auction totals',async()=>{
  const changes=[
    value=>{value.house.key='us-2-113';}, value=>{value.item.id=1;},
    value=>{value.bookT+=1;}, value=>{value.house.snapshot+=1;}, value=>{value.series.t[0]++;},
    value=>{value.item.nc=1;}, value=>{value.series.ask[0]=159;}, value=>{value.series.listed[0]=199;},
    value=>{value.series.listings[0]=63;}, value=>{value.book[1][0]=159;},
    value=>{value.book[0][1]=4;}, value=>{value.bookMore=4;},
  ];
  for (const change of changes) {
    const data=book();change(data);
    assert.deepEqual((await get(readerFor(data))).items,{});
  }
  const disagreement={...base,items:{[id]:{...fish,lots:[[160,1],[166,1]]}}};
  assert.deepEqual((await get(readerFor(book()),disagreement)).items,{});
  const partial=book();
  partial.book.pop();partial.bookMore=1;
  const {items}=await get(readerFor(partial));
  assert.deepEqual(items[id].lots,[[160,174]]);
  assert.equal(ingredientQuote(id,175,{...base,items}).cost,null);
});

test('only requested commodity inputs with missing depth reach the upstream service, one at a time',async()=>{
  let active=0, maximum=0;
  const seen=[];
  const reader = createDepthReader({fetchImpl:async url=>{
    const itemId=Number(new URL(url).pathname.split('/').pop());
    active++;maximum=Math.max(maximum,active); seen.push(itemId);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    const data=book();data.item.id=itemId;return Response.json(data);
  }});
  const market={...base,items:{...base.items,2:fish,3:{...fish,kind:'i'},4:{...fish,lots:[[160,200]]},5:{...fish,lots:[null]},6:fish}};
  await Promise.all([get(reader,market,[2,3,4,5,0,'8959',7]), get(reader,market,[id,2])]);
  assert.deepEqual([...seen].sort((a,b)=>a-b),[2,id]);
  assert.equal(maximum,1);
  assert.deepEqual((await reader.get('NA',houseId,market,[6])).items,{});
  assert.deepEqual((await reader.get('EU',110,market,[6])).items,{});
});

test('cache retries missing items and respects upstream backoff without charging it to another snapshot',async()=>{
  let requests=0, now=stamp, limited=true;
  const reader=createDepthReader({now:()=>now,fetchImpl:async url=>{
    requests++;
    if (limited) return new Response(null,{status:429,headers:{'Retry-After':'600'}});
    const data=book();
    const t=Number(new URL(url).searchParams.get('v'));
    data.bookT=t; data.house.snapshot=t; data.series.t[0]=t;
    return Response.json(data);
  }});
  const market={...base,items:{...base.items,2:fish}};
  assert.deepEqual((await get(reader,market,[id,2])).items,{});assert.equal(requests,1);
  assert.deepEqual((await get(reader)).items,{});assert.equal(requests,1);
  now+=310000;
  assert.deepEqual((await get(reader)).items,{});assert.equal(requests,1);
  limited=false;now+=310000;
  assert.ok((await get(reader)).items[id]);assert.equal(requests,2);
  assert.ok((await get(reader,{...base,snapshot_utc:new Date(stamp+3600000).toISOString()})).items[id]);
  assert.equal(requests,3);
  const mismatch={...base,items:{[id]:{...fish,listed:199}}};
  assert.deepEqual((await get(reader,mismatch)).items,{});
});
