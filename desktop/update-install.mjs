import {execFile, spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {access, copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, dirname, join, relative, resolve} from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';

const run = promisify(execFile);
const prefix = '.goblinworks-update-';
const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const helperDir = new URL('./update-helpers/', import.meta.url);

async function optionalRead(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function systemTool(name) {
  return join(process.env.SystemRoot, 'System32', name);
}

function checkEntries(list) {
  for (const entry of list.trimEnd().split(/\r?\n/)) {
    if (!entry || entry.startsWith('/') || /[\\:\x00-\x1f]/.test(entry) || entry.split('/').includes('..')) {
      throw new Error('The update archive has an invalid entry.');
    }
  }
}

async function installation(platform, execPath) {
  const exe = await realpath(execPath);
  if (platform === 'darwin') {
    const target = dirname(dirname(dirname(exe)));
    if (!target.endsWith('.app') || relative(target, exe) !== 'Contents/MacOS/Goblinworks') {
      throw new Error('Open the installed Goblinworks app to update.');
    }
    if (target.includes('/AppTranslocation/')) {
      throw new Error('Move Goblinworks to Applications and open it there to update.');
    }
    const plist = join(target, 'Contents', 'Info.plist');
    const {stdout} = await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', plist]);
    if (stdout.trim() !== 'com.cnkpro.goblinworks') throw new Error('The installed app has a different bundle identifier.');
    return {target, stagingRoot:dirname(target)};
  }
  if (platform === 'win32' && basename(exe).toLowerCase() === 'goblinworks.exe') {
    const target = dirname(exe);
    await access(join(target, 'resources', 'app.asar'));
    // Keep staging on the target volume. Only individual files shipped in the
    // release are replaced; the directory itself might also contain user files.
    return {target, stagingRoot:target};
  }
  throw new Error('Open the installed Windows or macOS app to update.');
}

async function unpack(platform, archive, stage, version) {
  const tar = platform === 'darwin' ? '/usr/bin/tar' : systemTool('tar.exe');
  const {stdout} = await run(tar, ['-tf', archive], {windowsHide:true, maxBuffer:16*1024*1024});
  checkEntries(stdout);
  const expanded = join(stage, 'package');
  await mkdir(expanded);
  if (platform === 'darwin') {
    await run('/usr/bin/ditto', ['-x', '-k', archive, expanded]);
    const bundle = join(expanded, 'Goblinworks.app');
    const plist = join(bundle, 'Contents', 'Info.plist');
    const [identifier, release] = await Promise.all(['CFBundleIdentifier','CFBundleShortVersionString'].map(
      key => run('/usr/libexec/PlistBuddy', ['-c', 'Print :' + key, plist])));
    if (identifier.stdout.trim() !== 'com.cnkpro.goblinworks' || release.stdout.trim() !== version) {
      throw new Error('The downloaded app identity or version differs from the release.');
    }
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
    await access(join(bundle, 'Contents', 'MacOS', 'Goblinworks'));
  } else {
    await run(tar, ['-xf', archive, '-C', expanded], {windowsHide:true});
    const bundle = join(expanded, 'Goblinworks');
    await access(join(bundle, 'Goblinworks.exe'));
    await access(join(bundle, 'resources', 'app.asar'));
    await access(join(bundle, 'resources', 'GoblinworksUpdate.exe'));
    const toc = await readFile(join(bundle, 'WoW Addon','Goblinworks','Goblinworks.toc'), 'utf8');
    if (!toc.split(/\r?\n/).some(line => line.trim() === '## Version: '+version)) {
      throw new Error('The bundled WoW addon version differs from the GitHub release.');
    }
  }
}

export function createUpdateInstaller({userData, platform=process.platform, execPath=process.execPath}) {
  const errorFile = join(userData, 'app-update-install-error.txt');
  const pointer = join(userData, 'app-update-staging.json');
  let prepared;

  async function recordedStage(root) {
    const raw = await optionalRead(pointer);
    if (!raw) return null;
    let record;
    try { record = JSON.parse(raw); } catch { return null; }
    if (typeof record.name !== 'string' || !/^\.goblinworks-update-[A-Za-z0-9]{6}$/.test(record.name)
        || typeof record.key !== 'string' || record.key.length !== 36) return null;
    const directory = join(root, record.name);
    try {
      if (!(await lstat(directory)).isDirectory() || await optionalRead(join(directory,'owner')) !== record.key) return null;
      return directory;
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }

  function running(pid) {
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    try { process.kill(pid, 0); return true; }
    catch (error) { return error.code === 'EPERM'; }
  }

  async function prepare(archivePath, version) {
    if (!versionPattern.test(version)) throw new Error('Invalid update version.');
    if (prepared?.version === version) return;
    const {target, stagingRoot} = await installation(platform, execPath);
    await mkdir(userData, {recursive:true});
    const old = await recordedStage(stagingRoot);
    let recover = false;
    if (old) {
      const handedOff = await optionalRead(join(old,'handed-off'));
      if (handedOff !== null && await optionalRead(join(old,'completed')) === null) {
        const helperPid = Number(await optionalRead(join(old,'helper-pid')));
        if (running(helperPid) || running(Number(handedOff))) {
          throw new Error('Another Goblinworks installation is still finishing.');
        }
        // An abrupt shutdown may have interrupted a Windows multi-file update.
        // Keep the entire backup journal for the next helper to restore on exit.
        recover = platform === 'win32' && await optionalRead(join(old,'files.txt')) !== null;
      }
      if (!recover) await rm(old, {recursive:true, force:true});
    }
    prepared = null;
    let stage;
    try { stage = recover ? old : await mkdtemp(join(stagingRoot, prefix)); }
    catch (error) {
      if (!['EACCES','EPERM','EROFS'].includes(error.code)) throw error;
      throw new Error('Move Goblinworks to a folder you can write to, reopen it there, and check again.');
    }
    try {
      if (recover) {
        await rm(join(stage,'package'),{recursive:true,force:true});
        await rm(join(stage,'helper-pid'),{force:true});
      } else {
        const key = randomUUID();
        await writeFile(join(stage, 'owner'), key, {flag:'wx', mode:0o600});
        await writeFile(pointer+'.tmp', JSON.stringify({name:basename(stage), key}), {mode:0o600});
        await rename(pointer+'.tmp', pointer);
      }
      await unpack(platform, resolve(archivePath), stage, version);
      prepared = {stage, target, version, recover};
    } catch (error) {
      if (!recover) await rm(stage, {recursive:true, force:true});
      throw error;
    }
  }

  async function launch({relaunch=false}={}) {
    if (!prepared) throw new Error('The update has not finished preparing.');
    const {stage, target, recover} = prepared;
    const env = {...process.env, GOBLIN_UPDATE_STAGE:stage, GOBLIN_UPDATE_TARGET:target,
      GOBLIN_UPDATE_RECOVER:recover?'1':'', GOBLIN_UPDATE_PARENT:String(process.pid), GOBLIN_UPDATE_RELAUNCH:relaunch?'1':'0', GOBLIN_UPDATE_ERROR:errorFile};
    const mac = platform === 'darwin';
    let command, args;
    if (mac) {
      const helper = await readFile(new URL('install-mac.sh',helperDir), 'utf8');
      command = '/bin/sh';
      // Paths travel unchanged in environment variables.
      args = ['-c',helper];
    } else {
      // Windows cannot replace a running executable. Run a fresh copy of the
      // trusted, bundled helper outside the installation directory.
      command = join(userData, 'GoblinworksUpdate.exe');
      const temp = command+'.'+randomUUID()+'.tmp';
      await copyFile(join(target,'resources','GoblinworksUpdate.exe'),temp);
      try { await rename(temp,command); } finally { await rm(temp,{force:true}); }
      args = [];
    }
    await writeFile(join(stage,'handed-off'), String(process.pid), {flag:recover?'w':'wx', mode:0o600});
    let child;
    try {
      child = spawn(command, args, {env, cwd:dirname(stage), detached:true, windowsHide:true, stdio:'ignore'});
      await new Promise((ok,fail)=>{child.once('spawn',ok);child.once('error',fail);});
      // A child process may spawn but refuse to execute the helper. Stay open
      // until the helper confirms it is running and waiting for this process.
      const deadline = Date.now()+12_000;
      while (Number(await optionalRead(join(stage,'helper-pid'))) !== child.pid) {
        if (child.exitCode !== null || child.signalCode || Date.now() >= deadline) {
          const reason = (await optionalRead(errorFile))?.trim().slice(0,600);
          throw new Error(reason || 'The system could not start the Goblinworks update installer'+(child.exitCode!==null?' (exit '+child.exitCode+')':'')+'.');
        }
        await delay(50);
      }
      child.unref();
      prepared = null;
    } catch (error) {
      if (child?.pid && child.exitCode === null) child.kill();
      if (recover) await writeFile(join(stage,'handed-off'),'0');
      else await rm(join(stage,'handed-off'), {force:true});
      throw error;
    }
  }

  async function discard() {
    if (prepared && !prepared.recover) await rm(prepared.stage, {recursive:true, force:true});
    prepared = null;
  }

  async function deferLaunchDuringInstall() {
    // The common case does no install-path or package inspection.
    if (!(await optionalRead(pointer))) return false;
    const {stagingRoot} = await installation(platform, execPath);
    const stage = await recordedStage(stagingRoot);
    if (!stage) { await rm(pointer, {force:true}); return false; }
    if (await optionalRead(join(stage,'handed-off')) === null ||
        await optionalRead(join(stage,'completed')) !== null ||
        !running(Number(await optionalRead(join(stage,'helper-pid'))))) return false;
    try {
      await writeFile(join(stage,'reopen'), '1');
      return await optionalRead(join(stage,'handed-off')) !== null && await optionalRead(join(stage,'completed')) === null;
    } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  }

  async function readError() {
    const message = await optionalRead(errorFile);
    if (message !== null) await rm(errorFile, {force:true});
    return message?.trim().slice(0,2000) || null;
  }

  return {prepare, launch, discard, readError, deferLaunchDuringInstall};
}
