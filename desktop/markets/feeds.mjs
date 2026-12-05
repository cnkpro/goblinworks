import { createHash } from 'node:crypto';

export const PRICE_URL = 'https://github.com/RuslanMunasipov/quest-murder-prices/releases/download/current';
export const SALES_URL = 'https://auctionhouse.tk.gg/api';
export const HOUSES = [110, 113, 116, 111, 114, 117, 119, 120, 121, 123, 124, 125];
export const REGIONS = { EU: 'eu', NA: 'us' };
export const marketKey = (region, id) => region + '-' + id;
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const positive = n => Number.isSafeInteger(n) && n > 0;
const sourceRegion = name => ({ eu: 'EU', us: 'NA' })[name];
const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

function requireValid(condition, error) {
  if (!condition) throw new Error(error);
}

export function priceIndex(bytes) {
  const [header, ...lines] = decode(bytes).split(/\r?\n/);
  requireValid(header.trim() === '#qmi 1', 'Unrecognized price release index.');
  const result = new Map();
  for (const line of lines) {
    if (!line.startsWith('file=')) continue;
    const row = Object.fromEntries(line.trim().split(/\s+/).map(part => part.split('=')));
    if (!/^(eu|us)-\d+\.txt$/.test(row.file)) continue;
    const id = Number(row.house), region = sourceRegion(row.region);
    if (!region || !HOUSES.includes(id)) continue;
    const key = marketKey(region, id), stamp = Number(row.snapshot), size = Number(row.bytes);
    requireValid(row.file === row.region + '-' + id + '.txt' && /^[a-f0-9]{64}$/.test(row.sha256)
      && positive(stamp) && positive(size) && !result.has(key), 'Invalid house in price release index.');
    result.set(key, { stamp, size, hash: row.sha256 });
  }
  return result;
}

export function salesIndex(bytes) {
  const { houses } = JSON.parse(decode(bytes));
  requireValid(Array.isArray(houses), 'Invalid sales index.');
  const result = new Map();
  for (const h of houses) {
    const region = sourceRegion(h.region);
    if (!region || !HOUSES.includes(h.house) || h.key !== h.region + '-2-' + h.house || h.snapshot == null) continue;
    const key = marketKey(region, h.house);
    requireValid(positive(h.snapshot) && h.snapshot % 1000 === 0 && !result.has(key), 'Invalid timestamp in sales index.');
    result.set(key, h.snapshot / 1000);
  }
  return result;
}

function readLots(fields) {
  const [kind, , min, quartile, mid, total, auctions, depth] = fields;
  requireValid(fields.length === 8, 'Invalid price row.');
  const [lowest, p25, median, listed, count] = [min, quartile, mid, total, auctions].map(Number);
  const lots = depth.split(',').map(lot => lot.split('x').map(Number));
  requireValid([lowest, p25, median, listed, count].every(positive) && lowest <= p25 && p25 <= median
    && count <= listed && lots.length <= Math.min(count, 5) && lots[0][0] === lowest, 'Invalid lot summary.');
  let previous = lowest, seen = 0;
  for (const lot of lots) {
    const [price, units] = lot;
    requireValid(lot.length === 2 && lot.every(positive) && price >= previous, 'Invalid or unsorted cheapest lots.');
    previous = price;
    seen += units;
  }
  requireValid(seen + count - lots.length <= listed && (count !== lots.length || seen === listed),
    'Lot quantities differ from listing total.');
  return { kind, lowest, listed, lots, sold: null, value: null };
}

