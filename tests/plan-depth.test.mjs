import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlanDepth} from '../public/plan-depth.js';

const item=(price,count,listed=100)=>({kind:'c',lowest:price,listed,lots:[[price,count]]});
const market=(revision='1',house_id=113)=>({region:'EU',house_id,revision,snapshot_utc:'2026-12-05T13:18:19.000Z',items:{8959:item(160,5),123:item(3,5),44:{...item(2,1),kind:'i'}}});
const purchase=(id,needed=20,buy=needed)=>({id,needed,buy,covered:Math.min(buy,5),replacementCovered:5,cost:buy>5?null:buy*160,replacement:needed>5?null:needed*160});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function pending(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
const result=items=>({ok:true,json:async()=>({items})});

test('plan requests only uncovered commodity quantities including owned replacement and combines richer levels immutably',async()=>{
  const base=market(),fetchResult=pending(),requests=[],events=[];
  const depth=createPlanDepth({request:url=>{requests.push(url);return fetchResult.promise;},onChange:(source,improved)=>events.push([source,improved])});
  const shopping=[purchase(8959,20,0),purchase(123,1),purchase(44),purchase(99)];
  depth.check(base,shopping);depth.check(base,shopping);
  assert.equal(requests.length,1);assert.equal(depth.checking(base),1);
  const url=new URL(requests[0],'https://test.invalid');
  assert.equal(url.pathname,'/api/v2/markets/EU/113/depth');assert.equal(url.searchParams.get('items'),'8959');
  assert.equal(url.searchParams.get('snapshot'),base.snapshot_utc);
  const rich=item(160,174,1470);
  fetchResult.resolve(result({8959:rich,123:item(30,99)}));await settle();
  assert.equal(depth.book(base).items[8959],rich);assert.equal(depth.book(base).items[123],base.items[123]);
  assert.equal(base.items[8959].lots[0][1],5);assert.equal(depth.checking(base),0);
  assert.deepEqual(events,[[base,true]]);
});

test('a late response cannot overwrite a newer revision or another house',async()=>{
  const old=market(),next=market('2'),other=market('1',110),response=pending(),events=[];
  const depth=createPlanDepth({request:()=>response.promise,onChange:(m,ok)=>events.push(ok)});
  depth.check(old,[purchase(8959)]);depth.book(next);depth.book(other);
  response.resolve(result({8959:item(160,174)}));await settle();
  assert.equal(depth.book(next),next);assert.equal(depth.book(other),other);assert.deepEqual(events,[]);
});

test('unavailable levels and failed requests retain current prices and retry as the plan stays open',async()=>{
  let t=1000,attempt=0;
  const base=market();
  const depth=createPlanDepth({now:()=>t,request:async()=>{attempt++;if(attempt===1)throw Error('offline');return result({});}});
  depth.check(base,[purchase(8959)]);await settle();
  depth.check(base,[purchase(8959)]);t+=119999;depth.check(base,[purchase(8959)]);
  assert.equal(attempt,1);t++;depth.check(base,[purchase(8959)]);await settle();
  assert.equal(attempt,2);assert.equal(depth.book(base),base);assert.equal(depth.checking(base),0);
});
