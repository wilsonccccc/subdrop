// Adds a quiet "Open in subdrop" button in YouTube's metadata row BELOW the video.
// Never overlays the YouTube player iframe.
(function () {
  const BTN_ID = 'subdrop-open-btn';

  function findVisibleHost() {
    const candidates = document.querySelectorAll('#top-row #actions, ytd-watch-metadata #actions');
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  function injectButton() {
    const existing = document.getElementById(BTN_ID);
    if (existing && existing.getBoundingClientRect().height > 0) return;
    if (existing) existing.remove();
    if (!location.search.includes('v=')) return;
    const host = findVisibleHost();
    if (!host) return;

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = 'Open in subdrop';
    btn.style.cssText = [
      'margin-left:8px',
      'padding:0 14px',
      'height:36px',
      'display:inline-flex',
      'align-items:center',
      'flex:none',
      'border-radius:18px',
      'border:1px solid rgba(22,21,26,0.16)',
      'background:#FBFAF7',
      'color:#16151A',
      'font-size:13px',
      'font-weight:600',
      'cursor:pointer',
      'font-family:-apple-system,BlinkMacSystemFont,sans-serif',
      'white-space:nowrap',
    ].join(';');
    btn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'openInSubdrop', url: location.href });
    });
    host.appendChild(btn);
  }

  injectButton();
  const obs = new MutationObserver(() => injectButton());
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
