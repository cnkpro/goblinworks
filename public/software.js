const byId = id => document.getElementById(id);
const dialog = byId('method-dialog');
const description = byId('software-state');
const check = byId('software-check');
const restart = byId('software-restart');
const notice = byId('software-notice');
const bannerButton = byId('software-restart-banner');
let ticket = 0, timer;

function display({phase, currentVersion, milestone, target, message, checkedAt}) {
  const installed = milestone ? milestone+' (package '+currentVersion+'). ' : 'Installed version '+currentVersion+'. ';
  const ready = phase === 'ready';
  const descriptions = {
    idle:'Automatic updates are on.',
    checking:'Checking GitHub for a new release…',
    current:'Up to date.' + (checkedAt ? ' Last checked at ' + new Date(checkedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) + '.' : ''),
    downloading:'Downloading version ' + target + '…',
    preparing:'Preparing version ' + target + ' for installation…',
    ready:'Version ' + target + ' will install when you quit. Your connected WoW addon updates when the new app opens.',
    error:message + ' Goblinworks will retry automatically.',
    unavailable:'Automatic software updates are available in the packaged Mac and Windows apps.',
  };
  description.textContent = installed + descriptions[phase];
  check.hidden = ready || phase === 'unavailable';
  check.disabled = !['idle','current','error'].includes(phase);
  restart.hidden = !ready;
  notice.hidden = !ready;
  if (ready) byId('software-notice-text').textContent = 'Goblinworks ' + target + ' is ready. It will install when you quit.';
  bannerButton.disabled = restart.disabled = false;
}

async function refresh(action = 'status') {
  const sequence = ++ticket;
  clearTimeout(timer);
  if (action === 'check') check.disabled = true;
  if (action === 'restart') bannerButton.disabled = restart.disabled = true;
  try {
    const options = action === 'status' ? {} : {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'};
    const response = await fetch('/api/software/' + action, options);
    if (!response.ok) throw new Error('Could not read the software update status.');
    const state = await response.json();
    if (sequence !== ticket) return;
    display(state);
    if (action === 'restart') bannerButton.disabled = restart.disabled = true;
  } catch (error) {
    if (sequence !== ticket) return;
    description.textContent = error.message;
    check.disabled = bannerButton.disabled = restart.disabled = false;
  } finally {
    if (sequence === ticket) timer = setTimeout(() => refresh(), dialog.open ? 2500 : 60_000);
  }
}
check.onclick = () => refresh('check');
restart.onclick = bannerButton.onclick = () => refresh('restart');
dialog.addEventListener('toggle', () => { if (dialog.open) refresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
refresh();
