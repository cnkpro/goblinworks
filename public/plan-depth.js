// Cache richer price levels under the same snapshot used for the rest of the plan.
export function createPlanDepth({request=(...args)=>fetch(...args),now=Date.now,onChange=()=>{}}={}) {
  const houses=new Map();
  function entryFor(market) {
    const key=market.region+':'+market.house_id;
    const version=[market.revision,market.snapshot_utc].join('|');
    let entry=houses.get(key);
    if(entry?.version!==version) {
      entry={version,extra:{},attempts:new Map(),busy:new Set(),combined:null};
      houses.set(key,entry);
    }
    return entry;
  }
  function book(market) {
    if(!market?.snapshot_utc)return market;
    const entry=entryFor(market);
    if(!Object.keys(entry.extra).length)return market;
    if(entry.combined?.source!==market)entry.combined={source:market,value:{...market,items:{...market.items,...entry.extra}}};
    return entry.combined.value;
  }
  function quantity(item) {
    return (item?.lots||[]).reduce((sum,lot)=>sum+lot[1],0);
  }
  function check(market,shopping) {
    if(!market?.snapshot_utc)return;
    const entry=entryFor(market);
    const candidates=shopping.filter(m=>{
      const item=entry.extra[m.id]||market.items[m.id];
      return item?.kind==='c' && (m.cost===null && m.covered<Math.min(m.buy,item.listed) ||
        m.replacement===null && m.replacementCovered<Math.min(m.needed,item.listed));
    }).map(m=>m.id);
    // Keep requests small, particularly when opening a saved multi-profession plan.
    if(entry.busy.size)return;
    const ids=candidates.filter(id=>(entry.attempts.get(id)??-Infinity)+120_000<=now()).slice(0,8);
    if(!ids.length)return;
    for(const id of ids){entry.attempts.set(id,now());entry.busy.add(id);}
    const params=new URLSearchParams({items:ids.join(','),snapshot:market.snapshot_utc});
    const url='/api/v2/markets/'+market.region+'/'+market.house_id+'/depth?'+params;
    (async()=>{
      let improved=false;
      try{
        const response=await request(url);
        if(!response.ok)return;
        const {items}=await response.json();
        for(const id of ids) {
          const item=items?.[id];
          if(item?.kind==='c' && quantity(item)>quantity(entry.extra[id]||market.items[id])){
            entry.extra[id]=item;
            entry.combined=null;
            improved=true;
          }
        }
      }catch{ /* The current book and partial quotes remain usable offline. */ }
      finally{
        entry.busy.clear();
        if(houses.get(market.region+':'+market.house_id)===entry)onChange(market,improved);
      }
    })();
  }
  function checking(market){return market?.snapshot_utc ? entryFor(market).busy.size : 0;}
  return {book,check,checking};
}
