import {applyChange} from './model/commands.mjs';
import {emptyFactory,validateFactory,maxFactoryBytes,requireValue,whole} from './model/validation.mjs';
import {confirmTransferCatalog} from './model/warehouse.mjs';
import {isDeepStrictEqual} from './browser-values.js';
import {readRecord,commitProfile} from './browser-db.js';
import {marketStatusUrl,marketBookUrl} from '../platform.js';
import {createDepthReader} from '../market-depth.js';

const reader=createDepthReader();
let catalogPromise;
const current=async()=>validateFactory((await readRecord('current'))??emptyFactory());

async function fetchJSON(url,options){
  const response=await fetch(url,options);
  if(!response.ok)throw new Error('Could not load '+url+' ('+response.status+').');
  return response.json();
}
function catalog(){
  catalogPromise??=fetchJSON(new URL('../assets/catalog.json',import.meta.url)).catch(error=>{catalogPromise=null;throw error;});
  return catalogPromise;
}
function shoppingFor(action,payload,doc) {
  if(action==='saveChain')return payload.result?.shopping;
  if(action==='approveOrder')return doc.chainPlans.find(p=>p.id===payload.planId)?.result.shopping;
  if(action==='repriceOrder')return doc.orders.find(o=>o.id===payload.id)?.original.shopping;
}
async function marketFor(region,id,shopping){
  const status=await fetchJSON(marketStatusUrl(),{cache:'no-cache'});
  const header=status.markets.find(m=>m.region===region && m.house_id===id);
  if(!header?.revision)return null;
  const book=await fetchJSON(marketBookUrl(header),{cache:'no-cache'});
  requireValue(book.region===region && book.house_id===id && book.snapshot_utc===header.snapshot_utc &&
    (!book.revision || book.revision===header.revision),'Market update in progress. Refresh the plan and retry.',409);
  const extended=(shopping||[]).filter(row=>{
    if(row.method!=='auction')return false;
    const item=book.items[row.itemId];
    if(item?.kind!=='c'||!item.lots)return false;
    const visible=item.lots.reduce((sum,[,count])=>sum+count,0);
    return visible<Math.min(row.quantity,item.listed);
  }).map(row=>row.itemId);
  if(extended.length)await reader.get(region,id,book,extended);
  return reader.withCachedDepth(book);
}

async function change(path,body) {
  const old=await current();
  whole(body.revision,'Expected revision');
  requireValue(body.revision===old.revision,'Factory data changed. Refresh and retry.',409);
  let candidate;
  if(path==='/restore-backup'){
    candidate=await readRecord('previous');
    requireValue(candidate,'No previous factory backup is available.',404);
  }else if(path==='/restore'){
    candidate=validateFactory(body.document);
    confirmTransferCatalog(candidate,candidate.reservations,await catalog());
  }else{
    requireValue(path==='/change','Unknown factory command.',404);
    candidate=structuredClone(old);
    const shopping=shoppingFor(body.action,body.payload,old);
    await applyChange(candidate,body.action,body.payload,await catalog(),(region,id)=>marketFor(region,id,shopping));
  }
  const next=validateFactory(candidate);
  next.revision=old.revision;
  const changed=!isDeepStrictEqual(old,next);
  if(changed){
    next.revision=whole(old.revision+1,'Revision');
    requireValue(new TextEncoder().encode(JSON.stringify(next)).byteLength<=maxFactoryBytes,'Factory document exceeds its size limit.',413);
  }
  await commitProfile(old.revision,old,changed?next:null);
  return next;
}

export async function browserFactoryRequest(url,options) {
  try {
    let value;
    const path=url.slice('/api/factory'.length);
    if(!options){
      value=path==='/revision'?{revision:(await readRecord('revision'))??0}:await current();
    }else{
      value=await change(path,JSON.parse(options.body));
    }
    return Response.json(value);
  }catch(error){
    let message=error.message;
    if(error.name==='QuotaExceededError')message='Browser storage is full. Export your factory and free up space before saving again.';
    if(error.name==='SecurityError'||error.name==='InvalidStateError')message='Allow storage for this site to use My Factory in this browser.';
    return Response.json({error:message},{status:error.status??500});
  }
}
