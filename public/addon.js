const $ = id => document.getElementById(id);
const marketName = (houses, houseId) => (houses.get(Number(houseId)) || []).join(' · ');
const dateFormat = new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});

async function request(action, settings) {
  const options = settings === undefined ? {cache:'no-store'} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(settings),
  };
  const response = await fetch('/api/addon/' + action, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not change the addon connection.');
  return result;
}

export function setupAddon({houses, currentMarket, overheads}) {
  const dialog = $('addon-dialog');
  const controls = ['addon-region','addon-house','addon-basis','addon-primary','addon-folder','addon-disconnect'];
  const options = [...houses].map(([id]) => new Option(marketName(houses,id), String(id)));
  $('addon-house').replaceChildren(...options);
  let status = null, busy = false, pollTimer, sequence = 0;
  let feedback = '';
  function render() {
    for (const id of controls) $(id).disabled = busy || !status;
    const connected = Boolean(status?.connected);
    $('addon-primary').textContent = connected ? 'Save market' : 'Install and connect…';
    $('addon-folder').hidden = !connected;
    $('addon-disconnect').hidden = !connected;
    $('addon-status').hidden = !connected;
    $('addon-instruction').textContent = connected
      ? 'Goblinworks updates the connected addon when a new app version opens. Restart WoW after an addon update. Use /reload for new prices.'
      : 'Select your game’s _forever_ folder or its Interface/AddOns folder to install the addon.';
    $('addon-feedback').textContent = feedback;
    if (connected) {
      $('addon-location').textContent = status.folder;
      $('addon-version').textContent = status.addonVersion ? 'Goblinworks '+status.addonVersion : 'Waiting to verify the installed version';
      $('addon-market').textContent = [status.region, marketName(houses,status.houseId),
        status.basis === 'ask' ? 'Current ask' : 'Recent sales'].join(' · ');
      const timestamp = Date.parse(status.snapshotTime);
      const notes = [];
      if (Number.isFinite(timestamp)) {
        notes.push(dateFormat.format(timestamp)+' UTC');
        if (status.limitedDepth) notes.push('Limited auction depth');
        else if (status.pending || Date.now()-timestamp>2*60*60*1000) notes.push('Stale snapshot');
        notes.push(Number(status.priced).toLocaleString('en')+' of '+Number(status.total).toLocaleString('en')+' recipes priced');
      } else notes.push('Waiting for this house’s first auction snapshot.');
      $('addon-snapshot').textContent = notes.join(' · ');
    }
  }
  function showError(text='') {
    $('addon-error').textContent = text; $('addon-error').hidden = !text;
  }
  function populate(state) {
    const initial = state.connected ? state : currentMarket();
    $('addon-region').value = initial.region;
    $('addon-house').value = String(initial.houseId);
    $('addon-basis').value = initial.basis;
  }
  async function refresh(initial=false) {
    if (busy || !dialog.open) return;
    const ticket=++sequence;
    try {
      const next = await request('status');
      if (busy || ticket!==sequence || !dialog.open) return;
      if (initial || !status) populate(next);
      status = next; render();
      if (next.error) showError(next.error);
      else if (!feedback) showError();
    } catch (error) { if (ticket===sequence && dialog.open) showError(error.message); }
  }
  function settings() {
    return {region:$('addon-region').value, houseId:Number($('addon-house').value), basis:$('addon-basis').value, overheads};
  }
  async function change(action) {
    if (busy || !status) return;
    busy = true; ++sequence; feedback = ''; showError(); render();
    let actionError;
    try {
      const next = await request(action, action==='disconnect' ? {} : settings());
      status = next;
      if (!next.cancelled) {
        feedback = action==='disconnect' ? 'Disconnected. The installed addon keeps its last export.'
          : action==='connect' ? 'Addon installed. Restart WoW and enable Goblinworks.'
          : 'Market saved. Enter /reload in WoW to load the new values.';
        if (next.connected) populate(next);
      }
    } catch (error) {
      actionError=error.message;
    } finally {
      busy=false; render(); showError(actionError || status?.error);
    }
  }
  $('open-addon').onclick=()=>{
    if (dialog.open) return;
    feedback=''; showError(); dialog.showModal();
    render(); refresh(true);
    pollTimer=setInterval(()=>refresh(),5000);
  };
  dialog.addEventListener('close',()=>{ clearInterval(pollTimer); ++sequence; });
  $('close-addon').onclick=()=>dialog.close();
  $('addon-primary').onclick=()=>change(status?.connected?'configure':'connect');
  $('addon-folder').onclick=()=>change('connect');
  $('addon-disconnect').onclick=()=>change('disconnect');
  return {
    async updateOverheads() {
      const next = await request('overheads',{overheads});
      if (dialog.open && !busy) { status=next;render();showError(next.error); }
    },
  };
}
