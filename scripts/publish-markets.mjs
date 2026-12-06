import {appendFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createMarketService, validCache} from '../desktop/markets/index.mjs';
import {HOUSES, REGIONS, marketKey} from '../desktop/markets/feeds.mjs';

const bookPath = state => state.region + '/' + state.house_id + '-' + state.revision + '.json';
const keyFor = state => marketKey(state.region, state.house_id);
const houseKeys = new Set(Object.keys(REGIONS).flatMap(region => HOUSES.map(id => marketKey(region, id))));
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

async function fetchFile(fetchImpl, url, allowMissing = false) {
  // Avoid edge-cache lag between two successive workflow runs. Book URLs include
  // a content digest and can be served directly from the Pages CDN cache.
  const response = await fetchImpl(url, {signal:AbortSignal.timeout(30_000)});
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw new Error('Could not restore a published market file: HTTP ' + response.status + ' for ' + url.pathname);
  return response.json();
}

async function restore({dataDir, previousUrl, fetchImpl, now}) {
  const base = new URL(previousUrl.endsWith('/') ? previousUrl : previousUrl + '/');
  const statusUrl = new URL('status.json', base);
  statusUrl.searchParams.set('run', String(now()));
  const status = await fetchFile(fetchImpl, statusUrl, true);
  if (!status) return;
  const {scheduler, markets} = status;
  if (scheduler?.version !== 1 || !Number.isSafeInteger(scheduler.last_full_check) || scheduler.last_full_check <= 0 ||
      !isHash(scheduler.catalog_hash) || !Array.isArray(markets) || markets.length !== houseKeys.size) {
    throw new Error('Invalid published scheduler state.');
  }
  const unseen = new Set(houseKeys);
  for (const state of markets) {
    if (!unseen.delete(keyFor(state)) || !Object.hasOwn(REGIONS,state.region) || !HOUSES.includes(state.house_id) ||
        (state.revision !== null && !isHash(state.revision))) throw new Error('Invalid published house identity or revision.');
  }

  // Verify the whole deployment before replacing any cached records. A transient
  // failure to restore an existing book must never turn it into an empty house.
  const records = [];
  let index = 0;
  async function worker() {
    while (index < markets.length) {
      const state = markets[index++];
      const market = state.revision ? await fetchFile(fetchImpl, new URL(bookPath(state), base)) : null;
      const record = {state, market, fullCheck:scheduler.last_full_check, fullCatalog:scheduler.catalog_hash};
      if (!validCache(record, state.region, state.house_id)) throw new Error('Invalid published market ' + keyFor(state));
      records.push(record);
    }
  }
  await Promise.all(Array.from({length:4}, worker));
  await Promise.all(records.map(record =>
    writeFile(join(dataDir, keyFor(record.state) + '.json'), JSON.stringify(record))
  ));
}

// dataDir is a private working cache. Only the small public market records and
// their scheduler metadata are written to outputDir. Each Pages deploy is atomic.
export async function publishMarkets({dataDir, outputDir, previousUrl, full = false,
    fetchImpl = globalThis.fetch, now = Date.now, catalog}) {
  await mkdir(dataDir, {recursive:true});
  if (previousUrl) await restore({dataDir, previousUrl, fetchImpl, now});
  const service = createMarketService({dataDir, catalog, fetchImpl, now});
  const before = await service.status();
  try {
    if (full) await service.refreshNow();
    else await service.refreshDue();
    const status = await service.status();
    if (status.error) throw new Error(status.error);
    if (!status.markets.some(m => m.revision)) {
      throw new Error('No auction house has a verified snapshot or a same-source preview to publish.');
    }
    const records = await Promise.all(status.markets.map(async state => {
      const record = JSON.parse(await readFile(join(dataDir, keyFor(state) + '.json'), 'utf8'));
      if (!validCache(record, state.region, state.house_id) || record.state.checked_at !== state.checked_at ||
          record.state.revision !== state.revision) throw new Error('Could not verify the saved house ' + keyFor(state));
      return record;
    }));
    const lastFull = Math.min(...records.map(r => r.fullCheck));
    const hash = records[0].fullCatalog;
    if (!lastFull || !isHash(hash) || records.some(r => r.fullCatalog !== hash)) throw new Error('Incomplete market schedule.');
    status.scheduler = {version:1, last_full_check:lastFull, catalog_hash:hash};
    await Promise.all(Object.keys(REGIONS).map(region => mkdir(join(outputDir, region), {recursive:true})));
    await Promise.all(records.filter(r => r.market).map(record =>
      writeFile(join(outputDir, bookPath(record.state)), JSON.stringify(record.market))
    ));
    await writeFile(join(outputDir, 'status.json'), JSON.stringify(status));
    return {changed:before.checked_at !== status.checked_at, status};
  } finally {
    await service.stop();
  }
}

async function main() {
  const {values, positionals} = parseArgs({allowPositionals:true, options:{full:{type:'boolean'}, 'previous-url':{type:'string'}}});
  if (positionals.length !== 2) throw new Error('Usage: node scripts/publish-markets.mjs <cache-dir> <output-dir> [--previous-url URL] [--full]');
  const [dataDir, outputDir] = positionals;
  const catalog = JSON.parse(await readFile(new URL('../public/assets/catalog.json', import.meta.url), 'utf8'));
  const {status, changed} = await publishMarkets({dataDir, outputDir, previousUrl:values['previous-url'], full:values.full, catalog});
  const pending = status.markets.filter(m => m.pending).length;
  const available = status.markets.filter(m => m.revision).length;
  console.log(available + ' of ' + status.markets.length + ' houses available, ' + pending + ' waiting for new matched prices. Last checked ' + status.checked_at);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'changed=' + changed + '\n');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
