import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createFactoryStore} from '../desktop/factory/storage.mjs';
import {createCharacterImport} from '../desktop/factory/character-import.mjs';
import {parseSavedVariables} from '../desktop/factory/savedvariables-parser.mjs';
import {createAppHandler,home} from '../desktop/http.mjs';

const catalog=JSON.parse(await readFile(new URL('../public/assets/catalog.json',import.meta.url)));
const recipe='Enchanting:17181', epoch=1760000000;
const jsonLua=value=>typeof value==='object' && value!==null ?
  '{'+Object.entries(value).map(([k,v])=>'['+JSON.stringify(k)+']='+jsonLua(v)).join(',')+'}':
  value===null?'nil':JSON.stringify(value);
function obs(update={}) {
  return {guid:'Player-100-Test',name:'Leather',realm:'Fixture Realm',faction:'Horde',region:'EU',level:60,
    race:'Orc',className:'Hunter',goldCopper:1500,observedAt:epoch,
    professions:{Enchanting:{name:'Enchanting',skillLine:333,kind:'primary',skill:300,maxSkill:300,observedAt:epoch,learned:{17181:true}}},
    inventory:{bags:{observedAt:epoch,complete:true,items:[{itemId:8170,quantity:8,binding:'unbound'},{itemId:8170,quantity:3,binding:'soulbound'}]}},...update};
}
function exported(row){return 'GoblinworksAccountData = '+jsonLua({version:1,characters:{[row.guid]:row}});}
async function fixture(t) {
  const temp=await realpath(await mkdtemp(join(tmpdir(),'goblinworks-character-')));
  t.after(()=>rm(temp,{force:true,recursive:true}));
  const root=join(temp,'_forever_'), account=join(root,'WTF','Account','Example');
  const file=join(account,'SavedVariables','Goblinworks.lua');
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,exported(obs()));
  const factory=createFactoryStore({userData:join(temp,'profile')});
  const addon={status:async()=>({folder:join(root,'Interface','AddOns','Goblinworks')})};
  const importer=createCharacterImport({addon,factory,catalog,now:()=>1000*(epoch+3600)});
  t.after(()=>importer.stop());
  return {temp,root,account,file,factory,importer,addon};
}
test('SavedVariables accepts client tables, comments and quoted literals with bounded parse depth',()=>{
  const parsed=parseSavedVariables('GoblinworksAccountData = { ["key"] = { true, [3] = 4, }, -- [1]\n value = "Quoted \\"string\\"", negative = -3, }');
  assert.equal(parsed.key[1],true);assert.equal(parsed.key[3],4);assert.equal(parsed.value,'Quoted "string"');
  for(const body of ['GoblinworksAccountData = os.time()', 'GoblinworksAccountData = {x=1,x=2}',
    'GoblinworksAccountData={ ["__proto__"]={} }','GoblinworksAccountData = {n=1.5}',
    'Other = {}','GoblinworksAccountData={}; Other={}','GoblinworksAccountData='+ '{'.repeat(40)+'}'.repeat(40),
    'GoblinworksAccountData={"unfinished', ' '.repeat(8*1024*1024+1)]) assert.throws(()=>parseSavedVariables(body));
});
test('discover account and character files, require market mapping, preserve manual facts, handle repeated and partial reads',async t=>{
  const {account,file,factory,importer}=await fixture(t);
  const also=join(account,'Fixture Realm','Leather','SavedVariables','Goblinworks.lua');
  await mkdir(dirname(also),{recursive:true});
  await writeFile(also,exported(obs()));
  const status=await importer.sync();
  assert.equal(status.charactersDiscovered,1);assert.equal(status.candidates.length,1);
  assert.equal((await factory.read()).characters.length,0);
  const created=await factory.change(0,'saveCharacter',{character:{name:'Leather',realm:'Fixture Realm',account:'My account label',
    region:'EU',ruleset:'PvP',faction:'Horde',goldCopper:99}});
  const id=created.characters[0].id;
  await factory.change(created.revision,'setOwnership',{id,recipeIds:[recipe],state:'not-learned'});
  const args={key:status.candidates[0].key,ruleset:'PvP',characterId:id};
  await assert.rejects(importer.sync({...args,region:'NA'}),/conflicts/);
  const imported=await importer.sync(args);
  assert.equal(imported.inventoryImported,2);assert.equal(imported.professionsImported,1);
  let profile=await factory.read();
  assert.equal(profile.characters.length,1);assert.equal(profile.characters[0].goldCopper,99);
  assert.equal(profile.characters[0].recipes[recipe],'not-learned');
  assert.equal(profile.characters[0].professions[0].skill,300);
  assert.equal(profile.characters[0].gameAccount,'Example');assert.equal(profile.inventory.length,2);
  assert.ok(profile.lastSuccessfulImport);
  assert.equal((await importer.sync()).inventoryImported,0);
  assert.equal((await factory.read()).revision,profile.revision);
  await writeFile(file,exported(obs({observedAt:epoch+300,professions:{},inventory:{
    bags:{observedAt:epoch+300,complete:false,items:[{itemId:8170,quantity:1,binding:'unbound'}]}}})));
  assert.match((await importer.sync()).warnings.join(' '),/partial/);
  profile=await factory.read();
  assert.equal(profile.inventory.reduce((sum,r)=>sum+r.quantity,0),11);
  assert.equal(profile.characters[0].professions.length,1);
  await writeFile(file,'GoblinworksAccountData = {');
  assert.match((await importer.sync()).warnings.join(' '),/incomplete/);
  assert.equal((await factory.read()).revision,profile.revision);
  await writeFile(file,exported(obs({observedAt:epoch+400,inventory:{bags:{observedAt:epoch+400,complete:true,items:{}}}})));
  await importer.sync();
  assert.deepEqual((await factory.read()).inventory,[]);
});
test('a later game scan cannot overwrite manual stock, mix markets or invalidate reservations',async t=>{
  const {file,importer,factory}=await fixture(t);
  const candidate=(await importer.sync()).candidates[0];
  await importer.sync({key:candidate.key,ruleset:'PvP'});
  let doc=await factory.read();
  const id=doc.characters[0].id, row=doc.inventory.find(e=>e.binding==='unbound');
  assert.equal(doc.characters[0].recipes[recipe],'learned');
  doc=await factory.change(doc.revision,'reservePlan',{planId:'order',label:'Leather kit',allocations:[{inventoryId:row.id,characterId:id,quantity:6}]});
  await writeFile(file,exported(obs({observedAt:epoch+50,inventory:{bags:{observedAt:epoch+50,complete:true,items:{}}}})));
  assert.match((await importer.sync()).warnings.join(' '),/reservation/);
  doc=await factory.read();assert.equal(doc.inventory.find(e=>e.id===row.id).quantity,8);
  doc=await factory.change(doc.revision,'releasePlan',{planId:'order'});
  doc=await factory.change(doc.revision,'saveInventory',{entry:{characterId:id,itemId:8170,quantity:4,location:'bags',binding:'unbound'}});
  await importer.sync();
  doc=await factory.read();assert.equal(doc.inventory.length,1);
  assert.equal(doc.inventory[0].quantity,4);assert.equal(doc.inventory[0].source,'manual');
  await writeFile(file,exported(obs({region:'NA',observedAt:epoch+90})));
  const other=(await importer.sync()).candidates[0];
  assert.ok(other);await importer.sync({key:other.key,ruleset:'PvP'});
  doc=await factory.read();assert.equal(doc.characters.length,2);
  assert.ok(doc.inventory.filter(e=>e.characterId!==id).every(e=>e.market.region==='NA'));
});
test('sync HTTP accepts only local mapping data and does not follow linked SavedVariables',async t=>{
  const {root,account,file,factory,importer}=await fixture(t);
  const handle=createAppHandler({publicDir:'.',service:{},factory,characterImport:importer});
  const post=(value,headers={})=>handle(new Request(home+'api/factory/sync',{method:'POST',
    headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(value)}));
  assert.equal((await (await post({})).json()).installation,root);
  assert.equal((await post({path:file})).status,400);
  assert.equal((await post({},{Origin:'https://example.org'})).status,403);
  const link=join(account,'Fixture','Another','SavedVariables','Goblinworks.lua');
  await mkdir(dirname(link),{recursive:true});
  try{await symlink(file,link,'file');}catch(e){if(e.code==='EPERM')return;throw e;}
  const result=await (await post({})).json();
  assert.match(result.warnings.join(' '),/Linked/);
  assert.equal(result.charactersDiscovered,1);
});
test('a saved complete balance survives later partial coverage and an invalid sibling character',async t=>{
  const {file,importer,factory}=await fixture(t);
  const c=obs();c.inventory.bags.partialAt=epoch+90;
  await writeFile(file,'GoblinworksAccountData='+jsonLua({version:1,characters:{[c.guid]:c,'Player-99-Bad':{guid:'Player-99-Bad'}}}));
  const status=await importer.sync();
  assert.match(status.warnings.join(' '),/record skipped/);
  const matched=await importer.sync({key:status.candidates[0].key,ruleset:'RP'});
  assert.match(matched.warnings.join(' '),/partial/);
  let profile=await factory.read();
  assert.equal(profile.inventory[0].quantity,8);
  assert.equal(profile.observations[0].complete,false);
  assert.equal(profile.observations[0].lastCompleteAt,new Date(epoch*1000).toISOString());
  c.inventory.bags.observedAt=epoch+60;
  c.inventory.bags.items[0].quantity=12;
  await writeFile(file,exported(c));
  await importer.sync();
  profile=await factory.read();assert.equal(profile.inventory[0].quantity,12);
  assert.equal(profile.observations[0].complete,false);
  assert.equal(profile.observations[0].lastCompleteAt,new Date((epoch+60)*1000).toISOString());
});

