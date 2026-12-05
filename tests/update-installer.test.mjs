import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {access, mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {createUpdateInstaller} from '../desktop/update-install.mjs';

test('detached install errors are consumed once; a missing preparation cannot start an installer',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'goblin-error-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const installer=createUpdateInstaller({userData:dir});
  await writeFile(join(dir,'app-update-install-error.txt'),'Please reopen Goblinworks.\n');
  assert.equal(await installer.readError(),'Please reopen Goblinworks.');
  assert.equal(await installer.readError(),null);
  assert.equal(await installer.deferLaunchDuringInstall(),false);
  await assert.rejects(installer.launch(),/not finished/);
  await assert.rejects(installer.prepare('unneeded.zip','bad version'),/Invalid update version/);
});

test('Windows restores changed files if a later installed file is locked',{skip:process.platform!=='win32'},async t=>{
  const box=await mkdtemp(join(tmpdir(),'goblin-rollback-'));
  t.after(()=>rm(box,{recursive:true,force:true,maxRetries:5,retryDelay:200}));
  const stage=join(box,'staging'), target=join(box,'installed'), src=join(stage,'package','Goblinworks');
  await mkdir(src,{recursive:true});
  await mkdir(target);
  for (const name of ['a.bin','z.bin']) {
    await writeFile(join(src,name),'new');
    await writeFile(join(target,name),'old');
  }
  await writeFile(join(stage,'handed-off'),'1');
  const compiler=join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const helper=join(box,'install.exe'), locker=join(box,'lock.exe');
  function compile(source,output) {
    const result=spawnSync(compiler,['/nologo','/target:exe','/out:'+output,source],{encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.stdout+result.stderr);
  }
  compile(fileURLToPath(new URL('../desktop/update-helpers/InstallWindows.cs',import.meta.url)),helper);
  await writeFile(join(box,'Lock.cs'),`using System.IO; using System.Threading;
    class Lock { static void Main(string[] p) {
      using (var f=File.Open(p[0], FileMode.Open, FileAccess.Read, FileShare.Read)) {
        File.WriteAllText(p[1],"1"); Thread.Sleep(30000);
      }
    }}`);
  compile(join(box,'Lock.cs'),locker);
  // The actual app passes a canonical installation root. Run the fixture with
  // a DOS short TEMP path for staging to exercise mixed path representations.
  const prior=spawnSync(process.execPath,['-e',''],{windowsHide:true});
  assert.equal(prior.status,0);
  const env={...process.env,GOBLIN_UPDATE_STAGE:stage,GOBLIN_UPDATE_TARGET:await realpath(target),
    GOBLIN_UPDATE_RECOVER:'',GOBLIN_UPDATE_ERROR:join(box,'error.txt'),GOBLIN_UPDATE_PARENT:String(prior.pid),GOBLIN_UPDATE_RELAUNCH:'0'};
  const lock=spawn(locker,[join(target,'z.bin'),join(stage,'locked')],{stdio:'ignore',windowsHide:true});
  t.after(()=>{lock.kill();});
  const deadline=Date.now()+10000;
  while (true) {
    try { await access(join(stage,'locked')); break; }
    catch { assert.ok(Date.now()<deadline,'Could not acquire test file lock'); await delay(50); }
  }
  const result=spawnSync(helper,[],{env,windowsHide:true,timeout:30000});
  assert.equal(result.status,1,String(result.stderr));
  const problem=await readFile(env.GOBLIN_UPDATE_ERROR,'utf8');
  assert.match(problem,/z\.bin|another process|access.*denied|sharing violation/i);
  assert.equal(await readFile(join(target,'a.bin'),'utf8'),'old');
  assert.equal(await readFile(join(target,'z.bin'),'utf8'),'old');
  assert.equal(await readFile(join(stage,'previous','a.bin'),'utf8').catch(()=>undefined),'old',problem);
  await assert.rejects(access(join(stage,'handed-off')));
  lock.kill();
  if (lock.exitCode===null && !lock.signalCode) await new Promise(resolve=>lock.once('exit',resolve));
});
