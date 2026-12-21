const tokenEl = document.getElementById('token');
const portEl = document.getElementById('port');
const msgEl = document.getElementById('msg');

chrome.storage.local.get(['subdropToken', 'subdropPort'], (data) => {
  if (data.subdropToken) tokenEl.value = String(data.subdropToken);
  if (data.subdropPort) portEl.value = String(data.subdropPort);
});

document.getElementById('save').addEventListener('click', () => {
  const token = tokenEl.value.trim();
  const port = Math.max(1, Math.min(65535, Number(portEl.value) || 8830));
  chrome.storage.local.set({ subdropToken: token, subdropPort: port }, () => {
    msgEl.textContent = 'Saved locally.';
  });
});

document.getElementById('open').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return;
  chrome.runtime.sendMessage({ action: 'openInSubdrop', url: tab.url });
});
