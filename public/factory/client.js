// The renderer only exchanges validated documents and commands with the local app.
export function createFactoryClient(request = (...args) => fetch(...args)) {
  const listeners = new Set();
  let pendingRead;
  const client = {
    data:{schemaVersion:1, revision:null, characters:[]},
    error:null, recoveredAt:null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      if (!pendingRead) pendingRead = send('').finally(() => { pendingRead = null; });
      return pendingRead;
    },
    change:(action, payload) => command('/change', {action, payload}),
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
  async function command(path, body) {
    if (client.data.revision === null) await client.load();
    try { return await send(path, {...body, revision:client.data.revision}); }
    catch (error) {
      if (error.status === 409) await client.load();
      throw error;
    }
  }
  return client;
}
export const factoryClient = createFactoryClient();
