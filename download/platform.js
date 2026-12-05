// Some Mac browsers identify every Mac as Intel. Only indicate the OS family.
const isMobile = navigator.userAgentData?.mobile ||
  /Android|iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const reportedPlatform = navigator.userAgentData?.platform || navigator.platform;
const os = !isMobile && (/^Win/i.test(reportedPlatform) ? 'windows' :
  /^Mac/i.test(reportedPlatform) ? 'mac' : undefined);
if (os) {
  for (const link of document.querySelectorAll('[data-os]')) {
    if (link.dataset.os === os) link.classList.add('is-platform');
  }
}