export function priceBook(bytes, entry, region, id, wanted) {
  requireValid(bytes.byteLength === entry.size && digest(bytes) === entry.hash, 'Price release changed during download.');
  const [header, ...lines] = decode(bytes).split(/\r?\n/);
  requireValid(header.trim() === '#qmp 1', 'Unrecognized house price format.');
  const headers = new Map(), items = {};
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const equals = line.indexOf('=');
    if (equals !== -1) {
      const field = line.slice(0, equals);
      requireValid(!headers.has(field), 'Duplicate price header.');
      headers.set(field, line.slice(equals + 1));
      continue;
    }
    const fields = line.split(/\s+/);
    requireValid(['c', 'i'].includes(fields[0]) && /^\d+$/.test(fields[1]), 'Invalid auction row.');
    if (!wanted.has(Number(fields[1]))) continue;
    requireValid(!Object.hasOwn(items, fields[1]), 'Duplicate auction item.');
    items[fields[1]] = readLots(fields);
  }
  requireValid(headers.get('region') === REGIONS[region] && headers.get('house') === String(id)
    && headers.get('snapshot') === String(entry.stamp), 'Price book does not match the house and timestamp in its index.');
  return items;
}

function salesAt(units, value) {
  return Number.isSafeInteger(units) && Number.isSafeInteger(value) && units >= 0 && value >= units
    && (units > 0 || value === 0) ? { sold: units, value } : { sold: null, value: null };
}

/** A same-source preview can only use unit quantities proven to be at the lowest ask. */
function previewItem(item, fields) {
  const read = name => item.o[fields[name]];
  const lowest = read('ask'), next = read('ask2'), listed = read('listed'), listings = read('listings'), depth = read('depth5');
  if (!lowest || !listed || !listings) return null;
  requireValid([lowest, listed, listings].every(positive) && listings <= listed
    && (next == null || (positive(next) && next > lowest)), 'Invalid same-source quote.');
  let known = 1;
  if (listings === 1) known = listed;
  else if (positive(depth) && depth <= listed && next != null && next * 100 > lowest * 105) known = depth;
  const kind = item.nc ? 'i' : 'c';
  let lots = [[lowest, known]];
  if (kind === 'i') {
    // When each listing holds one unit its displayed ask equals the full lot buyout.
    lots = listed === listings ? Array.from({ length: Math.min(5, known) }, () => [lowest, 1]) : [];
  }
  return { kind, lowest, listed, lots };
}

/** Attach matching sales to a verified price book, or build a clearly marked single-source preview. */
export function applyOverview(bytes, region, id, stamp, wanted, book = null) {
  const feed = JSON.parse(decode(bytes));
  const key = REGIONS[region] + '-2-' + id;
  requireValid(feed?.house?.key === key && feed.t === stamp * 1000, 'Sales book does not match the house and timestamp in its index.');
  const names = book ? ['vol24', 'value24'] : ['ask', 'ask2', 'listed', 'listings', 'depth5', 'vol24', 'value24'];
  requireValid(Array.isArray(feed.items) && Array.isArray(feed.f), 'Invalid market overview.');
  const fields = {};
  for (const name of names) {
    const index = feed.f.indexOf(name);
    requireValid(index >= 0 && feed.f.lastIndexOf(name) === index, 'Missing or duplicate market overview column.');
    fields[name] = index;
  }
  const last = Math.max(...Object.values(fields)), result = book || {}, seen = new Set();
  for (const item of feed.items) {
    requireValid(positive(item?.id), 'Invalid overview item identifier.');
    if (!wanted.has(item.id) || (book && !Object.hasOwn(book, item.id))) continue;
    requireValid(!seen.has(item.id) && Array.isArray(item.o) && item.o.length > last, 'Invalid or duplicated market item.');
    seen.add(item.id);
    const quote = book ? book[item.id] : previewItem(item, fields);
    if (quote) result[item.id] = { ...quote, ...salesAt(item.o[fields.vol24], item.o[fields.value24]) };
  }
  return result;
}

export function marketFiles(region, id, entry, salesTime) {
  const prefix = REGIONS[region];
  return {
    price: entry ? PRICE_URL + '/' + prefix + '-' + id + '.txt?v=' + entry.hash : null,
    sales: SALES_URL + '/m/' + prefix + '-2-' + id + '?v=' + salesTime * 1000
  };
}
