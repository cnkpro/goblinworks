import {lstat} from 'node:fs/promises';
import {connectedRoot,discoverFiles,readSavedFile} from './savedvariables-files.mjs';
import {attachCharacter,createObservationIndex,findMapped,gameObservation,mergeObservation} from './observations.mjs';
import {fields,id,object,oneOf,requireValue} from './values.mjs';

const blank=()=>({connected:false,installation:null,lastSuccessfulImport:null,charactersDiscovered:0,
  professionsImported:0,recipesImported:0,inventoryImported:0,warnings:[],candidates:[]});

export function createCharacterImport({addon,factory,catalog,now=Date.now}) {
  const index=createObservationIndex(catalog), cache=new Map();
  let current=blank(), running, timer, stopped=false;
  async function status() {
    const {folder}=await addon.status();
    const root=connectedRoot(folder);
    const state=current.installation===root?current:blank();
    return {...state,installation:root,connected:!!root,lastSuccessfulImport:(await factory.read()).lastSuccessfulImport??null};
  }
  async function scan(mapping) {
    const scanTime=now(), root=connectedRoot((await addon.status()).folder);
    const result={...blank(),installation:root,connected:!!root};
    if (!root) {cache.clear();current=result;return status();}
    const {files,warnings}=await discoverFiles(root);
    result.warnings.push(...warnings);
    const present=new Set(files.map(x=>x.file));
    for(const key of cache.keys())if(!present.has(key))cache.delete(key);
    const records=[];
    for(const {file,account} of files) {
      try {
        const stat=await lstat(file);
        const signature=[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
        let cached=cache.get(file);
        if(!cached || cached.signature!==signature) {
          const raw=await readSavedFile(file);
          requireValue(raw.version===1,'Unsupported game export version.');
          const all=Object.entries(object(raw.characters,'Exported characters'));
          requireValue(all.length<=200,'Too many characters in game export.');
          cached={signature,data:[],warnings:[]};
          for(const [guid,row] of all){
            try {cached.data.push(gameObservation(account,guid,row,scanTime));}
            catch(error){cached.warnings.push(account+' · Character record skipped: '+error.message);}
          }
          cache.set(file,cached);
        }
        records.push(...cached.data);result.warnings.push(...cached.warnings);
      } catch(error){result.warnings.push(account+' · '+error.message);cache.delete(file);}
    }
    const keys=new Set(records.map(r=>r.key));
    result.charactersDiscovered=keys.size;
    if(mapping)requireValue(keys.has(mapping.key),'This character observation is no longer available.',404);
    // Duplicate files may have fresh observations for different locations. Each location
    // and profession advances on its own timestamp, independent of discovery order.
    records.sort((a,b)=>a.observedAt.localeCompare(b.observedAt));
    const pending=new Map(), latest=new Map();
    for(const row of records)latest.set(row.key,row);
    const doc=await factory.mutate(null,draft=>{
      for(const obs of records) {
        let c=findMapped(draft,obs);
        if(mapping?.key===obs.key) {
          if(!c)c=attachCharacter(draft,latest.get(obs.key),mapping);
          else requireValue(c.ruleset===mapping.ruleset && (!mapping.region || c.region===mapping.region) &&
            (!mapping.characterId || c.id===mapping.characterId),'The observation is already mapped to a different character or market.',409);
        }
        if(!c) {
          const {key,account,name,realm,region,faction}=latest.get(obs.key);
          pending.set(key,{key,account,name,realm,region,faction});continue;
        }
        mergeObservation(draft,c,obs,index,result,scanTime);
      }
    });
    result.candidates=[...pending.values()];
    for(const obs of latest.values()) {
      if(scanTime-Date.parse(obs.observedAt)>86400000)result.warnings.push(obs.name+' · last game observation is over 24 hours old.');
    }
    for(const s of doc.observations) {
      const c=doc.characters.find(row=>row.id===s.characterId);
      if(!c || c.archived)continue;
      if(s.conflictAt)result.warnings.push(c.name+' · '+s.location+' is on hold after a stock discrepancy. Review reservations and import again.');
      if(!s.complete)result.warnings.push(c.name+' · '+s.location+' scan was partial. Earlier stock is retained.');
      if(scanTime-Date.parse(s.observedAt)>86400000)result.warnings.push(c.name+' · '+s.location+' was last observed over 24 hours ago.');
    }
    if(!files.length)result.warnings.push('No Goblinworks SavedVariables file found. Open the game with the addon enabled, then reload the UI or log out.');
    result.warnings=[...new Set(result.warnings)].slice(0,100);
    result.lastSuccessfulImport=doc.lastSuccessfulImport;
    current=result;
    return result;
  }
  function sync(body={}) {
    fields(body,['key','ruleset','region','characterId'],'Character import');
    const mapping=Object.keys(body).length?body:null;
    if(mapping) {
      requireValue(typeof mapping.key==='string' && /^[a-f0-9]{64}$/.test(mapping.key),'Invalid character observation.');
      oneOf(mapping.ruleset,['PvP','PvE','RP','RP-PvP'],'mapped ruleset');
      if(mapping.region!=null)oneOf(mapping.region,['EU','NA'],'mapped region');
      if(mapping.characterId!=null)id(mapping.characterId,'Character ID');
    }
    if(stopped)return status();
    if(running) return mapping?running.catch(()=>{}).then(()=>sync(body)):running;
    running=scan(mapping).catch(error=>{current={...current,warnings:[error.message]};throw error;}).finally(()=>{running=null;});
    return running;
  }
  function automatic(){sync().catch(error=>console.warn('Character import:',error.message));}
  return {status,sync,start(){if(!timer&&!stopped){automatic();timer=setInterval(automatic,60_000);timer.unref?.();}},
    async stop(){stopped=true;clearInterval(timer);await running?.catch(()=>{});cache.clear();}};
}
