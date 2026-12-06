import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PRICE_URL, SALES_URL, REGIONS, HOUSES, digest, marketKey, marketFiles, priceIndex, salesIndex, priceBook, applyOverview } from './feeds.mjs';

const HOUR = 60 * 60 * 1000;
const RETRY = 5 * 60 * 1000;
const iso = t => t ? new Date(t).toISOString() : null;
const epoch = t => Date.parse(t) || 0;
const fresh = (t, now) => t > 0 && t >= now - 6 * HOUR && t <= now + RETRY;
const PREVIEW = 'Same-source preview with limited lot depth. ';

function initial(region, id) {
  return {
    state: {
      region, house_id: id, snapshot_utc: null, checked_at: null, revision: null, catalog_hash: null,
      limited_depth: false, pending: true, reason: 'Awaiting the first market snapshot.',
      price_utc: null, sales_utc: null, target_utc: null
    },
    fullCheck: 0, fullCatalog: null, market: null
  };
}

export function validCache(record, region, id) {
  const { state, market, fullCheck } = record || {};
  if (state?.region !== region || state.house_id !== id || !Number.isSafeInteger(fullCheck) || fullCheck < 0
    || typeof state.pending !== 'boolean') return false;
  if (!state.revision) return market === null && state.snapshot_utc === null;
  return market?.region === region && market.house_id === id && epoch(market.snapshot_utc) > 0
    && state.snapshot_utc === market.snapshot_utc && state.limited_depth === market.limited_depth
    && market.items && typeof market.items === 'object' && !Array.isArray(market.items)
    && digest(JSON.stringify(market)) === state.revision;
}

async function replaceFile(file, record) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(record), { mode: 0o600, flush: true });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

async function readSource(fetchImpl, url, signal) {
  const combined = AbortSignal.any([signal, AbortSignal.timeout(35_000)]);
  const response = await fetchImpl(url, {
    signal: combined, headers: { 'User-Agent': 'Goblinworks-Desktop/1.0', 'Accept': '*/*' }
  });
  if (!response.ok) throw new Error(new URL(url).hostname + ' returned HTTP ' + response.status + '.');
  return new Uint8Array(await response.arrayBuffer());
}

