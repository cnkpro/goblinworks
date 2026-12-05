import test from 'node:test';
import assert from 'node:assert/strict';
import {characterMatchesMarket, evaluateEligibility, matchesFactoryFilter} from '../public/factory/eligibility.js';
import {createProductionPlan} from '../public/plan.js';

const recipe={id:'Cooking:1',profession:'Cooking',cooldown_seconds:0,requirements:{
  min_skill:100,min_level:20,specialization:'Baking',reputation:{name:'Cooks',standing:4},tools:['Pan'],stations:['Fire'],cooldown_group:null
}};
const crafter={id:'a',region:'EU',ruleset:'PvP',faction:'Alliance',professions:[{name:'Cooking',skill:100,specialization:'Baking'}],
  level:20,reputations:{Cooks:4},recipes:{'Cooking:1':'learned'},tools:['Pan'],stations:['Fire'],cooldowns:{}};
const run=(c={},r={})=>evaluateEligibility({...crafter,...c},{...recipe,...r});
test('ownership, unknown requirements and retiring a recipe remain distinct',()=>{
  assert.equal(run().eligible,true);
  assert.equal(run({recipes:{}}).eligible,null);
  assert.equal(run({recipes:{'Cooking:1':'not-learned'}}).eligible,false);
  assert.equal(run({archived:true}).eligible,false);
  assert.equal(run({},{requirements:null}).eligible,null);
  const old=evaluateEligibility(crafter,null,{recipeId:'Cooking:1'});
  assert.equal(old.ownership,'retired');
  assert.equal(old.learned,true);
  assert.equal(old.eligible,false);
  const limited=run({},{requirements:{...recipe.requirements,min_level:null,reputation:null,specialization:null}});
  assert.equal(limited.eligible,true);
  assert.equal(limited.confidence,'limited');
  assert.equal(run({},{requirements:{...recipe.requirements,tools:null}}).eligible,null);
});
test('unlock progress, unknown observations and temporary production constraints are explained',()=>{
  const poor=run({level:15,professions:[{name:'Cooking',skill:98,specialization:'Stewing'}],reputations:{Cooks:2},tools:[],stations:[]});
  assert.equal(poor.eligible,false);
  assert.match(poor.permanent.join(' '),/98 \/ 100/);
  assert.match(poor.permanent.join(' '),/15 \/ 20/);
  assert.match(poor.permanent.join(' '),/Baking/);
  assert.match(poor.permanent.join(' '),/Cooks reputation 2 \/ 4/);
  assert.match(poor.temporary.join(' '),/Pan/);
  assert.match(poor.temporary.join(' '),/Fire/);
  assert.equal(run({professions:[]}).eligible,null);
  assert.equal(run({professions:[],manualFields:['professions']}).eligible,false);
  assert.equal(run({level:null,reputations:{}}).eligible,null);
  assert.equal(run({stations:[]}).eligible,null);
  assert.equal(run({stations:[],manualFields:['stations']}).eligible,false);
});
test('individual and shared cooldowns respect unknown observations and expire on time',()=>{
  const r={...recipe,cooldown_seconds:30,requirements:{...recipe.requirements,cooldown_group:310}};
  const at=t=>new Date(t).toISOString();
  const result=(cooldowns,now=1000)=>evaluateEligibility({...crafter,cooldowns},r,{now});
  assert.equal(result({}).eligible,null);
  assert.equal(result({'group:310':null}).eligible,null);
  assert.equal(result({'group:310':at(2000),'Cooking:1':at(100)}).eligible,false);
  assert.equal(result({'group:310':at(2000)},2000).eligible,true);
});
test('market filters exclude archived, other-region, other-ruleset and other-faction characters',()=>{
  assert.equal(characterMatchesMarket(crafter,{region:'EU',house_id:110}),true);
  assert.equal(characterMatchesMarket(crafter,{region:'EU',house_id:116}),true);
  for(const [region,id] of [['NA',110],['EU',113],['EU',111]])assert.equal(characterMatchesMarket(crafter,{region,house_id:id}),false);
  assert.equal(characterMatchesMarket({...crafter,archived:true},{region:'EU',house_id:110}),false);
});
test('unowned requires explicit nonownership across all matching characters; personal filters require evidence',()=>{
  const learned=run(),unknown=run({recipes:{}}),absent=run({recipes:{'Cooking:1':'not-learned'}}),blocked=run({stations:[]});
  for(const rows of [[],[unknown],[absent,unknown],[absent,learned]]) assert.equal(matchesFactoryFilter('unowned',rows,1),false);
  assert.equal(matchesFactoryFilter('unowned',[absent],1),true);
  assert.equal(matchesFactoryFilter('missing',[blocked],1),true);
  assert.equal(matchesFactoryFilter('known',[blocked],1),true);
  assert.equal(matchesFactoryFilter('character',[learned],1,'b'),false);
  assert.equal(matchesFactoryFilter('eligible',[blocked],1),false);
  assert.equal(matchesFactoryFilter('profitable-known',[blocked],0),false);
});
test('legacy plans load unassigned and prevent silent reassignment or clipping quantities',()=>{
  let saved=JSON.stringify({lines:{'Cooking:1':2}});
  const storage=globalThis.localStorage;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>saved,setItem:(_,s)=>saved=s}});
  try {
    const host={hidden:true,addEventListener(){},querySelector(){return null;},contains(){return false;},ownerDocument:{activeElement:null}};
    const plan=createProductionPlan(host);
    assert.equal(plan.add('Cooking:1',2,'a'),false);
    assert.equal(plan.add('Cooking:1',1),true);
    assert.equal(plan.add('Cooking:2',1,'a'),true);
    assert.equal(plan.add('Cooking:2',1,'b'),false);
    assert.equal(plan.add('Cooking:2',1,'a'),true);
    assert.equal(plan.add('Cooking:2',10000,'a'),false);
    const data=JSON.parse(saved);
    assert.deepEqual(data.lines,{'Cooking:1':3,'Cooking:2':2});
    assert.deepEqual(data.assignments,{'Cooking:2':'a'});
  } finally {if(storage===undefined)delete globalThis.localStorage;else Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});}
});
