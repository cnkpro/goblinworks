// The feed groups realms by ruleset and auction house. Character-to-character transfers
// require a separate realm check; market membership alone cannot establish one.
export const auctionHouses = new Map([
  [110,['PvP','Alliance']], [113,['PvP','Horde']], [116,['PvP','Blackwater']],
  [111,['PvE','Alliance']], [114,['PvE','Horde']], [117,['PvE','Blackwater']],
  [119,['RP','Alliance']], [120,['RP','Horde']], [121,['RP','Blackwater']],
  [123,['RP-PvP','Alliance']], [124,['RP-PvP','Horde']], [125,['RP-PvP','Blackwater']]
]);
const normalized = value => String(value ?? '').trim().toLowerCase();
export function characterMatchesMarket(character, market) {
  const [ruleset,house] = auctionHouses.get(Number(market?.house_id)) || [market?.ruleset,market?.house];
  return Boolean(character && !character.archived && market?.region === character.region &&
    ruleset === character.ruleset && (character.faction === house || house === 'Blackwater'));
}
export function characterLabel(c) {
  return [c.name,c.realm,c.account].filter(Boolean).join(' · ');
}

export function evaluateEligibility(character,recipe,{now=Date.now(),recipeId=recipe?.id}={}) {
  const state = character?.recipes?.[recipeId];
  const ownership = recipe ? (['learned','not-learned'].includes(state) ? state : 'unknown') : 'retired';
  const learned = state === 'learned' ? true : state === 'not-learned' ? false : null;
  const permanent=[], temporary=[], warnings=[], unknown=[];
  function unresolved(list,reason) { list.push(reason); unknown.push(reason); }
  if (!recipe) permanent.push('Recipe is retired from the current catalog.');
  if (character?.archived) permanent.push('Character is archived.');
  if (learned === false) permanent.push('Recipe is recorded as not learned.');
  if (learned === null) unresolved(permanent,'Recipe ownership is unknown.');
  const req = recipe?.requirements;
  if (recipe && !req) unresolved(permanent,'Recipe requirements are unavailable.');
  if (req) {
    const profession = character?.professions?.find(p=>normalized(p.name)===normalized(recipe.profession));
    if (!profession) {
      const message = recipe.profession+' profession is unrecorded.';
      if (character?.manualFields?.includes('professions')) permanent.push(message);
      else unresolved(permanent,message);
    }
    function minimum(label,needed,actual) {
      if (!Number.isInteger(needed) || needed<=0) return;
      if (!Number.isInteger(actual)) unresolved(permanent,label+' is unknown (requires '+needed+').');
      else if (actual<needed) permanent.push(label+' '+actual+' / '+needed+'.');
    }
    if (profession) minimum(recipe.profession+' skill',req.min_skill,profession.skill);
    if (!Number.isInteger(req.min_skill)) unresolved(permanent,'Minimum profession skill is unknown.');
    minimum('Character level',req.min_level,character?.level);
    if (req.specialization) {
      if (!profession?.specialization) unresolved(permanent,'Specialization unconfirmed · '+req.specialization+'.');
      else if (normalized(profession.specialization)!==normalized(req.specialization)) permanent.push('Requires specialization · '+req.specialization+'.');
    }
    for (const rep of (Array.isArray(req.reputation)?req.reputation:req.reputation?[req.reputation]:[])) {
      if (typeof rep.name !== 'string' || !Number.isInteger(rep.standing)) unresolved(permanent,'Reputation requirement is unresolved.');
      else minimum(rep.name+' reputation',rep.standing,character?.reputations?.[rep.name]);
    }
    const unlocks = [['min_level','level'],['specialization','specialization'],['reputation','reputation']].filter(([key])=>req[key]==null);
    if (unlocks.length) warnings.push('Catalog has no verified '+unlocks.map(([,label])=>label).join(', ')+' unlock data.');
    for (const [field,label] of [['tools','Tool'],['stations','Station']]) {
      if (!Array.isArray(req[field])) { unresolved(temporary,label+' requirements are unknown.'); continue; }
      for (const name of req[field]) {
        if (character?.[field]?.some(v=>normalized(v)===normalized(name))) continue;
        const message = label+' access unconfirmed · '+name+'.';
        if (character?.manualFields?.includes(field)) temporary.push(message);
        else unresolved(temporary,message);
      }
    }
    if (Number.isFinite(recipe.cooldown_seconds) && recipe.cooldown_seconds>0 || req.cooldown_group!=null) {
      const keys = [recipeId];
      if (req.cooldown_group!=null) keys.push('group:'+req.cooldown_group);
      const expiries = keys.map(k=>Date.parse(character?.cooldowns?.[k])).filter(Number.isFinite);
      if (!expiries.length) unresolved(temporary,'Cooldown readiness is unknown.');
      else {
        const until=Math.max(...expiries);
        if (until>now) temporary.push('Cooldown active until '+new Date(until).toISOString()+'.');
      }
    } else if (recipe.cooldown_seconds==null) unresolved(temporary,'Cooldown duration is unknown.');
  }
  const blockers=[...permanent,...temporary];
  const eligible = blockers.length>unknown.length ? false : unknown.length ? null : true;
  return {characterId:character?.id,recipeId,ownership,learned,eligible,
    confidence:eligible===null?'unknown':warnings.length?'limited':'known',blockers,warnings,temporary,permanent};
}
export function matchesFactoryFilter(filter,results,profit,selectedId) {
  switch (filter) {
    case 'known': return results.some(r=>r.learned===true);
    case 'eligible': return results.some(r=>r.eligible===true);
    case 'character': return results.some(r=>r.characterId===selectedId && r.eligible===true);
    case 'profitable-known': return profit>0 && results.some(r=>r.learned===true);
    case 'unowned': return Boolean(results.length) && results.every(r=>r.ownership==='not-learned');
    case 'missing': return results.some(r=>r.learned===true && r.blockers.length>0);
    default: return true;
  }
}
