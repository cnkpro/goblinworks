import {profileStorageKey} from '../platform.js';

let opening;
const name=profileStorageKey('goblinworks-factory:'+new URL('../',import.meta.url).pathname);
const storeName='profile';

function database() {
  if(!opening){
    opening=new Promise((resolve,reject)=>{
      const request=indexedDB.open(name,1);
      request.onupgradeneeded=()=>request.result.createObjectStore(storeName);
      request.onsuccess=()=>{
        const db=request.result;
        db.onversionchange=()=>{db.close();opening=null;};
        resolve(db);
      };
      request.onerror=()=>reject(request.error);
    }).catch(error=>{opening=null;throw error;});
  }
  return opening;
}

export async function readRecord(key) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName);
    const request=tx.objectStore(storeName).get(key);
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error || new Error('Reading the browser factory was interrupted.'));
  });
}

// Async price lookups run before opening this transaction. Check the revision
// again under the write lock so a second tab cannot overwrite a newer profile.
export async function commitProfile(expected,previous,next) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,'readwrite'), store=tx.objectStore(storeName);
    let conflict;
    const revision=store.get('revision');
    revision.onsuccess=()=>{
      if((revision.result??0)!==expected){
        conflict=Object.assign(new Error('Factory data changed in another tab. Refresh and retry.'),{status:409});
        tx.abort();
        return;
      }
      if(next){
        store.put(previous,'previous');
        store.put(next,'current');
        store.put(next.revision,'revision');
      }
    };
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(conflict || tx.error || new Error('Saving the browser factory was interrupted.'));
  });
}
