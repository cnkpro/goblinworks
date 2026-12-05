import {escape, options, sorted, stateNames} from './view.js';

export function listedRecipes(catalog, character) {
  const active = catalog.recipes;
  const ids = new Set(active.map(r=>r.id));
  const retired = Object.keys(character.recipes).filter(id=>!ids.has(id)).map(id=>({
    id, name:id, profession:id.split(':')[0], retired:true
  }));
  return [...active,...retired].sort((a,b)=>a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

const pageSize = 25;
export function recipeDirectory(host, character, catalog, change, confirm, prefs={}) {
  const recipes=listedRecipes(catalog,character);
  host.innerHTML='<div class="fx-filters"><label>Search recipes<input type="search" id="recipe-query" placeholder="Recipe name or ID"></label>'+
    '<label>Profession<select id="recipe-prof">'+options([['','All professions'],...sorted(recipes.map(r=>r.profession))],'')+'</select></label>'+
    '<label>Ownership<select id="recipe-filter">'+options([['','All ownership'],...stateNames,['retired','Retired recipes']],'')+'</select></label></div>'+
    '<div class="fx-actions"><button class="subtle-btn" id="select-page">Select page</button><button class="subtle-btn" id="select-all">Select all matches</button><button class="text-btn" id="clear-selection">Clear</button></div>'+
    '<div class="fx-actions"><label class="fx-label">Set selected recipes to<select id="bulk-state">'+options(stateNames,'learned')+'</select></label><button class="subtle-btn" id="apply-ownership" disabled>Apply to selected</button></div>'+
    '<div class="fx-filter-count" id="recipe-count" aria-live="polite"></div><ul class="fx-rows" id="knowledge-list"></ul><div class="fx-pages"><button class="subtle-btn" id="recipes-prev">Previous</button><span id="recipe-page"></span><button class="subtle-btn" id="recipes-next">Next</button></div>';
  const el=id=>host.querySelector('#'+id);
  el('recipe-query').value=prefs.query||'';
  el('recipe-prof').value=prefs.prof||'';
  el('recipe-filter').value=prefs.state||'';
  let page=prefs.page||1,selected=new Set(prefs.selected||[]),filtered=[],visible=[],busy=false;
  function selection() {
    prefs.selected=[...selected];prefs.page=page;
    el('recipe-count').textContent=filtered.length.toLocaleString()+' matches · '+selected.size.toLocaleString()+' selected';
    el('apply-ownership').disabled=busy||!selected.size;
    el('clear-selection').disabled=!selected.size;
    for(const box of el('knowledge-list').querySelectorAll('[data-select]'))box.checked=selected.has(box.dataset.select);
  }
  function draw() {
    const query=el('recipe-query').value.trim().toLowerCase(), profession=el('recipe-prof').value, state=el('recipe-filter').value;
    Object.assign(prefs,{query:el('recipe-query').value,prof:profession,state});
    filtered=recipes.filter(r=>(!profession||r.profession===profession) && (!query||[r.name,r.id].some(s=>s.toLowerCase().includes(query))) &&
      (!state||(state==='retired'?r.retired:(character.recipes[r.id]||'unknown')===state)));
    page=Math.min(page,Math.max(1,Math.ceil(filtered.length/pageSize)));
    visible=filtered.slice((page-1)*pageSize,page*pageSize);
    el('knowledge-list').innerHTML=visible.map(r=>{
      const id=escape(r.id), name=escape(r.name);
      return '<li class="fx-row"><label class="fx-check"><input type="checkbox" data-select="'+id+'"><span><strong>'+name+'</strong><small>'+
        escape(r.profession)+(r.retired?' · Retired from current catalog':' · '+id)+'</small></span></label>'+
        '<select data-state="'+id+'" aria-label="Ownership of '+name+'">'+options(stateNames,character.recipes[r.id]||'unknown')+'</select></li>';
    }).join('') || '<li class="fx-empty">No recipes match these filters.</li>';
    el('recipe-page').textContent=filtered.length?'Page '+page+' of '+Math.ceil(filtered.length/pageSize):'';
    el('recipes-prev').disabled=page===1;el('recipes-next').disabled=page*pageSize>=filtered.length;
    selection();
  }
  async function apply(ids,state) {
    if (busy) return;
    busy=true; selection();
    try {
      const updated=await change(ids,state);
      character=updated.characters.find(c=>c.id===character.id);
      selected.clear();
    } finally {busy=false;if(host.isConnected && character)draw();}
  }
  el('recipe-query').oninput=el('recipe-prof').onchange=el('recipe-filter').onchange=()=>{page=1;selected.clear();draw();};
  el('select-page').onclick=()=>{visible.forEach(r=>selected.add(r.id));selection();};
  el('select-all').onclick=()=>{filtered.forEach(r=>selected.add(r.id));selection();};
  el('clear-selection').onclick=()=>{selected.clear();selection();};
  el('recipes-prev').onclick=()=>{page--;draw();};
  el('recipes-next').onclick=()=>{page++;draw();};
  el('knowledge-list').onchange=async e=>{
    if(e.target.dataset.select){const id=e.target.dataset.select;e.target.checked?selected.add(id):selected.delete(id);selection();}
    if(e.target.dataset.state)await apply([e.target.dataset.state],e.target.value).catch(()=>{});
  };
  el('apply-ownership').onclick=async()=>{
    const ids=[...selected],state=el('bulk-state').value;
    const label=stateNames.find(([key])=>key===state)?.[1];
    if(await confirm('Update recipe ownership?',character.name+' · '+ids.length+' selected recipes will be marked '+label.toLowerCase()+'.','Update ownership'))
      await apply(ids,state).catch(()=>{});
  };
  draw();
}
