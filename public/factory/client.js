// Both platforms expose the same validated factory commands to the renderer.
export function createFactoryClient(request = (...args) => fetch(...args)) {
  const listeners = new Set();
  let pendingRead, pendingCheck;
  const client = {
    data:{schemaVersion:4, revision:null, characters:[], chainPlans:[],orders:[],operationsSettings:{},cooldownRecords:[],stockConfirmedAt:{}, inventory:[], reservations:[], observations:[], lastSuccessfulImport:null},
    error:null, recoveredAt:null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      if (!pendingRead) pendingRead = send('').finally(() => { pendingRead = null; });
      return pendingRead;
    },
    refresh() {
      if (client.data.revision===null || pendingRead) return client.load();
      if (!pendingCheck) pendingCheck=(async()=>{
        const response=await request('/api/factory/revision');
        if(!response.ok)throw new Error('Could not check the local factory revision.');
        const {revision}=await response.json();
        if(!Number.isSafeInteger(revision))throw new Error('Invalid local factory revision.');
        return revision>client.data.revision ? client.load() : client.data;
      })().finally(()=>{pendingCheck=null;});
      return pendingCheck;
    },
    change:(action, payload, expectedRevision) => command('/change', {action, payload}, expectedRevision),
    restore:document => command('/restore', {document}),
    restoreBackup:() => command('/restore-backup', {}),
  };
  async function send(path, body) {
    let result;
    try {
      const response = await request('/api/factory' + path, body && {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
      });
      if (!path) client.recoveredAt = response.headers.get('X-Factory-Recovered');
      const value = await response.json();
      if (!response.ok) throw Object.assign(new Error(value.error || 'Factory request failed.'), {status:response.status});
      if (!Number.isSafeInteger(value.revision) || !Array.isArray(value.characters)) throw new Error('Invalid local factory response.');
      if (client.data.revision === null || value.revision >= client.data.revision) client.data = value;
      client.error = null;
      result = client.data;
    } catch (error) {
      client.error = error.message;
      throw error;
    } finally { for (const listener of listeners) listener(client.data); }
    return result;
  }
  async function command(path, body, expectedRevision) {
    if (client.data.revision === null) await client.load();
    try { return await send(path, {...body, revision:expectedRevision??client.data.revision}); }
    catch (error) {
      if (error.status === 409) await client.load();
      throw error;
    }
  }
  return client;
}
const web=globalThis.document?.documentElement?.dataset.platform==='web';
export const factoryClient = createFactoryClient(web?async(...args)=>{
  const {browserFactoryRequest}=await import('./browser-storage.js');
  return browserFactoryRequest(...args);
}:undefined);
