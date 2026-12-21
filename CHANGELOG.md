# Changelog

## 0.2.0 (2026-12-21)
- Ground-up rebuild focused on local-first security by design (`127.0.0.1`, Host allowlist `421`, per-install token `~/.subdrop/token`, strict non-GET Origin/Content-Type checks, SSRF-guarded streaming downloads, env-only binary paths, XSS-safe motion stage & `<subdrop-reader>`).
- New Motion-Graphics Mix studio with 8 code-rendered templates (`number`, `bar_compare`, `line_compare`, `steps`, `keyword`, `quote`, `chapter`, `timeline`), live browser preview, timeline editor, rights-gated export, and native `16:9` + `9:16` MP4 export via headless Chromium VP9-alpha + FFmpeg.
- Full-video chunked chapters with outline-hashed document caching (no stale placeholders).
- Complete `en` and `ko` UI, provider metadata, doctor checks, and CLI output.
- Clean workspace lockfile, dot-dir safe SPA deep links, and `prepack` builds.
