import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const metadata = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const product = metadata.productName;
const targets = {darwin: ['arm64', 'x64'], win32: ['x64']};
const release = path.join(root, 'release');
const [command, platform = process.platform, arch = process.arch] = process.argv.slice(2);
const archiveName = (os, cpu) => `${product}-${metadata.version}-${os === 'darwin' ? 'macOS' : 'Windows'}-${cpu}.zip`;

function run(executable, args, options = {}) {
  const result = spawnSync(executable, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${executable} exited with ${result.signal || result.status}`);
}

async function checksums() {
  const files = Object.entries(targets).flatMap(([os, cpus]) => cpus.map(cpu => archiveName(os, cpu)));
  const entries = [];
  for (const file of files) {
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(path.join(release, file))) digest.update(chunk);
    entries.push(`${digest.digest('hex')}  ${file}`);
  }
  await writeFile(path.join(release, 'SHA256SUMS.txt'), entries.join('\n') + '\n');
}

function locations() {
  if (!targets[platform]?.includes(arch)) throw new Error('Choose darwin arm64, darwin x64, or win32 x64.');
  const folder = path.join(release, 'unpacked', `${platform}-${arch}`);
  const app = path.join(folder, product + (platform === 'darwin' ? '.app' : ''));
  const executable = platform === 'darwin'
    ? path.join(app, 'Contents', 'MacOS', product)
    : path.join(app, product + '.exe');
  return {folder, app, executable};
}

async function copyGuides(destination) {
  await cp(path.join(root, 'LICENSE'), path.join(destination, 'LICENSE-Goblinworks.txt'));
  await cp(path.join(root, 'README.md'), path.join(destination, 'README.md'));
  await cp(path.join(root, 'docs'), path.join(destination, 'docs'), {recursive: true});
}

async function copyReleaseExtras(destination, source) {
  const docs = path.join(destination, 'docs');
  const startGuide = path.join(source, 'docs', 'START-HERE.txt');
  await cp(path.join(source, 'docs'), docs, {recursive: true, filter: file => file !== startGuide});
  await cp(path.join(source, 'LICENSE-Goblinworks.txt'), path.join(docs, 'LICENSE-Goblinworks.txt'));
  await cp(startGuide, path.join(destination, 'START-HERE.txt'));
  await cp(path.join(source, 'addon', product), path.join(destination, 'WoW Addon', product), {recursive: true});
}

// Read the actual extracted archive, including the copy the desktop installer uses.
async function verifyBundledAddon() {
  const {extractFile} = await import('@electron/asar');
  const {app, folder} = locations();
  const besideApp = platform === 'darwin' ? folder : app;
  const resources = platform === 'darwin' ? path.join(app, 'Contents', 'Resources') : path.join(app, 'resources');
  await access(path.join(besideApp, 'START-HERE.txt'));
  for (const name of [product + '.toc', product + '.lua', 'CharacterExport.lua', 'Snapshot.lua', 'LICENSE.txt']) {
    const relative = path.join('addon', product, name);
    const inside = extractFile(path.join(resources, 'app.asar'), relative);
    const manual = await readFile(path.join(besideApp, 'WoW Addon', product, name));
    if (!manual.equals(inside) || !manual.equals(await readFile(path.join(root, relative)))) {
      throw new Error('The bundled WoW addon differs from its release source: ' + name);
    }
  }
}

async function build() {
  const {folder, app} = locations();
  if (platform === 'darwin' && process.platform !== 'darwin') throw new Error('A macOS build requires a Mac for bundle signing.');
  const {packager} = await import('@electron/packager');
  const scratch = await mkdtemp(path.join(tmpdir(), 'goblinworks-build-'));
  try {
    const source = path.join(scratch, 'source');
    await mkdir(source);
    // Only the files needed to run the app enter the installed application.
    // Repositories, user data and development dependencies stay out of packages.
    const {devDependencies, scripts, engines, ...appMetadata} = metadata;
    await writeFile(path.join(source, 'package.json'), JSON.stringify(appMetadata, null, 2));
    await Promise.all(['desktop', 'public', 'addon'].map(dir =>
      cp(path.join(root, dir), path.join(source, dir), {recursive: true})
    ));
    await copyGuides(source);
    const [packed] = await packager({
      dir: source, out: path.join(scratch, 'packed'), name: product, platform, arch,
      electronVersion: devDependencies.electron, appVersion: metadata.version,
      appBundleId: 'com.cnkpro.goblinworks', appCategoryType: 'public.app-category.utilities',
      asar: true, prune: false, overwrite: true,
      icon: path.join(root, 'packaging', product),
      win32metadata: {CompanyName: 'cnkpro', FileDescription: metadata.description, OriginalFilename: product + '.exe'},
    });
    const layout = path.join(scratch, 'archive');
    await mkdir(layout);
    const bundle = path.join(layout, path.basename(app));
    const zip = path.join(release, archiveName(platform, arch));
    const tempArchive = zip.replace(/\.zip$/, '.partial.zip');
    await mkdir(release, {recursive: true});
    await rm(tempArchive, {force: true});
    if (platform === 'darwin') {
      // Sign in the temporary build folder. Finder or a synced Documents folder
      // may add metadata to a newly copied .app that codesign must not seal.
      await rename(path.join(packed, product + '.app'), bundle);
      for (const notice of ['LICENSE', 'LICENSES.chromium.html']) {
        await cp(path.join(packed, notice), path.join(bundle, 'Contents', 'Resources', notice));
      }
      const helperDir = path.join(bundle, 'Contents', 'Helpers');
      await mkdir(helperDir, {recursive:true});
      const swap = path.join(helperDir, 'GoblinworksSwap');
      run('/usr/bin/clang', ['-Os','-arch',arch === 'x64' ? 'x86_64' : 'arm64',
        '-mmacosx-version-min=12.0',path.join(root, 'desktop','update-helpers','swap-mac.c'),'-o',swap]);
      run('/usr/bin/codesign', ['--force', '--sign', '-', swap]);
      run('/usr/bin/xattr', ['-cr', bundle]);
      run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle]);
      run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
      await copyReleaseExtras(layout, source);
      run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--noextattr', layout, tempArchive]);
    } else {
      await rename(packed, bundle);
      const compiler = process.platform === 'win32'
        ? path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe') : 'mcs';
      const helper = path.join(bundle,'resources','GoblinworksUpdate.exe');
      run(compiler,['-nologo','-optimize+','-target:winexe','-out:'+helper,
        path.join(root,'desktop','update-helpers','InstallWindows.cs')]);
      await copyReleaseExtras(bundle, source);
      // Current Windows and macOS both ship bsdtar with ZIP support.
      run(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-a', '-cf', tempArchive, '-C', layout, product]);
    }
    await rm(folder, {recursive: true, force: true});
    await mkdir(folder, {recursive: true});
    // Smoke-test the extracted ZIP that people download, including its
    // top-level folder layout and macOS framework symlinks.
    if (platform === 'darwin') run('/usr/bin/ditto', ['-x', '-k', tempArchive, folder]);
    else run(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-xf', tempArchive, '-C', folder]);
    await verifyBundledAddon();
    await rename(tempArchive, zip);
    console.log(`Built ${zip}`);
  } finally {
    await rm(scratch, {recursive: true, force: true, maxRetries: 3});
  }
}

async function smoke() {
  const {executable} = locations();
  await access(executable);
  await verifyBundledAddon();
  if (platform !== process.platform) throw new Error('Run the smoke test on the packaged operating system.');
  run(executable, ['--smoke-test'], {timeout: 120000, windowsHide: true});
}

if (command === 'build') await build();
else if (command === 'smoke') await smoke();
else if (command === 'checksums') await checksums();
else throw new Error('Use build, smoke, or checksums.');
