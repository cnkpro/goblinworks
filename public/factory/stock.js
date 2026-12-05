// The feed groups realms together. Physical inventory still belongs to one realm and faction.
const normalize = value => String(value ?? '').trim().normalize('NFC').toLowerCase();
export function sameStockMarket(a, b) {
  return ['region','realm','ruleset','faction'].every(k => normalize(a?.[k]) && normalize(a[k]) === normalize(b?.[k]));
}

export function canUseStock(entry, recipient, doc, owner = doc.characters.find(c => c.id === entry.characterId)) {
  if (!owner || !recipient || owner.archived || recipient.archived || !['bags','bank','warehouse'].includes(entry.location)) return false;
  if (!sameStockMarket(entry.market,owner) || !sameStockMarket(entry.market,recipient)) return false;
  if (owner.id === recipient.id) return true;
  if (entry.binding === 'unbound') return true;
  // A mapped game account is more specific than the player's display label.
  if (entry.binding !== 'account-bound') return false;
  if (owner.gameAccount || recipient.gameAccount) {
    return Boolean(owner.gameAccount && recipient.gameAccount && normalize(owner.gameAccount) === normalize(recipient.gameAccount));
  }
  return Boolean(owner.account && normalize(owner.account) === normalize(recipient.account));
}

export function reservedQuantities(doc, exceptPlan = null) {
  const counts = new Map();
  for (const plan of doc.reservations ?? []) {
    if (plan.planId === exceptPlan) continue;
    for (const row of plan.allocations) counts.set(row.inventoryId, (counts.get(row.inventoryId) ?? 0) + row.quantity);
  }
  return counts;
}
export function hasStockConflict(entry, doc) {
  return entry.source !== 'manual' && (doc.observations ?? []).some(scope =>
    scope.conflictAt && scope.characterId === entry.characterId && scope.location === entry.location);
}
export function availableStock(entry, doc, planId = null, reserved = reservedQuantities(doc,planId)) {
  if (hasStockConflict(entry,doc)) return 0;
  return Math.max(0, entry.quantity - entry.strategicReserve - (reserved.get(entry.id) ?? 0));
}
