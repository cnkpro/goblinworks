import test from 'node:test';
import assert from 'node:assert/strict';
import {buildChain} from '../public/factory/manufacturing/chain.js';
import {catalog,makeFactory} from './fixtures/forever-factory.mjs';

test('a four-character EU PvP Horde factory can save, reserve and reopen a real recursive belt plan',async t=>{
  const f=await makeFactory(t);
  const args={plan:f.request,catalog,market:f.market,doc:f.doc,now:f.now};
  const chain=buildChain(args);
  assert.deepEqual(chain.blockers,[]);
  assert.equal(chain.financials.cash,870);
  assert.equal(chain.financials.revenue,142500);
  assert.equal(chain.financials.historical,null);
  assert.equal(chain.transfers.length,3);
  assert.equal(chain.surplus.find(x=>x.itemId===15407).quantity,1);
  assert.equal(chain.cooldownOperations.find(op=>op.recipeId==='Action:19566').readyAt,f.readyAt);
  const buy=buildChain({...args,plan:{...f.request,choices:{},mode:'buy'}});
  assert.ok(buy.financials.cash>chain.financials.cash);
  const saved=await f.change('saveChain',{id:'belt',name:'Bramblewood Belt',reserve:true,
    request:f.request,market:f.quote,result:chain});
  assert.equal(saved.reservations[0].allocations[0].quantity,4);
  assert.deepEqual(await f.reopen().read(),saved);
});
