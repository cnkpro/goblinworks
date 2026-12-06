import {createDepthReader as createSharedReader} from '../../public/market-depth.js';

export function createDepthReader(options = {}) {
  return createSharedReader({...options, headers:{'User-Agent':'Goblinworks-Desktop/1.1', Accept:'application/json'}});
}
