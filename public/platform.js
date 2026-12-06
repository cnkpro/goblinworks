// The Pages build marks its documents explicitly. Desktop and test callers keep the local API.
export const isWeb = globalThis.document?.documentElement?.dataset.platform === 'web';

export function marketStatusUrl() {
  // Share one CDN cache entry per minute while still noticing a new Pages deployment promptly.
  return isWeb ? './data/markets/status.json?t=' + Math.floor(Date.now() / 60_000) : '/api/v2/status';
}

export function marketBookUrl({region, house_id, revision}) {
  const house = encodeURIComponent(region) + '/' + encodeURIComponent(house_id);
  return isWeb ? './data/markets/' + house + '-' + encodeURIComponent(revision) + '.json' : '/api/v2/markets/' + house;
}
