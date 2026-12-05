import {coins} from '../../detail.js';
import {escape as h,options} from '../view.js';
import {characterLabel} from '../eligibility.js';
import {utc} from '../../provenance.js';
import {scheduleFactory,cooldownKey} from '../operations/scheduler.js';

export const strategies=[['cash','Lowest additional cash'],['economic','Lowest economic cost'],['manual','Manual sourcing'],['buy','Buy intermediates'],['make','Make eligible intermediates']];
const methodNames={auto:'Use strategy',auction:'Buy at auction',vendor:'Buy from vendor',make:'Manufacture',gather:'Gather manually',wait:'Wait',stock:'Use owned stock',owned:'Use owned stock'};
const amount=value=>Number.isSafeInteger(value)?coins(value):'<span class="pl-missing">Unknown</span>';
const count=n=>Number.isSafeInteger(n)?n.toLocaleString('en'):'Unknown';
const pairs=(values)=>'<dl class="mc-values">'+values.map(([k,v])=>'<div><dt>'+h(k)+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>';
const block=(title,body,id)=>'<details data-mc-panel="'+id+'" class="mc-section"><summary>'+h(title)+'</summary>'+body+'</details>';
const list=rows=>'<ul class="mc-list">'+rows.map(s=>'<li>'+s+'</li>').join('')+'</ul>';
export const duration=seconds=>Number.isFinite(seconds)&&seconds>=0?(seconds>=3600?(seconds/3600).toLocaleString('en',{maximumFractionDigits:1})+' h':seconds>=60?Math.ceil(seconds/60)+' min':Math.ceil(seconds)+' s'):'Unknown';
const operationNames={craft:'Make',purchase:'Buy',transfer:'Transfer',list:'Prepare listing',gather:'Gather',wait:'Wait',vendor:'Buy at vendor',auction:'Buy at auction'};
export function chainSummary(result,{catalog,doc,plan,frozen}){
  const item=id=>catalog.items[id]?.name||'Item '+id;
  const byRecipe=new Map([...catalog.recipes,...(catalog.actions||[])].map(r=>[r.id,r]));
  const people=new Map(doc.characters.map(c=>[c.id,c]));
  const person=id=>people.has(id)?characterLabel(people.get(id)):id?'Archived or missing character':'Unassigned';
  const capacity=!frozen&&doc.orders?.length?scheduleFactory({doc,catalog}).capacity:[];
  function sourceTiming(a){
    if(a.method==='auction'||a.method==='vendor')return 'Purchase and delivery depend on the player.';
    if(a.method!=='make')return '';
    const recipe=byRecipe.get(a.recipeId),slots=recipe?capacity.filter(c=>c.key===cooldownKey(recipe,a.characterId)):[];
    const held=slots.some(s=>!s.end)?'Reserved cooldown capacity has unknown release.':slots.length?'Reserved through '+utc(Math.max(...slots.map(s=>Date.parse(s.end))))+'.':'';
    const castTime=recipe?.seconds_per_craft>0?duration(recipe.seconds_per_craft*a.crafts)+' estimated active crafting.':'Active crafting time unknown.';
    return [a.readyAt?'Cooldown until '+utc(a.readyAt)+'.':'',held,castTime].filter(Boolean).join(' ');
  }
  const hints=[...new Set([...(result.blockers||[]),...(result.warnings||[])])];
  const f=result.financials||{};
  const metrics=pairs([['Cash required',amount(f.cash)],['Est. external proceeds',amount(f.revenue)],['Est. economic profit',amount(f.profit)]]);
  const finances=block('Cost breakdown',pairs([['Recorded cost of used stock',amount(f.historical)],['Replacement cost',amount(f.replacement)],
    ['Sale value of stock consumed',amount(f.opportunity)],['Crafting overhead',amount(f.overhead)],['Economic cost',amount(f.economicCost)],
    ['Incremental manufacturing value',amount(f.incremental)]])+'<p>Sale value uses estimated proceeds after auction fees. Unknown acquisition costs remain unpriced.</p>','costs');
  const components=result.components||[], byParent=new Map(), rendered=new Set();
  for(const node of components){const key=node.parentId; if(!byParent.has(key))byParent.set(key,[]);byParent.get(key).push(node);}
  function branch(node,depth){
    if(rendered.has(node.id)||depth>40)return '';
    rendered.add(node.id);
    const choice=plan.choices?.[node.itemId]||{},alts=node.alternatives||[];
    const controlOptions=[['auto','Use planning strategy']];
    const variantKey=alt=>JSON.stringify([alt.method,alt.recipeId||'',alt.characterId||'']);
    const unique=new Set();
    for(const a of alts){
      const key=variantKey(a);if(unique.has(key))continue;unique.add(key);
      const label=a.method==='make'?(byRecipe.get(a.recipeId)?.name||a.recipeId||'Make')+' · '+person(a.characterId):methodNames[a.method]||a.method;
      controlOptions.push([key,label]);
    }
    for(const method of ['auction','gather','wait']){
      const key=variantKey({method});if(!unique.has(key)){unique.add(key);controlOptions.push([key,methodNames[method]]);}
    }
    const selected=choice.method&&choice.method!=='auto'?variantKey(choice):'auto';
    if(selected!=='auto' && !unique.has(selected))controlOptions.push([selected,'Saved choice · '+(methodNames[choice.method]||choice.method)]);
    const controls=frozen||!node.parentId?'':'<div class="mc-controls"><label>Source and producer<select data-mc-source="'+h(node.itemId)+'">'+options(controlOptions,selected)+'</select></label>'+
      '<label>Warehouse stock<select data-mc-stock="'+h(node.itemId)+'">'+options([['auto','Use planning strategy'],['yes','Apply available stock first'],['no','Keep available stock']],choice.useStock===true?'yes':choice.useStock===false?'no':'auto')+'</select></label></div>';
    const why=alts.length?'<ul class="mc-options">'+alts.map(a=>'<li>'+h((methodNames[a.method]||a.method)+(a.recipeId?' · '+(byRecipe.get(a.recipeId)?.name||a.recipeId):'')+(a.characterId?' · '+person(a.characterId):''))+
      ' · cash '+amount(a.cash)+' · economic cost '+amount(a.economic)+(a.reason?'<small>'+h(a.reason)+'</small>':'')+'<small>'+h(sourceTiming(a))+'</small>'+'</li>').join('')+'</ul>':'';
    const children=(byParent.get(node.id)||[]).map(child=>branch(child,depth+1)).join('');
    return '<details class="mc-node" data-mc-node="'+h(node.id)+'"><summary><strong>'+h(item(node.itemId))+'</strong><span>× '+count(node.quantity)+' · '+h(methodNames[node.method]||node.method||'Unresolved')+'</span></summary>'+
      '<div class="mc-node-info"><p>'+h(node.reason||'')+'</p>'+
      (node.producerId?'<p>Crafter · '+h(person(node.producerId))+'</p>':'')+'<p>Applied stock '+count(node.owned)+' · Held '+count(node.reserved)+' · Transferable '+count(node.transferable)+' · Required after stock '+count(node.missing)+(node.projectedUsed?' · From earlier crafts '+count(node.projectedUsed):'')+
      (node.crafts?' · '+count(node.crafts)+' crafts':'')+(node.surplus?' · '+count(node.surplus)+' surplus':'')+'</p>'+
      controls+(why?'<details><summary>Compare sources</summary>'+why+'</details>':'')+'</div>'+children+'</details>';
  }
  const ids=new Set(components.map(c=>c.id));
  const roots=components.filter(c=>!ids.has(c.parentId));
  const tree=[...roots,...components].map(n=>branch(n,0)).join('');
  const shopping=result.shopping||[],transfers=result.transfers||[],surplus=result.surplus||[];
  const purchases=shopping.length?list(shopping.map(s=>h(item(s.itemId))+' × '+count(s.quantity)+' · '+h(methodNames[s.method]||s.method)+' · '+amount(s.cost)+(s.reason?'<small>'+h(s.reason)+'</small>':'')))+'<button type="button" class="subtle-btn" data-mc-copy>Copy shopping list</button>':'<p>No external purchases in this calculation.</p>';
  const move=t=>h(item(t.itemId))+' × '+count(t.quantity)+' · '+h(person(t.fromCharacterId))+' → '+h(person(t.characterId));
  const surplusView=surplus.length?block('Surplus materials',list(surplus.map(s=>h(item(s.itemId))+' × '+count(s.quantity)+' · '+h(person(s.characterId))+
    (frozen?' · '+(s.sell?'Planned sale':'Keep for warehouse'):'<label class="mc-check"><input type="checkbox" data-mc-surplus="'+h(s.itemId)+'" '+(s.sell?'checked':'')+'>Plan an external sale</label>'))),'surplus'):'';
  const ops=result.operations||[],ordinal=new Map(ops.map((op,i)=>[op.id,i+1]));
  const sequence='<ol class="mc-list">'+ops.map(op=>'<li><strong>'+h(operationNames[op.type]||op.type)+' '+h(item(op.itemId))+' × '+count(op.quantity)+'</strong> · '+h(person(op.characterId))+
    '<small>'+(op.readyAt?'Cooldown until '+h(utc(op.readyAt))+' · ':'')+(op.cooldownSeconds?'Cooldown '+duration(op.cooldownSeconds)+' · ':'')+(op.dependsOn?.length?'After '+op.dependsOn.map(id=>'#'+(ordinal.get(id)||'?')).join(', '):'Independent step')+(op.blockers?.length?' · '+h(op.blockers.join(' · ')):'')+'</small></li>').join('')+'</ol>';
  return metrics+finances+(hints.length?block('Requirements and assumptions ('+hints.length+')',list(hints.map(h)),'blockers'):'')+
    '<h3>Manufacturing tree</h3>'+(tree||'<p class="pl-empty">No component path available.</p>')+
    block('Shopping list ('+shopping.length+')',purchases,'shopping')+
    (transfers.length?block('Character transfers ('+transfers.length+')',list(transfers.map(move)),'transfers'):'')+surplusView+
    block('Production sequence ('+ops.length+')',sequence,'sequence');
}

export function comparison(rows){
  return '<div class="pl-scroll"><table><caption class="sr">Sourcing strategies for the same product and quantity</caption><thead><tr>'+
    ['Strategy','Cash required','Economic cost','Est. proceeds','Est. profit','Transfers','Craft steps','Active time','Cooldowns','Blockers'].map(h=>'<th>'+h+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(({mode,result:r})=>'<tr><th scope="row">'+h(strategies.find(([k])=>k===mode)?.[1]||mode)+'</th>'+
      [amount(r.financials.cash),amount(r.financials.economicCost),amount(r.financials.revenue),amount(r.financials.profit),
        r.transfers.length,r.operations.filter(op=>op.type==='craft').length,duration(r.activeSeconds),Array.isArray(r.cooldownOperations)?r.cooldownOperations.length:r.cooldownOperations,r.blockers.length].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+
    '</tbody></table></div><p>Each strategy uses the same market snapshot. Local decisions can leave a cheaper combination unexplored.</p>';
}
