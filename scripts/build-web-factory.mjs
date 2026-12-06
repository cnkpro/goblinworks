import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');

// Ship the same command and validation graph used by Electron. The web build
// supplies the two portable primitives and leaves all filesystem code on desktop.
export async function buildWebFactory(appDir) {
  const target=join(appDir,'factory'), model=join(target,'model');
  await mkdir(model,{recursive:true});
  await cp(join(root,'web/factory'),target,{recursive:true});
  const pending=new Set(['commands.mjs','validation.mjs','warehouse.mjs']);
  for(const name of pending){
    const original=await readFile(join(root,'desktop/factory',name),'utf8');
    const browser=original.replace(/(from\s+')([^']+)(')/g,(_,from,path,end)=>{
      if(path==='node:crypto' || path==='node:util')path='../browser-values.js';
      else if(path.startsWith('../../public/'))path='../../'+path.slice('../../public/'.length);
      else if(/^\.\/[\w-]+\.mjs$/.test(path)){
        pending.add(path.slice(2));
        path=path.replace(/\.mjs$/,'.js');
      }
      else throw new Error('Unsupported web factory dependency in '+name+': '+path);
      return from+path+end;
    });
    await writeFile(join(model,name.replace(/\.mjs$/,'.js')),browser);
  }
}
