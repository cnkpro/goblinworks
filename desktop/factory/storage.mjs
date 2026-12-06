import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,open,mkdir,readFile,rename,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {applyChange} from './commands.mjs';
import {confirmTransferCatalog} from './warehouse.mjs';
import {emptyFactory,maxFactoryBytes,problem,requireValue,schemaVersion,validateFactory,whole} from './validation.mjs';
export {findCharacter} from './commands.mjs';

async function readJson(path, fallback) {
  try {
    const info=await stat(path);
    requireValue(info.isFile() && info.size<=maxFactoryBytes,'Factory file exceeds its size limit.',413);
    const bytes=await readFile(path);
    requireValue(bytes.byteLength<=maxFactoryBytes,'Factory file exceeds its size limit.',413);
    try { return JSON.parse(bytes.toString('utf8')); }
    catch { throw problem('Factory file contains malformed JSON.'); }
  } catch(error) {
    if(error.code==='ENOENT') return fallback;
    throw error;
  }
}

// The temp file lives beside its destination so the final rename is on the same volume.
async function atomicJson(path, value) {
  const serialized=JSON.stringify(value);
  requireValue(Buffer.byteLength(serialized)<=maxFactoryBytes,'Factory document exceeds its size limit.',413);
  const temp=path+'.'+randomUUID()+'.tmp';
  try {
    const writer=await open(temp,'wx',0o600);
    try { await writer.writeFile(serialized);await writer.sync(); }
    finally { await writer.close(); }
    await rename(temp,path);
  } finally { await rm(temp,{force:true}); }
}

export function createFactoryStore({userData,catalog,getMarket,onChange}) {
  const directory=join(userData,'factory');
  const live=join(directory,'profile.json'), previous=join(directory,'previous.json');
  let current, recovery=null, queue=Promise.resolve();

  function enqueue(task) {
    const run=queue.then(task);
    queue=run.catch(()=>{});
    return run;
  }
  async function load() {
    if(current) return current;
    let raw;
    let damaged;
    try {
      raw=await readJson(live,undefined);
      if(raw!==undefined) {
        const loaded=validateFactory(raw);
        if(raw.schemaVersion!==loaded.schemaVersion) {
          // Keep original bytes and revision for each additive schema upgrade.
          const original=join(directory,'profile-schema-'+raw.schemaVersion+'.json');
          try { await copyFile(live,original,constants.COPYFILE_EXCL); }
          catch(error) { if(error.code!=='EEXIST')throw error; }
          await atomicJson(live,loaded);
        }
        current=loaded;
        return current;
      }
    } catch(error) {
      // A newer app may understand this document. Never roll it back on opening.
      if(Number.isInteger(raw?.schemaVersion) && raw.schemaVersion>schemaVersion)throw error;
      // Filesystem errors (permissions, I/O) and oversize files require user intervention.
      if(![400,409].includes(error.status))throw error;
      damaged=error;
    }
    const saved=await readJson(previous,undefined);
    if(saved===undefined) {
      if(damaged)throw damaged;
      current=emptyFactory();
      return current;
    }
    const restored=validateFactory(saved);
    const preservedFile=damaged?'profile-damaged-'+randomUUID()+'.json':null;
    if(preservedFile)await copyFile(live,join(directory,preservedFile),constants.COPYFILE_EXCL);
    await atomicJson(live,restored);
    current=restored;
    recovery={recoveredAt:new Date().toISOString(),preservedFile};
    return current;
  }
  function commit(expected,operation) {
    return enqueue(async()=>{
      const old=await load();
      // A null expectation is reserved for trusted in-process import operations.
      if(expected!==null) {
        whole(expected,'Expected revision');
        requireValue(expected===old.revision,'Factory data changed. Refresh and retry.',409);
      }
      const updated=structuredClone(old);
      const replacement=await operation(updated);
      const next=validateFactory(replacement??updated);
      next.revision=old.revision;
      if(isDeepStrictEqual(next,old))return structuredClone(old);
      next.revision=whole(old.revision+1,'Revision');
      requireValue(Buffer.byteLength(JSON.stringify(next))<=maxFactoryBytes,'Factory document exceeds its size limit.',413);
      await mkdir(directory,{recursive:true,mode:0o700});
      // If either write fails, the committed live document and in-memory revision still agree.
      await atomicJson(previous,old);
      await atomicJson(live,next);
      current=next;
      onChange?.();
      return structuredClone(current);
    });
  }
  return {
    read:()=>enqueue(async()=>structuredClone(await load())),
    revision:()=>enqueue(async()=>(await load()).revision),
    recovery:()=>structuredClone(recovery),
    change(expected,action,payload) {
      whole(expected,'Expected revision');
      return commit(expected,doc=>applyChange(doc,action,payload,catalog,getMarket));
    },
    restore(expected,document) {
      whole(expected,'Expected revision');
      return commit(expected,()=>{
        const restored=validateFactory(document);
        confirmTransferCatalog(restored,restored.reservations,catalog);
        return restored;
      });
    },
    restoreBackup(expected) {
      whole(expected,'Expected revision');
      return commit(expected,async()=>{
        const saved=await readJson(previous,null);
        requireValue(saved,'No previous factory backup is available.',404);
        return validateFactory(saved);
      });
    },
    mutate:commit,
  };
}
