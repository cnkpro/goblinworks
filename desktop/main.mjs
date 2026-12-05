import {app, BrowserWindow, dialog, Menu, nativeImage, powerMonitor, protocol, session, shell, Tray} from 'electron';
import {mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, relative, resolve, sep} from 'node:path';
import {createCharacterImport} from './factory/character-import.mjs';
import {createFactoryStore} from './factory/storage.mjs';
import {createDepthReader} from './markets/depth.mjs';
import {createAddonBridge} from './addon-bridge.mjs';
import {createMarketService} from './markets/index.mjs';
import {createSoftwareUpdates} from './software-updates.mjs';
import {createUpdateSource} from './update-source.mjs';
import {createUpdateInstaller} from './update-install.mjs';
import {createAppHandler, home, isDocument, isSourceLink} from './http.mjs';

const smoke = process.argv.includes('--smoke-test');
app.setName('Goblinworks');
app.enableSandbox();
const smokeDir = smoke ? mkdtempSync(join(tmpdir(), 'goblinworks-smoke-')) : null;
if (smokeDir) app.setPath('userData', smokeDir);
const userData = app.getPath('userData');
const preferences = join(userData, 'desktop-preferences.json');

protocol.registerSchemesAsPrivileged([{
  scheme:'app',
  privileges:{standard:true, secure:true, supportFetchAPI:true, corsEnabled:true},
}]);

let mainWindow, tray, service, addon, characterImport, choosingFolder = false, quitting = false, keepUpdating = false;
let software, relaunchAfterUpdate = false, shutdownComplete = false;
function showWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}
function quit() { app.quit(); }

function restartForUpdate() {
  if (quitting || software?.status().phase !== 'ready') return false;
  relaunchAfterUpdate = true;
  setImmediate(quit);
  return true;
}

async function showSoftwareUpdates() {
  showWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.webContents.getURL() !== home) await mainWindow.loadURL(home);
  await mainWindow.webContents.executeJavaScript("document.getElementById('updates').click(); document.getElementById('software-heading').focus()");
}

function setBackground(enabled) {
  try {
    mkdirSync(userData, {recursive:true});
    writeFileSync(preferences + '.tmp', JSON.stringify({keepUpdating:enabled}), 'utf8');
    renameSync(preferences + '.tmp', preferences);
    keepUpdating = enabled;
    updateMenus();
  } catch (error) {
    if (smoke) throw error;
    dialog.showErrorBox('Could not save your preference', error.message);
    updateMenus();
  }
}
function canOpenAtLogin() {
  if (smoke || !app.isPackaged || !['darwin', 'win32'].includes(process.platform)) return false;
  const withinTemp = relative(resolve(tmpdir()), process.execPath);
  return !process.execPath.includes('/AppTranslocation/') &&
    (withinTemp.startsWith('..' + sep) || /^[A-Za-z]:/.test(withinTemp));
}
function loginChecked() {
  if (!canOpenAtLogin()) return false;
  try { return app.getLoginItemSettings().openAtLogin; } catch { return false; }
}
function setLogin(enabled) {
  try {
    app.setLoginItemSettings({openAtLogin:enabled});
    if (loginChecked() !== enabled) {
      dialog.showErrorBox('Login setting was not saved',
        'Move Goblinworks to a permanent folder and check your system startup-app settings.');
    }
  } catch (error) {
    dialog.showErrorBox('Could not change your login setting', error.message);
  }
  updateMenus();
}
function refreshPrices() {
  Promise.resolve().then(() => service.refreshNow()).catch(error => {
    dialog.showErrorBox('Could not refresh prices', error.message);
  });
}
function updateMenus() {
  if (keepUpdating && !tray) {
    const icon = nativeImage.createFromPath(join(app.getAppPath(), 'desktop', 'icons', 'tray.png'));
    const size = process.platform === 'darwin' ? 18 : 24;
    tray = new Tray(icon.resize({width:size, height:size}));
    tray.setToolTip('Goblinworks');
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'Show Goblinworks', click:showWindow},
      {label:'Refresh prices now', click:refreshPrices},
      {type:'separator'},
      {label:'Quit Goblinworks', click:quit},
    ]));
    if (process.platform !== 'darwin') tray.on('click', showWindow);
  } else if (!keepUpdating && tray) {
    tray.destroy();
    tray = null;
  }
  const menu = [];
  if (process.platform === 'darwin') menu.push({role:'appMenu'});
  menu.push(
    {label:'Market', submenu:[
      {label:'Refresh prices now', click:refreshPrices},
      {type:'separator'},
      {label:'Keep updating when window closes', type:'checkbox', checked:keepUpdating, click:item=>setBackground(item.checked)},
      {label:'Open at login', type:'checkbox', checked:loginChecked(), enabled:canOpenAtLogin(), click:item=>setLogin(item.checked)},
      {type:'separator'},
      {label:'Quit Goblinworks', accelerator:'CmdOrCtrl+Q', click:quit},
    ]},
    {role:'editMenu'},
    {label:'View', submenu:[{role:'resetZoom'}, {role:'zoomIn'}, {role:'zoomOut'}, {type:'separator'}, {role:'togglefullscreen'}]},
    {label:'Help', submenu:[
      {label:'Software updates…', click:()=>showSoftwareUpdates().catch(error=>console.warn('Could not open updates:',error.message))},
      {label:'Getting started', click:()=>mainWindow?.loadURL(home + 'tutorial.html')},
    ]},
  );
  Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
}

