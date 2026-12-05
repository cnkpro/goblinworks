import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFactoryStore} from '../../desktop/factory/storage.mjs';

export const catalog=JSON.parse(await readFile(new URL('../../public/assets/catalog.json',import.meta.url)));
export async function makeFactory(t) {
  const userData=await mkdtemp(join(tmpdir(),'goblinworks-four-characters-'));
  t.after(()=>rm(userData,{recursive:true,force:true}));
  const now=Date.now(), stamp=new Date(now).toISOString();
  // Synthetic EU PvP Horde prices. Product IDs and yields come from the packaged catalog.
  const prices={22761:150000,12810:4000,15407:7000,15409:5000,8150:100,12803:130,8171:190,8170:90,16202:80};
  const items=Object.fromEntries(Object.entries(prices).map(([id,unit])=>[id,{
    kind:'c',lowest:unit,listed:50,lots:[[unit,50]],sold:20,value:unit*20}]));
  const market={region:'EU',house_id:113,snapshot_utc:stamp,items,ruleset:'PvP',house:'Horde'};
  const getMarket=()=>market, store=createFactoryStore({userData,catalog,getMarket});
  let doc=await store.read();
  const change=async(action,body)=>doc=await store.change(doc.revision,action,body);
  const scope={region:'EU',realm:'Fixture Realm',ruleset:'PvP',faction:'Horde',account:'Example'};
  const profession=(name,skill)=>({name,kind:'primary',skill,maxSkill:300});
  const readyAt=new Date(now+7200000).toISOString();
  for(const row of [
    {name:'Hunter',professions:[profession('Herbalism',300),profession('Skinning',300)]},
    {name:'Maker',professions:[profession('Alchemy',275),profession('Leatherworking',250)],
      stations:['Tanning Rack'],tools:['Salt Shaker'],cooldowns:{'Action:19566':readyAt}},
    {name:'Textile',professions:[profession('Tailoring',300),profession('Enchanting',300)],tools:['Runed Truesilver Rod']},
    {name:'Banker',roles:['Banker']}
  ])await change('saveCharacter',{character:{...scope,...row,goldCopper:100000}});
  const [hunter,maker,textile,banker]=doc.characters;
  await change('setOwnership',{id:maker.id,recipeIds:['Leatherworking:28474','Leatherworking:19047'],state:'learned'});
  await change('setOwnership',{id:textile.id,recipeIds:['Enchanting:17181'],state:'learned'});
  await change('saveInventory',{entry:{characterId:hunter.id,itemId:8170,quantity:4,strategicReserve:0,
    location:'bags',binding:'unbound',acquisitionUnitCopper:null}});
  const request={id:'belt',recipeId:'Leatherworking:28474',characterId:maker.id,bankerId:banker.id,quantity:1,mode:'manual',
    choices:{12810:{method:'make',recipeId:'Enchanting:17181',characterId:textile.id},
      15407:{method:'make',recipeId:'Leatherworking:19047',characterId:maker.id},
      15409:{method:'make',recipeId:'Action:19566',characterId:maker.id}}};
  const quote={region:'EU',houseId:113,basis:'recent',snapshotUtc:stamp};
  return {change,store,userData,market,quote,request,now,readyAt,hunter,maker,textile,banker,
    get doc(){return doc;},reload:async()=>doc=await store.read(),reopen:()=>createFactoryStore({userData,catalog,getMarket})};
}
