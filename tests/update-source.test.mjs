import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUpdateSource} from '../desktop/update-source.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const bytes = Buffer.from('sample Goblinworks release archive');
const root = 'https://github.com/cnkpro/goblinworks/releases/download/';
function release(version,platform='macOS-arm64') {
  const name = 'Goblinworks-' + version + '-' + platform + '.zip';
  const lines = hash(bytes) + '  ' + name + '\r\n';
  const asset = (filename,contents) => ({
    name:filename, size:Buffer.byteLength(contents), digest:'sha256:' + hash(contents), state:'uploaded',
    browser_download_url:root + 'v' + encodeURIComponent(version) + '/' + encodeURIComponent(filename),
  });
  const metadata = {draft:false, prerelease:version.includes('-'), tag_name:'v'+version,
    published_at:'2026-01-01T00:00:00Z', assets:[asset(name,bytes),asset('SHA256SUMS.txt',lines)]};
  return {metadata,lines};
}
function source(fetchImpl,platform='darwin',arch='arm64') {
  return createUpdateSource({platform,arch,fetchImpl});
}
async function dir(t) {
  const path = await mkdtemp(join(tmpdir(),'goblin-source-'));
  t.after(() => rm(path,{recursive:true,force:true}));
  return path;
}

test('discovery orders full semantic versions across pages and respects the installed release channel',async () => {
  const invalidAsset = release('8.0.0').metadata;
  invalidAsset.assets[0].digest = null;
  const foreign = release('9.0.0').metadata;
  foreign.assets[0].browser_download_url = 'https://example.org/other.zip';
  const first = ['1.2.0-alpha.9','1.1.0','1.0.4','1.2.0-alpha.10.1'].map(v => release(v).metadata);
  first.push(invalidAsset,foreign,{...release('2.0.0').metadata,draft:true},
    release('6.0.0','Windows-x64').metadata,release('1.2.0-alpha.09').metadata);
  const pages = [];
  const s = source(async (url,options) => {
    assert.equal(new URL(url).hostname,'api.github.com');
    assert.equal(options.redirect,'manual');
    const page = Number(new URL(url).searchParams.get('page')); pages.push(page);
    return page === 1 ? Response.json(first,{headers:{Link:'<https://api.github.com/page2>; rel="next"'}})
      : Response.json(['1.2.0-alpha.10.2','1.2.0-alpha.10'].map(v => release(v).metadata));
  });
  assert.equal((await s.find('1.1.0-alpha.3')).version,'1.2.0-alpha.10.2');
  assert.equal((await s.find('1.0.0')).version,'1.1.0');
  assert.equal(await s.find('1.1.0'),null);
  assert.equal(await s.find('1.2.0-alpha.10.2+local'),null);
  assert.deepEqual(pages,[1,2,1,2,1,2,1,2]);
  const final = source(async () => Response.json(['1.2.0','1.2.0-rc.11'].map(v => release(v).metadata)));
  assert.equal((await final.find('1.2.0-rc.10')).version,'1.2.0');
});

test('each supported OS selects its own archive, with no arbitrary tag or path accepted',async() => {
  for (const [platform,arch,expected] of [['darwin','x64','macOS-x64'],['darwin','arm64','macOS-arm64'],['win32','x64','Windows-x64']]) {
    const r = release('1.1.0-alpha.4',expected);
    const s = source(async()=>Response.json([r.metadata,{...r.metadata,tag_name:'v1/../../outside'}]),platform,arch);
    assert.ok((await s.find('1.1.0-alpha.3')).name.endsWith(expected+'.zip'));
  }
  await assert.rejects(source(null,'linux','x64').find('1.0.0'),/supported/);
});

test('verifies checksums and bytes, reuses only a verified file, and replaces a damaged cached archive',async t => {
  const directory = await dir(t), {metadata,lines} = release('1.2.0');
  const hits = [];
  const s = source(async url => {
    hits.push(url);
    if (url.startsWith('https://api.github.com/')) return Response.json([metadata]);
    if (url.endsWith('SHA256SUMS.txt')) return new Response(lines);
    if (url === metadata.assets[0].browser_download_url)
      return new Response(null,{status:302,headers:{Location:'https://release-assets.githubusercontent.com/update'}});
    if (url === 'https://release-assets.githubusercontent.com/update') return new Response(bytes);
    throw new Error('Unexpected request');
  });
  const candidate = await s.find('1.1.0'), archive = await s.download(candidate,directory);
  assert.deepEqual(await readFile(archive),bytes);
  assert.equal(await s.download(candidate,directory),archive);
  assert.equal(hits.filter(u=>u===candidate.url).length,1);
  await writeFile(archive,Buffer.alloc(bytes.length));
  assert.equal(await s.download(candidate,directory),archive);
  assert.deepEqual(await readFile(archive),bytes);
  assert.equal(hits.filter(u=>u===candidate.url).length,2);
  assert.deepEqual(await readdir(directory),[candidate.name]);
});

