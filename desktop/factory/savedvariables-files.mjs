import {constants} from 'node:fs';
import {lstat,open,opendir,realpath} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {maxSavedBytes,parseSavedVariables} from './savedvariables-parser.mjs';

export function connectedRoot(folder) {
  if (!folder) return null;
  let root=resolve(folder);
  for (const name of ['goblinworks','addons','interface']) {
    if (basename(root).toLowerCase()!==name) return null;
    root=dirname(root);
  }
  return basename(root).toLowerCase()==='_forever_'?root:null;
}

export async function discoverFiles(root) {
  const files=[], warnings=[];
  let visited=0, totalBytes=0;
  // Never descend through links, unrelated addons, or arbitrary nested directories.
  async function children(path) {
    try {
      if ((await realpath(path))!==path) throw new Error('Linked directory skipped.');
      const stat=await lstat(path);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return [];
      const names=[];
      for await (const entry of await opendir(path)) {
        if (++visited>15000) throw new Error('Too many game profile directories to inspect.');
        if (entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith('.')) names.push(entry.name);
      }
      return names;
    } catch (e) {
      if (e.code==='ENOENT') return [];
      throw e;
    }
  }
  async function add(folder,account) {
    const file=join(folder,'SavedVariables','Goblinworks.lua');
    try {
      const stat=await lstat(file);
      if (stat.isSymbolicLink() || !stat.isFile() || await realpath(file)!==file) throw new Error('Linked or irregular file skipped.');
      if (stat.size>maxSavedBytes) throw new Error('SavedVariables file exceeds 8 MiB.');
      if (files.length>=256 || totalBytes+stat.size>64*1024*1024) throw new Error('SavedVariables collection exceeds its scan limit.');
      totalBytes+=stat.size;
      files.push({file,account});
    } catch (e) {
      if (e.code!=='ENOENT') warnings.push(account+': '+e.message);
    }
  }
  const accounts=join(root,'WTF','Account');
  for (const account of await children(accounts)) {
    const base=join(accounts,account);
    await add(base,account);
    for (const realm of await children(base)) {
      if (realm.toLowerCase()==='savedvariables') continue;
      for (const character of await children(join(base,realm))) await add(join(base,realm,character),account);
    }
  }
  return {files,warnings};
}

export async function readSavedFile(file) {
  const handle=await open(file,constants.O_RDONLY | (constants.O_NOFOLLOW||0));
  try {
    const before=await handle.stat();
    if (!before.isFile() || before.size>maxSavedBytes) throw new Error('Unusable SavedVariables file.');
    const bytes=Buffer.alloc(before.size);
    let offset=0;
    while (offset<bytes.length) {
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) throw new Error('File changed while being read. Try again after logout.');
      offset+=bytesRead;
    }
    const after=await handle.stat();
    if (before.size!==after.size || before.mtimeMs!==after.mtimeMs || await realpath(file)!==file) throw new Error('File changed while being read.');
    return parseSavedVariables(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  } finally {await handle.close();}
}
