import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, access, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createSoftwareUpdates} from '../desktop/software-updates.mjs';

const version = '1.1.0-alpha.4';
const next = {version:'1.1.0-alpha.5'};

test('parallel checks stage one update and normal quit hands it off exactly once', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'goblinworks-update-test-'));
  t.after(()=>rm(cacheDir,{recursive:true,force:true}));
  const archive = join(cacheDir,'bundle.zip'), calls = [];
  const source = {
    find:async current=>{calls.push(current);return next;},
    download:async(release,folder)=>{assert.equal(folder,cacheDir);calls.push(release);await writeFile(archive,'fixture');return archive;},
  };
  const installer = {
    readError:async()=>null, prepare:async(file,tag)=>{await access(file);calls.push(tag);},
    launch:async options=>{calls.push(options);},
  };
  const updates = createSoftwareUpdates({version, source, installer, cacheDir});
  await Promise.all([updates.start(),updates.check(),updates.checkDue()]);
  assert.equal(updates.status().phase,'ready');
  assert.equal(updates.status().target,next.version);
  await assert.rejects(access(archive),{code:'ENOENT'});
  await updates.check();
  await Promise.all([updates.stop(),updates.stop({relaunch:true})]);
  assert.deepEqual(calls,[version,next,next.version,{relaunch:false}]);
});

test('restart during preparation finishes the verified stage before installation',async t=>{
  const cacheDir=await mkdtemp(join(tmpdir(),'goblinworks-prepare-'));
  t.after(()=>rm(cacheDir,{recursive:true,force:true}));
  const file=join(cacheDir,'bundle.zip');
  await writeFile(file,'test');
  const prepared=Promise.withResolvers(),started=Promise.withResolvers();
  let option;
  const updates=createSoftwareUpdates({version,cacheDir,source:{find:()=>next,download:()=>file},
    installer:{prepare:async()=>{started.resolve();await prepared.promise;},launch:async o=>{option=o;}}});
  const run=updates.check();
  await started.promise;
  const stop=updates.stop({relaunch:true});
  assert.equal(option,undefined);
  prepared.resolve();
  await Promise.all([run,stop]);
  assert.deepEqual(option,{relaunch:true});
});

test('quit cancels a download and leaves installation untouched',async()=>{
  const started=Promise.withResolvers();
  let installed=false;
  const source={find:()=>next,download:(_release,_folder,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    started.resolve();
  })};
  const u=createSoftwareUpdates({version,source,installer:{prepare:()=>{installed=true;},launch:()=>{installed=true;}}});
  const active=u.check();await started.promise;
  await u.stop();await active;
  assert.equal(installed,false);
});

test('failed lookups retry on schedule, current releases check hourly, source runs stay inactive',async()=>{
  let now=0,calls=0;
  const source={find:()=>{if(++calls===1)throw Error('GitHub unavailable');return null;}};
  const u=createSoftwareUpdates({version,source,now:()=>now,installer:{readError:()=>null}});
  await u.start();
  assert.equal(u.status().phase,'error');
  now+=14*60000;await u.checkDue();assert.equal(calls,1);
  now+=60000;await u.checkDue();assert.equal(u.status().phase,'current');
  now+=59*60000;await u.checkDue();assert.equal(calls,2);
  now+=60000;await u.checkDue();assert.equal(calls,3);
  await u.stop();
  const off=createSoftwareUpdates({version,source,enabled:false});
  await off.start();await off.checkDue();await off.stop();
  assert.equal(off.status().phase,'unavailable');assert.equal(calls,3);
});

test('a deferred installer failure remains visible before an automatic retry',async()=>{
  let now=0,calls=0;
  const u=createSoftwareUpdates({
    source:{find:()=>{calls++;return null;}},
    installer:{readError:()=> 'Could not write to the app folder.'},
    version,now:()=>now,
  });
  await u.start();
  assert.equal(u.status().phase,'error');
  assert.match(u.status().message,/app folder/);
  await u.checkDue();assert.equal(calls,0);
  now=15*60000;await u.checkDue();assert.equal(calls,1);
  assert.equal(u.status().phase,'current');
  await u.stop();
});
