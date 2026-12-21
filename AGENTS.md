# AGENTS.md

Guidelines for coding agents working on `subdrop`:

- Keep server strictly bound to `127.0.0.1`, Host-allowlisted (`421`), and token-gated (`X-Subdrop-Token`).
- Never accept executable/model paths over HTTP. Never send stored API keys to caller-supplied `baseUrl`.
- Never use `shell: true` with `spawn`; always pass `'--'` before URLs.
- All UI strings belong in `src/i18n/locales/{en,ko}.ts` (no Hangul elsewhere in `src/`).
- Escape all untrusted transcript/LLM/motion fields in HTML/DOM (`esc()` / `escapeHtml()`).
- Run `npm run preflight` after edits.
