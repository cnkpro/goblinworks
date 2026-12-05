const staleAfter = 2 * 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});

export const basisLabel = basis => basis === 'ask' ? 'Current ask' : 'Inferred sales (24h)';

function timeOf(value) {
  return typeof value === 'number' ? value : Date.parse(value);
}

export function utc(value) {
  const stamp = timeOf(value);
  return Number.isFinite(stamp) ? dateFormat.format(stamp)+' UTC' : '';
}

export function freshness(value, now=Date.now()) {
  const stamp = timeOf(value);
  if (!Number.isFinite(stamp)) return 'Snapshot time unavailable';
  if (stamp > now) return 'Future snapshot time';
  return now-stamp > staleAfter ? 'Stale snapshot' : 'Recent snapshot';
}

/** Feed state, age and the timestamp describe independent properties of a quote. */
export function snapshotLabel(value, {pending=false,limited=false,imported=false,now=Date.now()}={}) {
  const timestamp = utc(value);
  const flags = [freshness(value,now),timestamp];
  if (imported) flags.push('Imported report');
  else if (limited) flags.push('Limited auction depth');
  else if (pending && timestamp) flags.push('Previous matched book');
  return flags.filter(Boolean).join(' · ');
}
