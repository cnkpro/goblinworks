export const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);

export function options(values, selected) {
  return values.map(entry => {
    const [value,label] = Array.isArray(entry) ? entry : [entry,entry];
    return '<option value="'+escape(value)+'"'+(selected===value?' selected':'')+'>'+escape(label)+'</option>';
  }).join('');
}
export const marketText = c => [c.region,c.realm,c.ruleset,c.faction].join(' · ');
export const characterText = c => c.name+' · '+c.account+' / '+c.realm+' · '+c.region+' '+c.ruleset+' '+c.faction;
export function professionText(p) {
  return p.name+' '+(p.skill ?? '?')+'/'+(p.maxSkill ?? '?')+(p.specialization?' · '+p.specialization:'');
}
export const stateNames = [['learned','Learned'],['not-learned','Not learned'],['unknown','Unknown']];
export const sorted = items => [...new Set(items)].sort((a,b)=>a.localeCompare(b));
