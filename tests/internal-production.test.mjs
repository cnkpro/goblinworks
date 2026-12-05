import test from 'node:test';
import assert from 'node:assert/strict';
import {afterFee, priceRecipe, saleQuote} from '../public/production.js';
import {calculatePlan} from '../public/plan.js';

// Synthetic fixtures intentionally differ from the packaged World of Warcraft catalog.
const recipe=(id,output_id,quantity,materials)=>({id,name:id,profession:'Workshop',output_id,quantity,
  materials:materials.map(([item,count])=>({item,count}))});
const dry={...recipe('Dry',2,3,[[1,4]]),yield_variable:true,yield_max:5};
const sew=recipe('Sew',3,1,[[2,2],[4,1]]);
const item=(price,sold=50)=>({kind:'c',lowest:price,listed:50,lots:[[price,50]],sold,value:price*sold});
const market={region:'EU',house_id:113,snapshot_utc:'2024-01-01T10:00:00Z',items:{1:item(5),2:item(100,1),3:item(200),4:item(10)}};
const catalog={recipes:[dry,sew],items:{1:{name:'Raw hide'},2:{name:'Leather'},3:{name:'Pouch'},4:{name:'Thread'}}};
const state=(lines,extra={})=>({lines,methods:{},stock:{},...extra});

test('plan allocates minimum variable yield to another line, buying and selling only external units',()=>{
  const plan=calculatePlan(state({Sew:1,Dry:1}),catalog,market,'recent');
  const producer=plan.lines.find(l=>l.id==='Dry');
  assert.equal(producer.row.units_made,3);assert.equal(producer.internalUsed,2);assert.equal(producer.externalUnits,1);
  assert.equal(producer.proceeds,95);assert.equal(plan.demandOK,true);
  assert.deepEqual(plan.shopping.map(m=>[m.id,m.buy]),[[1,4],[4,1]]);
  assert.equal(plan.cash,30);assert.equal(plan.profit,255);
});

test('fully consumed output needs no external market, counts no proceeds and triggers no duplicate subcraft',()=>{
  const exact=recipe('Dry',2,2,[[1,4]]), incomplete={...market,items:{...market.items,2:undefined}};
  const plan=calculatePlan(state({Dry:1,Sew:1},{methods:{2:'Dry'},overheads:{Dry:7}}),{...catalog,recipes:[exact,sew]},incomplete,'recent');
  assert.equal(plan.components.length,0);assert.equal(plan.lines[0].proceeds,0);
  assert.equal(plan.proceeds,190);assert.equal(plan.cash,37);assert.equal(plan.profit,153);
});

test('whole-subcraft excess can feed another subcraft once; leftovers earn no revenue',()=>{
  const finish=recipe('Finish',9,1,[[2,1],[5,1]]);
  const line=recipe('Line',5,1,[[2,1],[4,2]]);
  const cat={recipes:[dry,finish,line],items:{...catalog.items,5:{name:'Liner'},9:{name:'Case'}}};
  const book={...market,items:{...market.items,9:item(500)}};
  const plan=calculatePlan(state({Finish:1},{methods:{2:'Dry',5:'Line'}}),cat,book,'ask');
  const comp=plan.components.find(c=>c.id===2);
  assert.equal(comp.runs,1);assert.equal(comp.surplusUsed,1);assert.equal(comp.surplus,1);
  assert.deepEqual(plan.shopping.map(m=>[m.id,m.buy]),[[1,4],[4,2]]);
  assert.equal(plan.proceeds,475);assert.equal(plan.profit,435);
});

test('circular crafts and unverified bound internal transfers do not generate self-funding profits',()=>{
  const a=recipe('A',1,1,[[2,1]]), b=recipe('B',2,1,[[1,1]]);
  const cycle=calculatePlan(state({A:1,B:1}),{...catalog,recipes:[a,b]},market,'ask');
  assert.match(cycle.planningIssues.join(' '),/Circular/);
  assert.equal(cycle.cash,null);assert.equal(cycle.proceeds,null);assert.equal(cycle.profitEstimate,null);
  const bound=calculatePlan(state({Dry:1,Sew:1}),{...catalog,items:{...catalog.items,2:{name:'Bound leather',binding:1}}},market,'recent');
  assert.match(bound.planningIssues.join(' '),/bound material/);assert.equal(bound.profit,null);
});

test('liquidation uses the recipe sale model, binding, snapshot, volume and exact safe-integer fees',()=>{
  const sell=saleQuote(3,3,catalog,market,'ask');
  assert.equal(sell.net,priceRecipe(sew,catalog,market,{crafts:3,basis:'ask'}).net_proceeds_copper);
  assert.equal(saleQuote(2,2,catalog,market,'recent').net,null);
  assert.equal(saleQuote(3,1,catalog,{...market,snapshot_utc:null},'ask').net,null);
  const gross=Number.MAX_SAFE_INTEGER;
  assert.equal(afterFee(gross,1,15).fee,Number(BigInt(gross)*15n/100n));
  assert.equal(afterFee(gross,2,15),null);assert.equal(afterFee(3,1,1000),null);
});