test('rejects disagreeing or modified manifests before fetching archive bytes',async t => {
  const directory = await dir(t);
  for (const reason of ['digest','mismatch','duplicate']) {
    const {metadata,lines} = release('1.2.0');
    let body = lines;
    if (reason==='mismatch') body = lines.replace(hash(bytes),'f'.repeat(64));
    if (reason==='duplicate') body += lines;
    if (reason==='digest') body = 'a'+lines.slice(1);
    else Object.assign(metadata.assets[1],{size:body.length,digest:'sha256:'+hash(body)});
    const s = source(async url => {
      if (url.startsWith('https://api.github.com/')) return Response.json([metadata]);
      assert.ok(url.endsWith('SHA256SUMS.txt'));
      return new Response(body);
    });
    await assert.rejects(s.download(await s.find('1.0.0'),directory),/checksum/i);
  }
  assert.deepEqual(await readdir(directory),[]);
});

test('truncation, oversize, digest mismatch, cancellation and foreign redirects do not leave partial updates',async t => {
  const directory = await dir(t), {metadata,lines} = release('1.2.0');
  for (const mode of ['short','long','bad','offline','redirect','abort']) {
    const controller = new AbortController();
    const s = source(async url => {
      if (url.startsWith('https://api.github.com/')) return Response.json([metadata]);
      if (url.endsWith('SHA256SUMS.txt')) return new Response(lines);
      assert.equal(url,metadata.assets[0].browser_download_url);
      if (mode==='abort') controller.abort();
      if (mode==='offline') throw new Error('offline');
      if (mode==='redirect') return new Response(null,{status:302,headers:{Location:'https://example.org/build.zip'}});
      return new Response(mode==='short' ? bytes.subarray(5) : mode==='long' ? Buffer.concat([bytes,bytes]) : Buffer.alloc(bytes.length));
    });
    await assert.rejects(s.download(await s.find('1.1.0'),directory,{signal:controller.signal}));
    assert.deepEqual(await readdir(directory),[]);
  }
});

test('existing alphas climb a bridge and official packages keep advancing after 1.0 launch',async t=>{
  const official = version=>{
    const row=release(version).metadata;
    row.tag_name='official-v'+version;
    for(const asset of row.assets)asset.browser_download_url=asset.browser_download_url.replace('/download/v','/download/official-v');
    return row;
  };
  const discover=(rows,releaseTrain)=>createUpdateSource({platform:'darwin',arch:'arm64',releaseTrain,fetchImpl:async()=>Response.json(rows)});
  const old=release('1.0.0').metadata, bridge=release('1.3.0-alpha.2').metadata, launch=official('1.0.0');
  assert.equal((await discover([old,bridge]).find('1.3.0-alpha.1')).version,'1.3.0-alpha.2');
  const forged=official('9.9.9');
  forged.assets[1].browser_download_url=old.assets[1].browser_download_url;
  const rows=[launch,old,bridge,forged,{...official('7.0.0'),prerelease:true},official('8.0.0-alpha.1')];
  const candidate=await discover(rows).find('1.3.0-alpha.3');
  assert.equal(candidate.tag,'official-v1.0.0');
  assert.equal(await discover(rows,'official').find('1.0.0'),null);
  assert.equal((await discover([official('1.0.1'),...rows],'official').find('1.0.0')).tag,'official-v1.0.1');
  await assert.rejects(discover([]).download({...candidate,tag:'v1.0.0'},await dir(t)),/Invalid/);
  const oldCandidate=await discover([bridge]).find('1.3.0-alpha.1');
  await assert.rejects(discover([],'official').download(oldCandidate,await dir(t)),/Invalid/);
});

test('official launch archive and checksum verify through their distinct immutable tag',async t=>{
  const directory=await dir(t),{metadata,lines}=release('1.0.0');
  metadata.tag_name='official-v1.0.0';
  for(const asset of metadata.assets)asset.browser_download_url=asset.browser_download_url.replace('/download/v','/download/official-v');
  const updater=source(async url=>{
    if(url.startsWith('https://api.github.com/'))return Response.json([metadata]);
    if(url===metadata.assets[1].browser_download_url)return new Response(lines);
    assert.equal(url,metadata.assets[0].browser_download_url);
    return new Response(bytes);
  });
  const result=await updater.find('1.3.0-alpha.3');
  assert.deepEqual(await readFile(await updater.download(result,directory)),bytes);
});
