import { readFile } from 'node:fs/promises';
import { extname, resolve, relative, isAbsolute, sep } from 'node:path';

export const home = 'app://goblinworks/';
const sourceLinks = new Set([
  'https://wago.tools/db2/',
  'https://auctionhouse.tk.gg/data/',
  'https://wowforeverhq.com/professions/cooking/',
  'https://github.com/RuslanMunasipov/quest-murder-prices',
  'https://github.com/cnkpro/goblinworks',
  'https://github.com/cnkpro/goblinworks/releases',
  'https://github.com/cnkpro/goblinworks/blob/main/docs/TUTORIAL.md',
]);
const media = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.woff2':'font/woff2',
  '.csv':'text/csv; charset=utf-8', '.py':'text/plain; charset=utf-8',
};
const hardening = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://render.worldofwarcraft.com; connect-src 'self'; font-src 'self'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function appAddress(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'app:' && url.host === 'goblinworks' && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export function isDocument(value) {
  const url = appAddress(value);
  return !!url && ['/', '/index.html', '/tutorial.html'].includes(url.pathname);
}

export function isSourceLink(value) {
  try { return sourceLinks.has(new URL(value).href); } catch { return false; }
}

export function createAppHandler({publicDir, service}) {
  const root = resolve(publicDir);
  return async request => {
    const url = appAddress(request.url);
    const head = request.method === 'HEAD';
    const response = (body, status = 200, type = 'text/plain; charset=utf-8') =>
      new Response(head ? null : body, {status, headers:{...hardening, 'Content-Type':type, 'Cache-Control':'no-store'}});
    const json = (object, status) => response(JSON.stringify(object), status, media['.json']);
    if (!url) return response('Unknown application origin.', 403);
    if (url.pathname === '/api/v2/refresh' && request.method === 'POST') {
      // The service coalesces overlapping scans. A manual request need not keep
      // the renderer waiting while all 24 upstream feeds are checked.
      Promise.resolve().then(() => service.refreshNow()).catch(error => console.error('Market refresh failed:', error.message));
      return json({accepted:true}, 202);
    }
    if (request.method !== 'GET' && !head) return response('Method not supported.', 405);

    try {
      if (url.pathname === '/api/v2/status') return json(await service.status());
      const house = /^\/api\/v2\/markets\/(EU|NA)\/(\d{3})$/.exec(url.pathname);
      if (house) {
        const market = await service.getMarket(house[1], Number(house[2]));
        return market ? json(market) : json({error:'Market snapshot unavailable.'}, 404);
      }

      const pathname = decodeURIComponent(url.pathname);
      const parts = pathname.split('/').slice(1);
      if (parts.some(part => part === '..' || part === '.' || /[\\:\0]/.test(part))) {
        return response('Invalid asset path.', 400);
      }
      const file = resolve(root, pathname === '/' ? 'index.html' : parts.join('/'));
      const subpath = relative(root, file);
      if (!subpath || subpath === '..' || subpath.startsWith('..' + sep) || isAbsolute(subpath)) {
        return response('Invalid asset path.', 400);
      }
      const type = media[extname(file)];
      if (!type) return response('Asset unavailable.', 404);
      return response(await readFile(file), 200, type);
    } catch (error) {
      if (error instanceof URIError) return response('Invalid asset path.', 400);
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR') return response('Asset unavailable.', 404);
      console.error('Could not read application data:', error.message);
      return response('Application data unavailable.', 500);
    }
  };
}