/** Keep one independent, atomic per-house cache. The application owns the single-instance lock. */
export function createMarketService({ dataDir, catalog, fetchImpl = globalThis.fetch, onChange = () => {}, now = Date.now }) {
  const wanted = new Set(Object.keys(catalog?.items || {}).map(Number));
  if (!wanted.size || [...wanted].some(n => !Number.isSafeInteger(n) || n <= 0)) throw new Error('Invalid item catalog.');
  const catalogHash = digest([...wanted].sort((a, b) => a - b).join(','));
  const all = new Map(Object.keys(REGIONS).flatMap(region => HOUSES.map(id => [marketKey(region, id), initial(region, id)])));
  const filename = key => join(dataDir, key + '.json');
  let loading, inFlight, controller, activeMode, timer, started = false, generation = 0, writeError = null;
  function notify() {
    // Window callbacks are optional; closing a window must not interrupt a market write.
    try { onChange(); } catch (error) { console.warn('Goblinworks market notification:', error.message); }
  }
  function load() {
    if (!loading) loading = (async () => {
      await mkdir(dataDir, { recursive: true });
      await Promise.all([...all].map(async ([key, previous]) => {
        try {
          const saved = JSON.parse(await readFile(filename(key), 'utf8'));
          if (!validCache(saved, previous.state.region, previous.state.house_id)) throw new Error('Invalid market cache.');
          all.set(key, saved);
        } catch (error) {
          if (error.code !== 'ENOENT') previous.state.reason = 'Local cache could not be read. Waiting for fresh prices.';
        }
      }));
    })().catch(error => { loading = null; throw error; });
    return loading;
  }
  function report() {
    const markets = [...all.values()].map(({ state }) => ({ ...state }));
    const last = Math.max(0, ...markets.map(m => epoch(m.checked_at)));
    return { checked_at: iso(last), markets, refreshing: !!inFlight, error: writeError };
  }
  function due(record, mode, time) {
    if (mode === 'full') return true;
    const age = time - epoch(record.state.checked_at);
    return record.state.pending && (age >= RETRY || age < 0);
  }

  async function updateHouse(key, previous, prices, sales, mode, time, signal) {
    const { state: old } = previous, region = old.region, id = old.house_id;
    const entry = prices.get(key), stamp = sales.get(key);
    // Drop impossible future timestamps before including them in the high-water mark.
    const rawPrice = (entry?.stamp || 0) * 1000, rawSales = (stamp || 0) * 1000;
    const price = rawPrice <= time + RETRY ? rawPrice : 0, sale = rawSales <= time + RETRY ? rawSales : 0;
    const target = Math.max(price, sale, epoch(old.snapshot_utc), epoch(old.target_utc) <= time + RETRY ? epoch(old.target_utc) : 0);
    const previousStamp = epoch(old.snapshot_utc), urls = marketFiles(region, id, entry, stamp || 0);
    const fetch = url => readSource(fetchImpl, url, signal);
    let market = previous.market, reason = null, incoming = null, overview;
    const getOverview = async () => overview ??= await fetch(urls.sales);
    if (!price || !sale) reason = 'A price or sales index is unavailable.';
    else if (price !== sale) reason = 'Waiting for price and sales feeds to report the same snapshot.';
    else if (!fresh(price, time)) reason = 'The feeds have no current hourly snapshot.';
    else if (price < previousStamp) reason = 'Waiting for both feeds to reach the saved snapshot.';
    else {
      try {
        if (previousStamp !== price || old.limited_depth || old.catalog_hash !== catalogHash) {
          const book = priceBook(await fetch(urls.price), entry, region, id, wanted);
          const items = applyOverview(await getOverview(), region, id, stamp, wanted, book);
          incoming = { region, house_id: id, snapshot_utc: iso(price), limited_depth: false, items };
        }
        if (price < target) reason = 'Waiting for both feeds to reach the newer observed snapshot.';
        else if (time - price > 65 * 60 * 1000) reason = 'Both feeds still report the previous hourly snapshot.';
      } catch (error) {
        signal.throwIfAborted();
        reason = 'Market payload could not be verified. ' + error.message;
      }
    }
    const firstPreview = !old.revision || (old.limited_depth && (sale > previousStamp || (sale === previousStamp && old.catalog_hash !== catalogHash)));
    if (!incoming && reason && firstPreview && fresh(sale, time)) {
      try {
        const items = applyOverview(await getOverview(), region, id, stamp, wanted);
        incoming = { region, house_id: id, snapshot_utc: iso(sale), limited_depth: true, items };
      } catch { signal.throwIfAborted(); }
    }
    signal.throwIfAborted();
    if (incoming) market = incoming;
    if (market?.limited_depth) reason = PREVIEW + (reason || 'Awaiting full price depth.');
    const state = {
      ...old, checked_at: iso(time), price_utc: iso(price), sales_utc: iso(sale), target_utc: iso(target),
      snapshot_utc: market?.snapshot_utc || null, limited_depth: !!market?.limited_depth,
      revision: incoming ? digest(JSON.stringify(market)) : old.revision, catalog_hash: incoming ? catalogHash : old.catalog_hash,
      reason, pending: !!reason
    };
    const next = {
      state, market, fullCheck: mode === 'full' ? time : previous.fullCheck,
      fullCatalog: mode === 'full' ? catalogHash : previous.fullCatalog
    };
    try {
      await replaceFile(filename(key), next);
    } catch (error) {
      writeError = 'Could not save market prices to the local cache. ' + (error.code || error.message);
    }
    all.set(key, next);
    notify();
  }

  async function scan(mode, time, signal) {
    const targets = [...all].filter(([, record]) => due(record, mode, time));
    if (!targets.length) return;
    writeError = null;
    const version = '?v=' + Math.floor(time / 240_000);
    const readIndex = async (url, parse) => {
      try { return parse(await readSource(fetchImpl, url + version, signal)); }
      catch { signal.throwIfAborted(); return new Map(); }
    };
    const [prices, sales] = await Promise.all([readIndex(PRICE_URL + '/index.txt', priceIndex), readIndex(SALES_URL + '/markets', salesIndex)]);
    async function worker() {
      while (targets.length) {
        signal.throwIfAborted();
        const [key, record] = targets.shift();
        await updateHouse(key, record, prices, sales, mode, time, signal);
      }
    }
    // Process a small number of houses at once. Each finished download is available immediately.
    const workers = await Promise.allSettled(Array.from({ length: Math.min(3, targets.length) }, worker));
    const failed = workers.find(w => w.status === 'rejected');
    if (failed) throw failed.reason;
  }
  function run(mode) {
    const time = now();
    if (!inFlight) {
      activeMode = mode;
      controller = new AbortController();
      const signal = controller.signal;
      inFlight = scan(mode, time, signal).catch(error => {
        if (!signal.aborted) throw error;
      }).finally(() => { inFlight = null; activeMode = null; controller = null; notify(); });
      notify();
    }
    return inFlight;
  }
  async function runDue() {
    const time = now(), records = [...all.values()];
    if (records.some(r => !r.fullCheck || time - r.fullCheck >= HOUR || time < r.fullCheck || r.fullCatalog !== catalogHash)) {
      await run('full');
    } else if (records.some(r => due(r, 'retry', time))) await run('retry');
  }
  async function checkDue() {
    await load();
    if (started && !inFlight) await runDue();
  }
  function automatic() {
    checkDue().catch(error => { writeError = 'Automatic check failed. ' + error.message; notify(); });
  }
  return {
    async start() {
      if (started) return load();
      started = true;
      const current = generation;
      try { await load(); } catch (error) { started = false; throw error; }
      if (!started || current !== generation) return;
      timer = setInterval(automatic, 30_000);
      timer.unref?.();
      automatic();
    },
    async stop() {
      started = false;
      generation++;
      clearInterval(timer);
      controller?.abort();
      await inFlight;
    },
    async status() { await load(); return report(); },
    async getMarket(region, houseId) { await load(); return all.get(marketKey(region, houseId))?.market || null; },
    async refreshNow() {
      const current = generation;
      await load();
      if (inFlight && activeMode === 'retry') await inFlight;
      if (current === generation) await run('full');
      return report();
    },
    checkDue,
    async refreshDue() {
      const current = generation;
      await load();
      if (inFlight) await inFlight;
      if (current === generation) await runDue();
    }
  };
}
