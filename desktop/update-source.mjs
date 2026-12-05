import {createHash, randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat, mkdir, open, rename, rm} from 'node:fs/promises';
import {join} from 'node:path';

const repo = 'cnkpro/goblinworks';
const api = 'https://api.github.com/repos/' + repo + '/releases';
const assets = 'https://github.com/' + repo + '/releases/download/';
const downloadHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const platforms = {'darwin-arm64':'macOS-arm64', 'darwin-x64':'macOS-x64', 'win32-x64':'Windows-x64'};
const maxArchive = 512 * 1024 * 1024;
const maxManifest = 64 * 1024;
const hex = /^[a-f0-9]{64}$/;
const numeric = /^\d+$/;

function parseVersion(s) {
  if (typeof s !== 'string' || s.length > 120) return null;
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(s);
  if (!match) return null;
  const pre = match[4]?.split('.') || [];
  if (pre.some(id => /^0\d+$/.test(id))) return null;
  return {core:match.slice(1,4), pre};
}

function compareId(a,b) {
  if (a === b) return 0;
  const an = numeric.test(a), bn = numeric.test(b);
  if (an !== bn) return an ? -1 : 1;
  if (an && a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : 1;
}

function compare(a,b) {
  for (let i=0; i<3; i++) {
    const order = compareId(a.core[i],b.core[i]);
    if (order) return order;
  }
  if (!a.pre.length || !b.pre.length) return Number(!a.pre.length) - Number(!b.pre.length);
  for (let i=0; i<Math.min(a.pre.length,b.pre.length); i++) {
    const order = compareId(a.pre[i],b.pre[i]);
    if (order) return order;
  }
  return a.pre.length - b.pre.length;
}

function officialVersion(version) {
  return typeof version === 'string' && /^[1-9]\d*\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version) && parseVersion(version);
}
function assetUrl(tag,name) {
  return assets + encodeURIComponent(tag) + '/' + encodeURIComponent(name);
}
function getAsset(list,tag,name,limit) {
  const matches = list.filter(a => a?.name === name);
  if (matches.length !== 1) return null;
  const a = matches[0], url = assetUrl(tag,name);
  const digest = /^sha256:([a-f0-9]{64})$/.exec(a.digest)?.[1];
  if (!digest || a.state !== 'uploaded' || a.browser_download_url !== url ||
      !Number.isSafeInteger(a.size) || a.size < 1 || a.size > limit) return null;
  return {name,url,digest,size:a.size};
}

async function smallBody(response,limit) {
  const chunks = [];
  let size = 0;
  if (!response.body) throw new Error('GitHub returned an empty update response.');
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('GitHub returned an oversized update response.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,size);
}

async function request(fetchImpl,url,signal,asset=false) {
  for (let hop=0; hop<5; hop++) {
    const response = await fetchImpl(url,{
      signal, redirect:'manual', headers:{
        'User-Agent':'Goblinworks-Desktop-Updater',
        Accept:asset ? 'application/octet-stream' : 'application/vnd.github+json',
      },
    });
    if (response.status === 200) return response;
    await response.body?.cancel();
    if (asset && [301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('location');
      const target = location && new URL(location,url);
      if (target?.protocol !== 'https:' || target.port || target.username || target.password || !downloadHosts.has(target.hostname))
        throw new Error('The update download redirected outside GitHub.');
      url = target.href;
      continue;
    }
    throw new Error('GitHub update request returned HTTP ' + response.status + '.');
  }
  throw new Error('GitHub redirected the update download too many times.');
}

async function alreadyVerified(path,asset,signal) {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size !== asset.size) return false;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path,{signal})) hash.update(chunk);
    return hash.digest('hex') === asset.digest;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function expected(asset,tag,name,limit) {
  return asset?.url === assetUrl(tag,name) && asset.name === name && hex.test(asset.digest) &&
    Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= limit;
}

