import {unlink} from 'node:fs/promises';

const hour = 60 * 60_000;
const retry = 15 * 60_000;

// A running Goblinworks session owns one check, download and staged installation.
// Only a normal quit or an explicit restart hands a prepared bundle to the OS.
export function createSoftwareUpdates({version, milestone, source, installer, cacheDir, enabled = true, now = Date.now}) {
  let phase = enabled ? 'idle' : 'unavailable', target = null, message = '', checkedAt = null;
  let nextCheck = 0, running, controller, timer, stopping = false, shutdown;
  const status = () => ({currentVersion:version, ...(milestone?{milestone}:{}), phase, target, message, checkedAt});

  async function run(signal) {
    try {
      phase = 'checking';
      target = null;
      message = '';
      const release = await source.find(version, {signal});
      signal.throwIfAborted();
      checkedAt = new Date(now()).toISOString();
      nextCheck = now() + hour;
      if (!release) {
        phase = 'current';
        return;
      }
      target = release.version;
      phase = 'downloading';
      const archive = await source.download(release, cacheDir, {signal});
      signal.throwIfAborted();
      phase = 'preparing';
      await installer.prepare(archive, target);
      phase = 'ready';
      // Once staged, the native installer has its own complete copy.
      await unlink(archive).catch(() => {});
    } catch (error) {
      if (stopping && signal.aborted) return;
      nextCheck = now() + retry;
      phase = 'error';
      message = error.message || 'The software update could not be completed.';
    }
  }

  function check() {
    if (!enabled || stopping || phase === 'ready') return Promise.resolve(status());
    if (!running) {
      controller = new AbortController();
      running = run(controller.signal).then(status).finally(() => { running = null; });
    }
    return running;
  }
  function checkDue() {
    if (now() >= nextCheck) return check();
    return Promise.resolve(status());
  }

  return {
    status, check, checkDue,
    async start() {
      if (!enabled || stopping || timer) return;
      timer = setInterval(checkDue, 60_000);
      timer.unref();
      let lastFailure;
      try { lastFailure = await installer.readError(); }
      catch (error) { lastFailure = error.message; }
      if (stopping) return;
      if (lastFailure && phase === 'idle') {
        phase = 'error';
        message = lastFailure;
        nextCheck = now() + retry;
        return;
      }
      await checkDue();
    },
    stop({relaunch = false} = {}) {
      if (shutdown) return shutdown;
      stopping = true;
      clearInterval(timer);
      // Extraction cannot be interrupted safely. Finish staging on a normal quit.
      if (phase === 'checking' || phase === 'downloading') controller?.abort();
      shutdown = (async () => {
        await running;
        if (phase === 'ready') await installer.launch({relaunch});
      })();
      return shutdown;
    },
  };
}
