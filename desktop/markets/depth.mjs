import {HOUSES, REGIONS, SALES_URL} from './feeds.mjs';

const positive = value => Number.isSafeInteger(value) && value > 0;
const retryDelay = 5 * 60_000;
const maxCachedItems = 512;

// A price level is an exact per-unit quote for commodities. Grouped noncommodity
// stacks may require a whole-auction buyout, so their existing quotes stay intact.
function readBook(data, houseKey, id, stamp) {
  if (data?.house?.key !== houseKey || data.item?.id !== id || data.item.nc || data.nc ||
      data.bookT !== stamp || data.house.snapshot !== stamp ||
      !Array.isArray(data.book) || !data.book.length || data.book.length > 60 ||
      !Number.isSafeInteger(data.bookMore) || data.bookMore < 0) return null;
  const series = data.series;
  if (!Array.isArray(series?.t)) return null;
  const index = series.t.length - 1;
  if (series.t[index] !== stamp) return null;
  const listed = series.listed?.[index], ask = series.ask?.[index], listings = series.listings?.[index];
  if (!positive(listed) || !positive(ask) || !positive(listings) || listings > listed) return null;

  let units = 0, auctions = 0, previous = 0;
  const lots = [];
  for (const level of data.book) {
    if (!Array.isArray(level) || level.length !== 3 || !level.every(positive)) return null;
    const [price, quantity, count] = level;
    if (price <= previous || count > quantity) return null;
    previous = price;
    units += quantity; auctions += count;
    if (units > listed || auctions > listings) return null;
    lots.push([price, quantity]);
  }
  if (lots[0][0] !== ask) return null;
  if (data.bookMore === 0) {
    if (units !== listed || auctions !== listings) return null;
  } else {
    // At least one auction and one unit must exist in every unreported price level.
    const extraAuctions = listings - auctions;
    if (extraAuctions < data.bookMore || listed - units < extraAuctions) return null;
  }
  return {lots, units, ask, listed};
}

// Both sources must quote the same cheapest units before we extend their depth.
function extendsKnownLots(item, book) {
  if (item.lowest !== book.ask || item.listed !== book.listed) return false;
  let index = 0, atLevel = 0, visible = 0;
  for (const [price, quantity] of item.lots) {
    const level = book.lots[index];
    if (!level || price !== level[0] || !positive(quantity)) return false;
    visible += quantity; atLevel += quantity;
    if (atLevel > level[1]) return false;
    if (atLevel === level[1]) { index++; atLevel = 0; }
  }
  return book.units > visible;
}

/** Read matching order books for the selected plan's depth-limited inputs. */
export function createDepthReader({fetchImpl = globalThis.fetch, now = Date.now} = {}) {
  const cache = new Map(), pending = new Map();
  const verified = new WeakMap(), revisions = new Map();
  let revision=0;
  let queue = Promise.resolve(), backoffUntil = 0;

  async function fetchBook(houseKey, id, stamp) {
    if (now() < backoffUntil) return null;
    const url = `${SALES_URL}/m/${houseKey}/item/${id}?hours=1&v=${stamp}`;
    let response;
    try {
      response = await fetchImpl(url, {
        headers:{'User-Agent':'Goblinworks-Desktop/1.1', Accept:'application/json'},
        signal:AbortSignal.timeout(10_000),
      });
    } catch {
      // A disconnected computer should wait once per batch, not once per reagent.
      backoffUntil = now() + 30_000;
      return null;
    }
    if (response.status === 429 || response.status === 503) {
      const header = response.headers?.get('Retry-After');
      const seconds = header && /^\d+$/.test(header) ? Number(header) : null;
      const until = seconds !== null ? now() + seconds * 1000 : Date.parse(header);
      backoffUntil = Number.isFinite(until) ? Math.max(now() + 1_000, until) : now() + retryDelay;
    }
    if (!response.ok) return null;
    return readBook(await response.json(), houseKey, id, stamp);
  }

  function lookup(houseKey, id, stamp) {
    const key = houseKey + '/' + stamp + '/' + id, hit = cache.get(key);
    if (hit && hit.expires > now()) {
      cache.delete(key); cache.set(key, hit);
      return hit.book;
    }
    if (pending.has(key)) return pending.get(key);
    // The source asks clients to fetch item histories one at a time. Share the
    // queue across simultaneous requests and coalesce the same item and snapshot.
    const work = queue.then(() => fetchBook(houseKey, id, stamp)).catch(() => null).then(book => {
      pending.delete(key);
      cache.set(key, {book, expires:book ? Infinity : now() + retryDelay});
      if (cache.size > maxCachedItems) cache.delete(cache.keys().next().value);
      return book;
    });
    pending.set(key, work);
    queue = work;
    return work;
  }

  return {
    // A renderer in a different window can refresh its copy when another page
    // verifies extra depth without a new hourly source snapshot.
    statusWithDepth(status) {
      if(!revisions.size)return status;
      return {...status,markets:status.markets.map(state=>{
        const current=revisions.get(state.region+':'+state.house_id);
        return current&&current.snapshot===state.snapshot_utc&&current.limited===state.limited_depth?
          {...state,depth_revision:current.revision}:state;
      })};
    },
    // Only reuse supplements verified for this exact in-memory published snapshot.
    withCachedDepth(baseMarket) {
      const extension=verified.get(baseMarket);
      return extension ? {...baseMarket,items:{...baseMarket.items,...Object.fromEntries(extension)}} : baseMarket;
    },
    async get(region, houseId, baseMarket, itemIds) {
      const items = {};
      if (!Object.hasOwn(REGIONS, region) || !HOUSES.includes(houseId) || !Array.isArray(itemIds) ||
          baseMarket?.region !== region || baseMarket.house_id !== houseId) return {items};
      const stamp = Date.parse(baseMarket.snapshot_utc);
      if (!positive(stamp)) return {items};
      const key = REGIONS[region] + '-2-' + houseId;
      await Promise.all([...new Set(itemIds)].map(async id => {
        if (!positive(id)) return;
        const item = baseMarket.items?.[id];
        if (item?.kind !== 'c' || !positive(item.lowest) || !positive(item.listed) || !Array.isArray(item.lots)) return;
        if (!item.lots.every(lot => Array.isArray(lot) && lot.length === 2 && lot.every(positive))) return;
        const visible = item.lots.reduce((sum, lot) => sum + lot[1], 0);
        if (visible >= item.listed) return;
        const book = await lookup(key, id, stamp);
        if (book && extendsKnownLots(item, book)) {
          items[id] = {...item, lots:book.lots.map(([price, units]) => [price, units])};
        }
      }));
      if (Object.keys(items).length) {
        const extension=verified.get(baseMarket)??new Map();
        let changed=false;
        for (const [id,item] of Object.entries(items)) {
          if(!extension.has(id))changed=true;
          extension.delete(id); extension.set(id,item);
          if (extension.size>maxCachedItems) extension.delete(extension.keys().next().value);
        }
        verified.set(baseMarket,extension);
        if(changed)revisions.set(region+':'+houseId,{snapshot:baseMarket.snapshot_utc,limited:baseMarket.limited_depth,revision:++revision});
      }
      return {items};
    }
  };
}
