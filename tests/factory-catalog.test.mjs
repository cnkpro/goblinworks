import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const catalog=JSON.parse(await readFile(new URL('../public/assets/catalog.json',import.meta.url)));
const recipeItems=JSON.parse(await readFile(new URL('../public/assets/recipe-items.json',import.meta.url)));
const recipes=new Map(catalog.recipes.map(recipe=>[recipe.id,recipe]));
const materials=id=>Object.fromEntries(recipes.get(id).materials.map(({item,count})=>[item,count]));

test('factory catalog retains spell identity and publishes observed gates independently of ownership',()=>{
  assert.equal(catalog.schema_version,2);
  assert.equal(recipes.size,catalog.recipes.length);
  for(const recipe of recipes.values()){
    const requirements=recipe.requirements;
    assert.equal(recipe.id,recipe.profession+':'+recipe.spell_id);
    assert.ok(requirements.min_skill===null || Number.isSafeInteger(requirements.min_skill));
    for(const key of ['min_level','specialization','reputation','acquisition']) assert.ok(Object.hasOwn(requirements,key));
    for(const key of ['tools','stations']) assert.ok(requirements[key]===null || requirements[key].every(name=>typeof name==='string' && name.trim()));
  }
  assert.deepEqual(recipes.get('Tailoring:18560').requirements.stations,['Moonwell']);
  assert.deepEqual(recipes.get('Enchanting:17181').requirements.tools,['Runed Truesilver Rod']);
  assert.equal(recipes.get('Alchemy:17187').requirements.cooldown_group,310);
  assert.equal(recipes.get('Tailoring:18560').requirements.acquisition,null);
  assert.equal(catalog.items['9210'].class_name,'Trade Goods');
});

test('factory examples follow real Forever reagent and output relationships',()=>{
  assert.deepEqual(materials('Alchemy:11473'),{8845:2,4342:1,8925:1});
  assert.equal(recipes.get('Alchemy:11473').quantity,2);
  assert.equal(materials('Tailoring:18416')[recipes.get('Alchemy:11473').output_id],4);
  assert.deepEqual(materials('Enchanting:17181'),{8170:1,16202:1});
  assert.ok(materials('Blacksmithing:16994')[recipes.get('Enchanting:17181').output_id]>0);
  assert.deepEqual(materials('Tailoring:18560'),{14256:2});
  assert.equal(materials('Tailoring:18445')[recipes.get('Tailoring:18560').output_id],1);
  assert.equal(materials('Leatherworking:19058')[8170],5);
});

test('Forever launch hotfixes update shopping quantities and reagent identities',()=>{
  assert.deepEqual(materials('Alchemy:17635'),{8846:20,13423:6,13468:1,8925:1});
  assert.deepEqual(materials('Alchemy:1250787'),{13463:3,13464:2,8925:1});
  assert.deepEqual(materials('Tailoring:18405'),{14048:5,8170:2,14341:1});
  assert.deepEqual(materials('Cooking:1270635'),{2675:1,2678:1});
  assert.deepEqual(materials('Engineering:1266893'),{2589:1,249409:1});
  const bomb=recipes.get('Engineering:3950');
  assert.equal(bomb.quantity,2);
  assert.equal(bomb.yield_max,4);
});

test('new ritual recipes resolve their teaching items and reagents without assuming cooldowns',()=>{
  const recipesBySpell=new Map(catalog.recipes.map(recipe=>[recipe.spell_id,recipe]));
  for (const [index,output] of [266144,266145,266146,266147,266149,266150].entries()){
    const spell=1277779+index;
    const reagent=266138+index;
    const recipe=recipesBySpell.get(spell);
    assert.equal(recipeItems[266132+index],spell);
    assert.equal(recipe.output_id,output);
    assert.equal(recipe.quantity,1);
    assert.ok(catalog.items[output]);
    assert.equal(materials(recipe.id)[reagent],1);
    assert.equal(catalog.items[reagent].binding,1);
    assert.equal(recipe.requirements.min_skill,300);
    assert.equal(recipe.cooldown_seconds,null);
  }
});

test('the verified device action and single-unit vendor offers stay separate from ordinary recipe records',()=>{
  const data=catalog;
  const action=data.actions.find(row=>row.tool_item_id===15846);
  assert.equal(action.id,'Action:19566');
  assert.equal(action.output_id,15409);
  assert.equal(action.cooldown_seconds,71*3600);
  assert.equal(action.requirements.cooldown_group,791);
  assert.equal(action.requirements.min_skill,250);
  assert.equal(action.seconds_per_craft,25);
  assert.deepEqual(action.materials,[{item:8150,count:1}]);
  assert.ok(data.recipes.some(r=>r.id==='Engineering:19567' && r.output_id===15846));
  assert.equal(data.recipes.some(r=>r.id===action.id),false);
  assert.equal(data.vendors[2320].unitCopper,10);
  assert.equal(data.vendors[159],undefined);
  assert.equal(data.vendors[15846],undefined);
});
