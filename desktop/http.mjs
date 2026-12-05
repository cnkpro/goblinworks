import { readFile } from 'node:fs/promises';
import { extname, resolve, relative, isAbsolute, sep } from 'node:path';
import { handleFactory } from './factory/routes.mjs';
import { createDepthReader } from './markets/depth.mjs';
import { HOUSES } from './markets/feeds.mjs';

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
  return !!url && ['/', '/index.html', '/tutorial.html', '/factory.html'].includes(url.pathname);
}

export function isSourceLink(value) {
  try { return sourceLinks.has(new URL(value).href); } catch { return false; }
}

export function createAppHandler({publicDir, service, addon, factory, characterImport, chooseAddonFolder, software, restartForUpdate, depthReader = createDepthReader()}) {
  const root = resolve(publicDir);
  return async request => {
    const url = appAddress(request.url);
    const head = request.method === 'HEAD';
    const response = (body, status = 200, type = 'text/plain; charset=utf-8') =>
      new Response(head ? null : body, {status, headers:{...hardening, 'Content-Type':type, 'Cache-Control':'no-store'}});
    const json = (object, status) => response(JSON.stringify(object), status, media['.json']);
    if (!url) return response('Unknown application origin.', 403);
    if (url.pathname === '/api/factory' || url.pathname.startsWith('/api/factory/')) {
      return handleFactory({request, pathname:url.pathname, factory, characterImport, json});
    }
    if (url.pathname.startsWith('/api/software/')) {
      if (!software) return json({error:'Software updates unavailable.'}, 503);
      if (url.pathname === '/api/software/status' && (request.method === 'GET' || head)) return json(software.status());
      const action = url.pathname.slice('/api/software/'.length);
      if (!['check','restart'].includes(action)) return response('Unknown update action.', 404);
      if (request.method !== 'POST') return response('Method not supported.', 405);
      if ((request.headers.get('Origin') && request.headers.get('Origin') !== 'app://goblinworks') ||
          request.headers.get('Sec-Fetch-Site') === 'cross-site' || request.headers.get('Content-Type') !== 'application/json') {
        return response('Application request required.', 403);
      }
      if (action === 'restart' && !restartForUpdate()) return json({error:'No update is ready.'}, 409);
      if (action === 'check') void software.check();
      return json(software.status(), 202);
    }
    if (url.pathname.startsWith('/api/addon/')) {
      const action = url.pathname.slice('/api/addon/'.length);
      if (!addon) return json({error:'Addon connection unavailable.'}, 503);
      if (action === 'status' && (request.method === 'GET' || head)) return json(await addon.status());
      if (!['connect','configure','overheads','disconnect'].includes(action)) return response('Unknown addon action.', 404);
      if (request.method !== 'POST') return response('Method not supported.', 405);
      const origin = request.headers.get('Origin');
      if ((origin && origin !== 'app://goblinworks') || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
        return response('Unknown application origin.', 403);
      }
      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
        return json({error:'Expected JSON settings.'}, 415);
      }
      try {
        const input = await request.text();
        if (input.length > 512_000) return json({error:'Addon settings are too large.'}, 413);
        const body = JSON.parse(input);
        const keys = action === 'overheads' ? ['overheads'] : action === 'disconnect' ? [] : ['region','houseId','basis','overheads'];
        if (!body || Array.isArray(body) || typeof body !== 'object' ||
            Object.keys(body).some(key=>!keys.includes(key)) || keys.some(key=>!Object.hasOwn(body,key))) {
          return json({error:'Invalid addon settings.'}, 400);
        }
        if (action === 'disconnect') return json(await addon.disconnect());
        if (action === 'connect') {
          const folder = await chooseAddonFolder();
          if (!folder) return json({...await addon.status(), cancelled:true});
          return json(await addon.connect(folder,body));
        }
        if (action === 'overheads' && !(await addon.status()).connected) return json(await addon.status());
        return json(await addon.configure(body));
      } catch (error) {
        return json({error:error instanceof SyntaxError ? 'Invalid settings document.' : error.message}, 400);
      }
    }
    if (url.pathname === '/api/v2/refresh' && request.method === 'POST') {
      // The service coalesces overlapping scans. A manual request need not keep
      // the renderer waiting while all 24 upstream feeds are checked.
      Promise.resolve().then(() => service.refreshNow()).catch(error => console.error('Market refresh failed:', error.message));
      return json({accepted:true}, 202);
    }
    if (request.method !== 'GET' && !head) return response('Method not supported.', 405);

    try {
      if (url.pathname === '/api/v2/status') {
        const status=await service.status();
        return json(depthReader.statusWithDepth?.(status)??status);
      }
      const depth = /^\/api\/v2\/markets\/(EU|NA)\/(\d{3})\/depth$/.exec(url.pathname);
      if (depth) {
        const region = depth[1], houseId = Number(depth[2]);
        if (!HOUSES.includes(houseId)) return json({error:'Unknown auction house.'}, 404);
        const rawIds = url.searchParams.get('items') || '';
        const snapshot = url.searchParams.get('snapshot');
        if (!snapshot || rawIds.length > 263 || !/^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,23}$/.test(rawIds)) {
          return json({error:'A snapshot and up to 24 item IDs are required.'}, 400);
        }
        const market = await service.getMarket(region, houseId);
        if (!market || market.snapshot_utc !== snapshot) return json({items:{},error:'Market snapshot changed.'}, 409);
        const ids = [...new Set(rawIds.split(',').map(Number))].filter(id => Object.hasOwn(market.items, id));
        if (head || !ids.length) return json({items:{}});
        return json(await depthReader.get(region, houseId, market, ids));
      }
      const house = /^\/api\/v2\/markets\/(EU|NA)\/(\d{3})$/.exec(url.pathname);
      if (house) {
        const market = await service.getMarket(house[1], Number(house[2]));
        return market ? json(depthReader.withCachedDepth?.(market)??market) : json({error:'Market snapshot unavailable.'}, 404);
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
