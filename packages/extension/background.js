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
    if (token) {
      // Optional quick health check with user-pasted local install token
      try {
        await fetch(`http://127.0.0.1:${port}/api/health`, {
          headers: { 'X-Subdrop-Token': token },
        });
      } catch {
        // Still open /new so the user sees the local app state
      }
    }
    await chrome.tabs.create({ url: target });
    sendResponse({ ok: true, target });
  })();
  return true;
});
