// Exercise the real archive, OS helper, process handoff, and resulting app on
// each release runner. All installed files and profile data here are disposable.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {createFactoryStore} from '../desktop/factory/storage.mjs';
import {createUpdateInstaller} from '../desktop/update-install.mjs';

const script = fileURLToPath(import.meta.url);
function run(command, args) {
  const result = spawnSync(command,args,{stdio:'inherit',windowsHide:true,timeout:180000});
  if (result.error) throw result.error;
  assert.equal(result.status, 0, command+' must exit successfully');
}

async function verify(platform, arch) {
  assert.equal(platform, process.platform);
  const repo = dirname(dirname(script));
  const {version} = JSON.parse(await readFile(join(repo,'package.json'),'utf8'));
  const mac = platform === 'darwin';
  const zip = join(repo,'release',`Goblinworks-${version}-${mac?'macOS':'Windows'}-${arch}.zip`);
  const bundle = 'Goblinworks'+(mac?'.app':'');
  const packaged = join(repo,'release','unpacked',platform+'-'+arch,bundle);
  // Include shell metacharacters and spaces in real paths on both operating systems.
  const sandbox = await mkdtemp(join(tmpdir(),"Goblin & friends' "));
  const installed = join(sandbox,bundle);
  const profile = join(sandbox, 'test profile');
  const extras = mac?sandbox:installed;
  const asar = mac?join('Contents','Resources','app.asar'):join('resources','app.asar');
  const exe = join(installed,...(mac?['Contents','MacOS','Goblinworks']:['Goblinworks.exe']));
  const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
  try {
    await mkdir(profile);
    if (mac) run('/usr/bin/ditto',[packaged,installed]);
    else await cp(packaged,installed,{recursive:true});
    const expected = sha(await readFile(join(packaged,asar)));
    await writeFile(join(installed,asar),'previous app contents for the installation test');
    await writeFile(join(extras,'friends personal notes.txt'),'preserve');
    await writeFile(join(profile,'saved settings.txt'),'preserve');
    const factory = createFactoryStore({userData:profile});
    const roster = await factory.change(0,'saveCharacter',{character:{
      account:'Smoke', name:'Testing', realm:'Example', region:'EU', ruleset:'PvP', faction:'Horde',
    }});
    const ownership = await factory.change(roster.revision,'setOwnership',{
      id:roster.characters[0].id, recipeIds:['Cooking:2538'], state:'learned',
    });
    const stock = await factory.change(ownership.revision,'saveInventory',{entry:{
      characterId:roster.characters[0].id,itemId:8170,location:'warehouse',binding:'unbound',
      quantity:5,strategicReserve:1,acquisitionUnitCopper:20,
    }});
    const beforeUpdate = await factory.change(stock.revision,'reservePlan',{planId:'smoke',label:'Update test',
      allocations:[{inventoryId:stock.inventory[0].id,characterId:roster.characters[0].id,quantity:3}]});
    // Only the child waits for the helper handshake. The helper must then
    // detect that child's real exit before replacing the app.
    run(process.execPath,[script,'--stage',profile,exe,zip,version]);
    const until = Date.now()+120000;
    const installer = createUpdateInstaller({userData:profile,execPath:exe});
    const stagingRoot = mac?sandbox:installed;
    while ((await readdir(stagingRoot)).some(name=>name.startsWith('.goblinworks-update-'))) {
      const problem = await installer.readError();
      if (problem) throw new Error(problem);
      assert.ok(Date.now()<until,'Detached update helper did not finish.');
      await delay(250);
    }
    assert.equal(sha(await readFile(join(installed,asar))),expected);
    assert.deepEqual(await createFactoryStore({userData:profile}).read(), beforeUpdate);
    assert.equal(await readFile(join(profile,'saved settings.txt'),'utf8'),'preserve');
    assert.equal(await readFile(join(extras,'friends personal notes.txt'),'utf8'),'preserve');
    // The full packaged smoke checks game-addon installation and setup too.
    run(exe,['--smoke-test']);
    console.log('Verified native archive update, preserved user files and launched the replaced app.');
  } finally { await rm(sandbox,{recursive:true,force:true,maxRetries:5,retryDelay:300}); }
}

if (process.argv[2] === '--stage') {
  const [, , ,userData,execPath,archive,version] = process.argv;
  const installer = createUpdateInstaller({userData,execPath});
  await installer.prepare(archive,version);
  await installer.launch({relaunch:false});
} else {
  await verify(process.argv[2],process.argv[3]);
}
