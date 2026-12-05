import {maxFactoryBytes} from './validation.mjs';

// Leave room for the command envelope around a full-size exported document.
const maxBodyBytes = maxFactoryBytes + 1024;
const failure = (status, message) => Object.assign(new Error(message), {status});

async function readEnvelope(request) {
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) throw failure(413, 'Factory import is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw failure(400, 'A factory command is required.');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel();
        throw failure(413, 'Factory import is too large.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  try {
    const body = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks, size)));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* Invalid encoding or malformed JSON is an invalid command. */ }
  throw failure(400, 'Invalid factory JSON.');
}

export async function handleFactory({request, pathname, factory, characterImport, json}) {
  const origin = request.headers.get('Origin');
  if ((origin && origin !== 'app://goblinworks') || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return json({error:'Application request required.'}, 403);
  }
  if (!factory) return json({error:'Local factory storage is unavailable.'}, 503);
  try {
    if (pathname === '/api/factory/revision') {
      if (!['GET','HEAD'].includes(request.method)) return json({error:'Use GET to read the revision.'},405);
      return json({revision:await factory.revision()});
    }
    if (pathname === '/api/factory' && ['GET', 'HEAD'].includes(request.method)) {
      const response = json(await factory.read());
      const recovery = factory.recovery?.();
      if (recovery) response.headers.set('X-Factory-Recovered', recovery.recoveredAt);
      return response;
    }
    if (pathname === '/api/factory/sync-status' || pathname === '/api/factory/sync') {
      if (!characterImport) return json({error:'Character import is unavailable.'},503);
      if (pathname.endsWith('sync-status')) {
        if (!['GET','HEAD'].includes(request.method)) return json({error:'Use GET to read import status.'},405);
        return json(await characterImport.status());
      }
      if (request.method!=='POST') return json({error:'Use POST to import game observations.'},405);
      if (request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json') return json({error:'Expected JSON.'},415);
      return json(await characterImport.sync(await readEnvelope(request)));
    }
    const commands = {
      '/api/factory/change':['revision', 'action', 'payload'],
      '/api/factory/restore':['revision', 'document'],
      '/api/factory/restore-backup':['revision'],
    };
    const keys = commands[pathname];
    if (!keys) return json({error:'Unknown factory route.'}, 404);
    if (request.method !== 'POST') return json({error:'A POST request is required.'}, 405);
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
      return json({error:'Expected JSON.'}, 415);
    }
    const body = await readEnvelope(request);
    if (!keys.every(k => Object.hasOwn(body,k)) || Object.keys(body).length !== keys.length ||
        !Number.isSafeInteger(body.revision) || body.revision < 0) throw failure(400, 'Invalid factory command or revision.');
    if (pathname.endsWith('/restore-backup')) return json(await factory.restoreBackup(body.revision));
    if (pathname.endsWith('/restore')) return json(await factory.restore(body.revision,body.document));
    return json(await factory.change(body.revision,body.action,body.payload));
  } catch (error) {
    const status = error.status || error.statusCode;
    if ([400,404,409,413,422,503].includes(status)) return json({error:error.message}, status);
    console.warn('Local factory operation failed:', error.message);
    return json({error:'Could not read or write local factory data.'}, 500);
  }
}
