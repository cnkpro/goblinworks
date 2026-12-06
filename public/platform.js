// The Pages build marks its documents explicitly. Desktop and test callers keep the local API.
export const isWeb = globalThis.document?.documentElement?.dataset.platform === 'web';

// Pages projects belonging to one GitHub account share an origin. Prefix even
// the old Copper & Ladle migration keys before touching storage in staging.
const staging = isWeb && document.documentElement.dataset.environment === 'staging';
export function profileStorageKey(key) {
  return staging ? 'goblinworks-staging:' + key : key;
}

export const profileStorage = {
  getItem(key) { return globalThis.localStorage.getItem(profileStorageKey(key)); },
  setItem(key, value) { globalThis.localStorage.setItem(profileStorageKey(key), value); }
};

export function marketStatusUrl() {
  // Share one CDN cache entry per minute while still noticing a new Pages deployment promptly.
  return isWeb ? './data/markets/status.json?t=' + Math.floor(Date.now() / 60_000) : '/api/v2/status';
}

export function marketBookUrl({region, house_id, revision}) {
  const house = encodeURIComponent(region) + '/' + encodeURIComponent(house_id);
  return isWeb ? './data/markets/' + house + '-' + encodeURIComponent(revision) + '.json' : '/api/v2/markets/' + house;
}
