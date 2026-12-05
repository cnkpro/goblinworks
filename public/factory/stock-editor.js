import {escape,options,characterText} from './view.js';

export const locations=[['bags','Character bags'],['bank','Character bank'],['mail','Mail'],['auction','Auction inventory'],['warehouse','Manual warehouse']];
export const bindings=[['unknown','Unknown binding'],['unbound','Unbound'],['soulbound','Soulbound'],['account-bound','Account-bound']];
export const whereText=key=>locations.find(([id])=>id===key)?.[1]||key;
export const bindingText=key=>bindings.find(([id])=>id===key)?.[1]||key;

export function stockEditor(dialog,doc,catalog,{entry,selectedId,save,confirm}){
  const c=entry||{}, itemName=id=>catalog?.items?.[id]?.name||'Item '+id;
  const characters=doc.characters.filter(p=>!p.archived||p.id===c.characterId);
  const old=entry?.source==='manual';
  const names=Object.entries(catalog?.items||{});
  dialog.innerHTML='<div class="method-body"><button class="dialog-close" aria-label="Close stock editor">×</button><h2 id="stock-title">'+
    (old?'Edit stock':entry?'Replace observed count':'Add stock')+'</h2><form class="fx-form"><div class="fx-fields">'+
    '<label>Character<select name="characterId">'+options(characters.map(p=>[p.id,characterText(p)]),c.characterId||selectedId||characters[0]?.id)+'</select></label>'+
    '<label>Storage location<select name="location">'+options(locations,c.location||'warehouse')+'</select></label></div>'+
    '<label>Item name or item ID<input name="item" type="text" list="stock-items" required autocomplete="off" placeholder="Search the catalog or enter an ID" value="'+escape(c.itemId?c.itemId+' · '+itemName(c.itemId):'')+'"><datalist id="stock-items"></datalist></label>'+
    '<div class="fx-fields"><label>Quantity<input name="quantity" type="number" step="1" min="0" required value="'+escape(c.quantity??1)+'"></label>'+
    '<label>Binding<select name="binding">'+options(bindings,c.binding||'unknown')+'</select></label>'+
    '<label>Acquisition cost per unit (copper)<input name="acquisitionUnitCopper" type="number" step="1" min="0" placeholder="Unknown" value="'+escape(c.acquisitionUnitCopper)+'"></label>'+
    '<label>Strategic reserve (units)<input name="strategicReserve" type="number" step="1" min="0" required value="'+escape(c.strategicReserve??0)+'"></label></div>'+
    '<p class="fx-hint" id="stock-hint"></p><p class="fx-error" role="alert"></p><div class="fx-actions"><button class="fx-primary" type="submit">Save stock</button><button class="subtle-btn" data-cancel type="button">Cancel</button></div></form></div>';
  const form=dialog.querySelector('form'), field=name=>form.elements.namedItem(name), hint=form.querySelector('#stock-hint');
  const suggestions=form.querySelector('#stock-items');
  const suggest=()=>{
    const query=field('item').value.trim().toLowerCase();
    suggestions.replaceChildren(...names.filter(([id,v])=>id.startsWith(query)||v.name?.toLowerCase().includes(query)).slice(0,40).map(([id,v])=>new Option(id+' · '+v.name)));
  };
  function explain(){hint.textContent=['bags','bank'].includes(field('location').value)?'A manual count replaces synced stock for this character, item and location. The override persists on later imports.':'Leave acquisition cost blank when you do not know what you paid. Strategic reserves stay out of automatic allocation.';}
  field('item').oninput=suggest;field('location').onchange=explain;suggest();explain();
  dialog.querySelector('.dialog-close').onclick=dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  form.onsubmit=async event=>{
    event.preventDefault();
    const text=field('item').value.trim(), id=text.match(/^(\d+)(?:\s·\s.*)?$/);
    const matches=id?[]:names.filter(([,v])=>v.name?.toLowerCase()===text.toLowerCase());
    const itemId=Number(id?.[1]||(matches.length===1?matches[0][0]:0));
    const error=form.querySelector('.fx-error'), button=form.querySelector('[type=submit]');
    try {
      if(!Number.isSafeInteger(itemId)||itemId<=0)throw new Error('Choose a matching item or enter its numeric item ID.');
      const next={characterId:field('characterId').value,itemId,location:field('location').value,binding:field('binding').value,
        quantity:Number(field('quantity').value),strategicReserve:Number(field('strategicReserve').value),
        acquisitionUnitCopper:field('acquisitionUnitCopper').value===''?null:Number(field('acquisitionUnitCopper').value)};
      if(old)next.id=c.id;
      const overrides=doc.inventory.some(e=>e.source==='addon'&&e.characterId===next.characterId&&e.itemId===itemId&&e.location===next.location);
      if(overrides&&!await confirm('Replace observed inventory?', 'The manually entered quantity will replace this character’s observed count for this item and location.','Use manual count'))return;
      button.disabled=true;await save(next);dialog.close();
    }catch(e){error.textContent=e.message;}finally{button.disabled=false;}
  };
  dialog.showModal();
}