async function chooseAddonFolder() {
  if (choosingFolder) throw new Error('The folder chooser is already open.');
  if (smokeDir) {
    const target = join(smokeDir, '_forever_', 'Interface', 'AddOns');
    mkdirSync(target, {recursive:true});
    return target;
  }
  choosingFolder = true;
  try {
    const {canceled, filePaths} = await dialog.showOpenDialog(mainWindow, {
      title:'Choose your WoW Forever folder',
      buttonLabel:'Use this folder',
      properties:['openDirectory'],
      message:'Select _forever_ or its Interface/AddOns folder.',
    });
    return canceled ? null : filePaths[0];
  } finally { choosingFolder = false; }
}

async function start() {
  const enableSoftwareUpdates = app.isPackaged && !smoke && ['darwin','win32'].includes(process.platform);
  const installer = enableSoftwareUpdates ? createUpdateInstaller({userData}) : null;
  if (installer) {
    try {
      if (await installer.deferLaunchDuringInstall()) {
        app.exit(0);
        return;
      }
    } catch (error) {
      console.warn('Could not inspect previous update:', error.message);
    }
  }
  const publicDir = join(app.getAppPath(), 'public');
  const catalog = JSON.parse(readFileSync(join(publicDir, 'assets', 'catalog.json'), 'utf8'));
  const recipeItems = JSON.parse(readFileSync(join(publicDir, 'assets', 'recipe-items.json'), 'utf8'));
  if(smokeDir){
    const {seedSmokeMarket}=await import('./operations-smoke.mjs');
    await seedSmokeMarket(join(smokeDir,'markets'));
  }
  service = createMarketService({
    dataDir:join(userData,'markets'), catalog,
    onChange:()=>{ if (addon && !quitting) addon.sync().catch(error=>console.warn('Addon sync:',error.message)); },
  });
  const depthReader=createDepthReader();
  const factory = createFactoryStore({userData,catalog,onChange:()=>{if(addon && !quitting)addon.sync().catch(error=>console.warn('Addon checklist:',error.message));},
    getMarket:async(region,houseId)=>depthReader.withCachedDepth(await service.getMarket(region,houseId))});
  addon = createAddonBridge({userData, addonDir:join(app.getAppPath(),'addon','Goblinworks'), catalog, service, recipeItems, getFactory:()=>factory.read()});
  await addon.start();
  try { keepUpdating = JSON.parse(readFileSync(preferences, 'utf8')).keepUpdating === true; }
  catch (error) { if (error.code !== 'ENOENT') console.warn('Desktop preferences could not be read.'); }

  const metadata=JSON.parse(readFileSync(join(app.getAppPath(),'package.json'),'utf8'));
  software = createSoftwareUpdates({version:app.getVersion(), milestone:metadata.goblinworksMilestone, enabled:enableSoftwareUpdates,
    source:enableSoftwareUpdates ? createUpdateSource({releaseTrain:
      metadata.goblinworksReleaseTrain}) : null, installer,
    cacheDir:join(userData,'software-updates','downloads')});
  characterImport=createCharacterImport({addon,factory,catalog});
  protocol.handle('app', createAppHandler({publicDir, service, addon, factory, characterImport, chooseAddonFolder, software, restartForUpdate, depthReader}));
  const localSession = session.defaultSession;
  localSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write' && isDocument(webContents.getURL()));
  });
  localSession.setPermissionCheckHandler((webContents, permission, origin) =>
    permission === 'clipboard-sanitized-write' && [home, home.slice(0, -1)].includes(origin) && !!webContents && isDocument(webContents.getURL()));
  updateMenus();
  mainWindow = new BrowserWindow({
    title:'Goblinworks', width:1440, height:940, minWidth:520, minHeight:480,
    backgroundColor:'#101715', show:false,
    webPreferences:{sandbox:true, contextIsolation:true, nodeIntegration:false, webviewTag:false, webSecurity:true},
  });
  mainWindow.webContents.setWindowOpenHandler(({url}) => {
    if (isSourceLink(url)) shell.openExternal(url).catch(error=>console.warn('Could not open source:', error.message));
    return {action:'deny'};
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const next = event.url ?? url;
    if (isDocument(next)) return;
    event.preventDefault();
    if (isSourceLink(next)) shell.openExternal(next).catch(error=>console.warn('Could not open source:', error.message));
  });
  mainWindow.on('close', event => {
    if (keepUpdating && !quitting) { event.preventDefault(); mainWindow.hide(); }
  });
  mainWindow.once('ready-to-show', () => { if (!smoke) showWindow(); });
  if (!smoke) {
    Promise.resolve(service.start()).catch(error=>console.error('Automatic update failed:', error.message));
    characterImport.start();
    software.start().catch(error=>console.warn('Software update check:', error.message));
    powerMonitor.on('resume', () => {
      Promise.resolve(service.checkDue()).catch(error=>console.error('Unable to check after wake:', error.message));
      characterImport.sync().catch(error=>console.warn('Character import:',error.message));
      software.checkDue().catch(error=>console.warn('Software update check:', error.message));
    });
  }
  await mainWindow.loadURL(home);
  if (smoke) {
    const {verifyWindow} = await import('./smoke.mjs');
    await verifyWindow(mainWindow, home);
    setBackground(true);
    mainWindow.close();
    if (mainWindow.isDestroyed() || mainWindow.isVisible() || !tray) {
      throw new Error('Closing a background-enabled window did not leave the market service available.');
    }
    setBackground(false);
    console.log('Goblinworks desktop smoke test passed.');
    app.quit();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('activate', showWindow);
  app.on('before-quit', event => {
    if (shutdownComplete || !service) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    Promise.allSettled([
      Promise.resolve().then(async()=>{ try { await characterImport?.stop(); await service.stop(); } finally { await addon?.stop(); } }),
      Promise.resolve().then(()=>software?.stop({relaunch:relaunchAfterUpdate})),
    ]).then(([market, update])=>{
      if (market.status === 'rejected') console.warn('Market shutdown:', market.reason.message);
      if (update.status === 'rejected') dialog.showErrorBox('Goblinworks update was postponed', update.reason.message);
    }).finally(()=>{ shutdownComplete = true; app.quit(); });
  });
  app.on('window-all-closed', quit);
  app.on('quit', () => {
    if (tray) tray.destroy();
    if (smokeDir) {
      try { rmSync(smokeDir, {recursive:true, force:true}); } catch { /* The OS cleans any still-locked temp files. */ }
    }
  });
  app.whenReady().then(start).catch(error => {
    console.error(error);
    if (!smoke) dialog.showErrorBox('Goblinworks could not start', error.message);
    app.exit(1);
  });
}
