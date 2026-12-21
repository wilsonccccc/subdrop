# subdrop browser companion (Chrome / Edge, MV3)

A tiny open-source Manifest V3 extension that adds an **Open in subdrop** button below YouTube videos (never overlaid on the player) and sends the link to your local `subdrop` app on `127.0.0.1:8830`.

## Load unpacked
1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select `packages/extension`.
4. Click the extension icon, paste the contents of `~/.subdrop/token` once, and press **Save settings**.

## Privacy
- Zero analytics, zero remote servers, zero cookie reading.
- Only contacts `http://127.0.0.1:<port>`.
