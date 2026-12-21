async function getConfig() {
  const data = await chrome.storage.local.get(['subdropPort', 'subdropToken']);
  const port = Number(data.subdropPort) || 8830;
  const token = String(data.subdropToken || '').trim();
  return { port: port >= 1 && port <= 65535 ? port : 8830, token };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.action !== 'openInSubdrop' || !msg.url) return;
  (async () => {
    const { port, token } = await getConfig();
    const cleanUrl = String(msg.url);
    const target = `http://127.0.0.1:${port}/new?url=${encodeURIComponent(cleanUrl)}`;
    let authStatus = null;
    if (token) {
      // Authenticated handoff check with user-pasted local install token (never put token in tab URL!)
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/projects`, {
          headers: { 'X-Subdrop-Token': token },
        });
        authStatus = res.status;
      } catch {
        authStatus = 0;
      }
    }
    await chrome.tabs.create({ url: target });
    sendResponse({ ok: true, target, authStatus });
  })();
  return true;
});
