import {createDepthReader} from './market-depth.js';

// Deeper commodity lots are available through the source's read-only, CORS-enabled
// endpoint. The shared reader validates them against the exact published snapshot.
export function createWebDepthRequest(options) {
  const reader = createDepthReader(options);
  return async (url, market) => {
    const params = new URL(url, 'https://goblinworks.invalid').searchParams;
    if (!market || market.snapshot_utc !== params.get('snapshot')) {
      return Response.json({items:{}}, {status:409});
    }
    const ids = (params.get('items') || '').split(',').map(Number);
    return Response.json(await reader.get(market.region, market.house_id, market, ids));
  };
}
