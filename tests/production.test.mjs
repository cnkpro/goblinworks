import test from 'node:test';
import assert from 'node:assert/strict';
import {priceRecipe} from '../public/production.js';
import {calculatePlan} from '../public/plan.js';

const makeRecipe=(id, output, materials, quantity=1)=>({
  id, spell_id:output, output_id:output, name:id, profession:'Test', quantity,
  materials:materials.map(([item,count])=>({item,count})), seconds_per_craft:4, cooldown_seconds:0,
});
const product=makeRecipe('Armor',3,[[1,2]]);
const other=makeRecipe('Gloves',4,[[1,2]]);
const part=makeRecipe('Leather',1,[[2,2]],3);
const catalog={recipes:[product,other,part],items:{1:{name:'Leather'},2:{name:'Hide'},3:{name:'Armor'},4:{name:'Gloves'}}};
function quote(lots,sold=10) {
  return {kind:'c',lowest:lots[0][0],listed:lots.reduce((a,x)=>a+x[1],0),lots,sold,value:lots[0][0]*sold};
}
const market={region:'EU',house_id:110,snapshot_utc:'2026-12-05T12:00:00Z',
  items:{1:quote([[10,2],[20,5]]),2:quote([[4,8]]),3:quote([[100,6]]),4:quote([[100,6]])}};

test('fees, recent volume and bind-on-pickup outputs constrain profit estimates',()=>{
  const ordinary=priceRecipe(product,catalog,market,{extraCostPerCraft:3});
  assert.equal(ordinary.profit_copper,72);
  assert.equal(priceRecipe(product,catalog,{...market,house_id:116}).profit_copper,65);
  assert.equal(priceRecipe(product,{...catalog,items:{...catalog.items,3:{binding:1}}},market).net_proceeds_copper,null);
  assert.equal(priceRecipe(product,catalog,{...market,items:{...market.items,3:quote([[100,6]],0)}}).net_proceeds_copper,null);
});

test('plan prices shared depth, inventory and whole subcrafts including their overhead',()=>{
  const state={lines:{Armor:1,Gloves:1},methods:{},stock:{},overheads:{Armor:3,Leather:5}};
  let plan=calculatePlan(state,catalog,market,'recent');
  assert.equal(plan.cash,63);
  assert.equal(plan.profit,127);
  state.stock['EU:110']={1:1};
  plan=calculatePlan(state,catalog,market,'recent');
  assert.equal(plan.cash,43);
  assert.equal(plan.profit,127);
  state.methods[1]='Leather';
  plan=calculatePlan(state,catalog,market,'recent');
  assert.equal(plan.components[0].runs,1);
  assert.equal(plan.overhead,8);
  assert.equal(plan.cash,16);
  assert.equal(plan.profit,164);
});