/** Read official public GitHub releases and verify the bytes before handing them to the installer. */
export function createUpdateSource({platform=process.platform, arch=process.arch, releaseTrain='legacy', fetchImpl=globalThis.fetch}={}) {
  const suffix = platforms[platform + '-' + arch];
  function archiveName(version) { return 'Goblinworks-' + version + '-' + suffix + '.zip'; }

  async function find(currentVersion,{signal}={}) {
    const current = parseVersion(currentVersion);
    if (!current || !suffix) throw new Error('Updates require a supported Goblinworks installation.');
    const timeout = AbortSignal.timeout(45_000);
    signal = signal ? AbortSignal.any([signal,timeout]) : timeout;
    let best = current, official = releaseTrain === 'official', candidate = null;
    for (let page=1; ; page++) {
      signal.throwIfAborted();
      const url = api + '?per_page=100&page=' + page;
      const response = await request(fetchImpl,url,signal);
      const releases = JSON.parse((await smallBody(response,12*1024*1024)).toString('utf8'));
      if (!Array.isArray(releases)) throw new Error('GitHub returned an invalid release list.');
      for (const release of releases) {
        if (release?.draft !== false || !release.published_at || !Array.isArray(release.assets) ||
            typeof release.tag_name !== 'string') continue;
        const tag = release.tag_name, isOfficial = tag.startsWith('official-v');
        if (official && !isOfficial || !isOfficial && !tag.startsWith('v')) continue;
        const version = tag.slice(isOfficial ? 'official-v'.length : 1);
        const parsed = isOfficial ? officialVersion(version) : parseVersion(version);
        if (!parsed || isOfficial && release.prerelease !== false ||
            !current.pre.length && (release.prerelease || parsed.pre.length) ||
            isOfficial === official && compare(parsed,best) <= 0) continue;
        const file = getAsset(release.assets,tag,archiveName(version),maxArchive);
        const checksums = getAsset(release.assets,tag,'SHA256SUMS.txt',maxManifest);
        if (file && checksums) { best = parsed; official = isOfficial; candidate = {version,tag,...file,checksums}; }
      }
      if (!/<[^>]+>;\s*rel="next"/.test(response.headers.get('link') || '')) break;
    }
    return candidate;
  }

  async function download(release,cacheDir,{signal}={}) {
    const version = release?.version;
    const tag = release?.tag;
    const validTag = tag === 'v'+version && releaseTrain !== 'official' || tag === 'official-v'+version && officialVersion(version);
    if (!suffix || !parseVersion(version) || !validTag || !expected(release,tag,archiveName(version),maxArchive) ||
        !expected(release.checksums,tag,'SHA256SUMS.txt',maxManifest))
      throw new Error('Invalid Goblinworks release assets.');
    const timeout = AbortSignal.timeout(15*60_000);
    signal = signal ? AbortSignal.any([signal,timeout]) : timeout;
    signal.throwIfAborted();
    const checksums = release.checksums;
    const manifest = await smallBody(await request(fetchImpl,checksums.url,AbortSignal.any([signal,AbortSignal.timeout(45_000)]),true),maxManifest);
    if (manifest.length !== checksums.size || createHash('sha256').update(manifest).digest('hex') !== checksums.digest)
      throw new Error('The GitHub release checksum file failed verification.');
    const entries = manifest.toString('utf8').split(/\r?\n/).map(line => /^([0-9a-f]{64}) [ *](.+)$/.exec(line))
      .filter(match => match?.[2] === release.name);
    if (entries.length !== 1 || entries[0][1] !== release.digest)
      throw new Error('The published checksums disagree for this Goblinworks update.');

    await mkdir(cacheDir,{recursive:true});
    const path = join(cacheDir,release.name);
    if (await alreadyVerified(path,release,signal)) return path;
    const temp = join(cacheDir,'.' + randomUUID() + '.partial');
    // Keep an incomplete download out of the verified archive path.
    const handle = await open(temp,'wx',0o600);
    try {
      try {
        const response = await request(fetchImpl,release.url,signal,true);
        const hash = createHash('sha256');
        let size = 0;
        if (!response.body) throw new Error('GitHub returned an empty archive.');
        for await (const chunk of response.body) {
          signal.throwIfAborted();
          size += chunk.length;
          if (size > release.size) throw new Error('GitHub returned an oversized update archive.');
          hash.update(chunk);
          await handle.writeFile(chunk);
        }
        if (size !== release.size || hash.digest('hex') !== release.digest)
          throw new Error('The Goblinworks update archive failed SHA-256 verification.');
        await handle.sync();
      } finally { await handle.close(); }
      signal.throwIfAborted();
      await rename(temp,path);
      return path;
    } finally { await rm(temp,{force:true}); }
  }
  return {find,download};
}
