import {isWeb, marketBookUrl, marketStatusUrl} from './platform.js';

const houses = new Map([
  [110,['PvP','Alliance']], [113,['PvP','Horde']], [116,['PvP','Blackwater']],
  [111,['PvE','Alliance']], [114,['PvE','Horde']], [117,['PvE','Blackwater']],
  [119,['RP','Alliance']], [120,['RP','Horde']], [121,['RP','Blackwater']],
  [123,['RP-PvP','Alliance']], [124,['RP-PvP','Horde']], [125,['RP-PvP','Blackwater']]
]);
const key = m => m.region+':'+m.house_id;
const any = { region:'*', ruleset:'*', house:'*' };

async function fetchJSON(path, signal) {
  const response = await fetch(path,{cache:'no-cache',signal});
  if (!response.ok) throw new Error('Market data returned HTTP '+response.status+'.');
  return response.json();
}

/** Subscribe to matched snapshots for only the markets in the current view. */
export function createMarketFeed({onUpdate,onError}) {
  let scope=any, status=null, catalog=null, active=false, running=false, again=false, timer, controller;
  const cache=new Map();
  function wanted(m) {
    const labels=houses.get(m.house_id);
    return labels && (scope.region==='*'||scope.region===m.region)
      && (scope.ruleset==='*'||scope.ruleset===labels[0])
      && (scope.house==='*'||scope.house===labels[1]);
  }
  function emit(loading=false,error='') {
    onUpdate({catalog,status,markets:[...cache.values()].filter(wanted),loading,error});
  }
  async function refresh() {
    if (!active) return;
    if (running) {again=true;return;}
    running=true; controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),60000);
    try {
      [catalog,status]=await Promise.all([
        catalog || fetchJSON(new URL('./assets/catalog.json',import.meta.url),controller.signal),
        fetchJSON(marketStatusUrl(),controller.signal)
      ]);
      if (!Array.isArray(catalog.recipes)||!Array.isArray(status.markets)) throw new Error('Manufacturing data is incomplete.');
      const needed=status.markets.filter(m=>{
        const existing=cache.get(key(m));
        return wanted(m)&&m.revision&&(existing?.revision!==m.revision||existing?.depth_revision!==(m.depth_revision??0));
      });
      if (needed.length) emit(true);
      const failures=[];
      async function loadNext() {
        while (active && needed.length) {
          const m=needed.shift();
          if (!wanted(m)) continue;
          try {
            const result=await fetchJSON(marketBookUrl(m),controller.signal);
            if (result.region!==m.region || result.house_id!==m.house_id || !result.items || !houses.has(result.house_id)) {
              throw new Error('Market identity mismatch.');
            }
            const [ruleset,house]=houses.get(m.house_id);
            cache.set(key(m),{...result,ruleset,house,revision:result.revision || m.revision,depth_revision:m.depth_revision??0});
          } catch { failures.push(m.region+' '+houses.get(m.house_id).join(' ')); }
        }
      }
      await Promise.all(Array.from({length:Math.min(4,needed.length)},loadNext));
      if (active) emit(false,failures.length?'Snapshot download delayed for '+failures.join(', ')+'.':'');
    } catch (e) {
      if (active) {
        const message='Could not refresh market data. The dashboard will try again automatically.';
        emit(false,message);
        if (!catalog) onError?.(message);
      }
    } finally {
      clearTimeout(timeout);running=false;
      if (active && again) {again=false;queueMicrotask(refresh);}
    }
  }
  function visible(){if (!document.hidden) refresh();}
  return {
    start(){if(active)return;active=true;refresh();timer=setInterval(visible,isWeb?60_000:10_000);document.addEventListener('visibilitychange',visible);window.addEventListener('online',visible);},
    stop(){active=false;controller?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visible);window.removeEventListener('online',visible);},
    setScope(next){
      const updated={...any,...next};
      const changed=Object.keys(any).some(k=>scope[k]!==updated[k]);
      scope=updated;
      if (changed&&active) {emit(true);refresh();}
    },
    refresh
  };
}