test('device and recipe timestamps survive incomplete game views and older addon observations',async t=>{
  const {file,factory,importer}=await fixture(t);
  const known=obs(), name='Alchemy', spell=17187;
  known.professions={[name]:{name,kind:'primary',skillLine:171,observedAt:epoch,learned:{[spell]:true},
    cooldowns:{[spell]:epoch+7200},cooldownObservedAt:{[spell]:epoch}}};
  known.deviceCooldowns={15846:{observedAt:epoch,expiresAt:epoch+255600}};
  await writeFile(file,exported(known));
  const {key}=(await importer.sync()).candidates[0];
  await importer.sync({key,ruleset:'PvP'});
  const before=await factory.read();
  assert.equal(before.cooldownRecords.find(r=>r.recipeId==='Alchemy:17187').source,'addon-recipe');
  const device=before.cooldownRecords.find(r=>r.recipeId==='Action:19566');
  assert.equal(device.lastUsedAt,null);
  assert.equal(device.nextAvailableAt,new Date((epoch+255600)*1000).toISOString());
  known.observedAt=known.professions.Alchemy.observedAt=epoch+300;
  known.professions.Alchemy.cooldowns[spell]=epoch+300;
  delete known.professions.Alchemy.cooldownObservedAt;
  known.deviceCooldowns={15846:{observedAt:epoch-30,expiresAt:epoch-30}};
  await writeFile(file,exported(known));await importer.sync();
  const after=await factory.read();
  assert.deepEqual(after.cooldownRecords,before.cooldownRecords);
  assert.equal(after.characters[0].cooldowns['group:310'],new Date((epoch+7200)*1000).toISOString());
});
