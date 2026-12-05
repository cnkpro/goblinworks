import {characterMatchesMarket} from '../eligibility.js';
import {buildChain} from '../manufacturing/chain.js';
import {recipeGraph} from '../manufacturing/graph.js';
import {availableStock,canUseStock,reservedQuantities} from '../stock.js';
import {cooldownKey,cooldownState,timedRecipe} from './resources.js';
import {scheduleFactory} from './scheduler.js';
export {cooldownKey,cooldownState,groupFor,timedRecipe} from './resources.js';

export function cooldownPortfolio({doc,catalog,market,basis='recent',overheads={},now=Date.now(),schedule}){
  const graph=recipeGraph(catalog),slots=(schedule||scheduleFactory({doc,catalog,now})).capacity;
  const byGroup=new Map(),rows=[],reserved=reservedQuantities(doc);
  for(const s of slots){if(!byGroup.has(s.key))byGroup.set(s.key,[]);byGroup.get(s.key).push(s);}
  const actions=(catalog.actions||[]).filter(timedRecipe);
  for(const character of doc.characters.filter(c=>characterMatchesMarket(c,market))){
    const known=Object.entries(character.recipes||{}).filter(([,state])=>state==='learned').map(([id])=>graph.recipes.get(id))
      .filter(r=>r&&timedRecipe(r));
    for(const recipe of new Set([...known,...actions.filter(r=>character.professions?.some(p=>p.name===r.profession))])){
      const state=cooldownState(doc,character,recipe,now),holds=byGroup.get(cooldownKey(recipe,character.id))||[];
      const plan={characterId:character.id,recipeId:recipe.id,quantity:recipe.quantity,mode:'cash',choices:{}};
      const stamp=Date.parse(market?.snapshot_utc),ageHours=doc.operationsSettings?.maxAgeHours??24;
      const priceUsable=!market?.limited_depth&&Number.isFinite(stamp)&&stamp<=now+300000&&now-stamp<=ageHours*3600000;
      const profit=priceUsable?buildChain({doc,catalog,market,plan,basis,overheads,now}).financials.profit:null;
      const duration=recipe.cooldown_seconds>0?recipe.cooldown_seconds:null;
      const unknownHold=holds.some(h=>!h.end);
      const next=state.readyAt&&!unknownHold&&!state.blockers.length?Math.max(now,Date.parse(state.readyAt),...holds.map(h=>Date.parse(h.end))):null;
      const horizon=now+7*86400000,weeklyCapacity=next!=null&&duration?
        Math.max(0,Math.ceil((horizon-next)/(duration*1000))):null;
      const status=state.blockers.length?(state.status==='unknown'?'unknown':'blocked'):holds.length?'reserved':state.status;
      const inputs=recipe.materials.map(m=>{
        const lots=(doc.inventory||[]).filter(e=>e.itemId===m.item&&canUseStock(e,character,doc)&&
          (e.characterId===character.id||[0,2,3].includes(catalog.items[e.itemId]?.binding)));
        return {itemId:m.item,quantity:m.count,available:lots.reduce((n,e)=>n+availableStock(e,doc,null,reserved),0),
          reserved:lots.reduce((n,e)=>n+(reserved.get(e.id)||0),0)};
      });
      rows.push({...state,characterId:character.id,recipeId:recipe.id,itemId:recipe.output_id,profession:recipe.profession,status,inputs,
        blockedBy:[...new Set(holds.map(h=>h.orderId))],profit,perDay:profit!=null&&duration?Math.round(profit*86400/duration):null,
        weeklyCapacity,nextAvailableAt:next==null?null:new Date(next).toISOString(),durationSeconds:duration,
        remainingSeconds:state.readyAt?Math.max(0,Math.ceil((Date.parse(state.readyAt)-now)/1000)):null});
    }
  }
  return rows.sort((a,b)=>a.characterId.localeCompare(b.characterId)||a.groupKey.localeCompare(b.groupKey)||
    (b.profit??-Infinity)-(a.profit??-Infinity)||a.recipeId.localeCompare(b.recipeId));
}
