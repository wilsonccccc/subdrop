# subdrop

**Hard-to-follow English AI YouTube videos and interviews → subtitles in your language → watch and learn.**

> **Personal use only:** `subdrop` is a personal, local study tool. Use it on your own computer for your own study. Not for running a public service, redistributing videos/subtitles, or bulk/commercial use. *(Code is MIT licensed; this note is about content rights, not a license change. There is no hosted or public demo service.)*

[한국어 (Main Guide)](README.ko.md) | [English](README.md) · [Usage](docs/usage.md) · [Legal](docs/LEGAL.md)

[![CI](https://img.shields.io/github/actions/workflow/status/woocheol33/subdrop/ci.yml?branch=main&label=CI)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)

`subdrop` was built first for **Korean speakers** struggling with English AI talks and interviews (see [README.ko.md](README.ko.md)), and it works in **any language** — Japanese, Spanish, Chinese, French, German, Vietnamese, Arabic, Hebrew (right-to-left supported), and more.

**Paste a link → get subtitles → your Claude translates into your language → watch with bilingual subtitles.**

`subdrop` has **no AI inside** and stores **no API keys** (like `kordoc`). It grabs subtitles on your computer and plays them cleanly below the YouTube video. Your own Claude does the translation.

---

## Start in 3 steps (any language)

**Install → connect your Claude → say: "translate this video into `<your language>`."**

Prerequisites: Node.js `>=22.13`, `ffmpeg`, and `yt-dlp` (installed separately on your computer).

```bash
# 1. Run from source today (or `npx subdrop open` after npm publish)
git clone https://github.com/woocheol33/subdrop.git
cd subdrop
npm ci && npm run build && npm start

# 2. Connect your own Claude (one command; supports --dry-run / --uninstall / --client / --scope project)
npx -y subdrop@latest setup
# Before npm publish, point MCP at GitHub or your local checkout:
# npx -y github:woocheol33/subdrop mcp
```

Optional Claude Code plugin (both commands are needed):

```bash
claude plugin marketplace add woocheol33/subdrop
claude plugin install subdrop@subdrop
```

Now tell your Claude:

```text
Translate this video into Japanese: 'https://www.youtube.com/watch?v=IwZVXmQdX1E'
```

*(Works for any language — Spanish, Chinese, French, German, Vietnamese, Arabic, Hebrew, Korean, etc. Always quote URLs containing `?` in zsh.)*

Then open the local player (`npx subdrop open`) to watch with bilingual subtitles right below the video.

## CLI & MCP

Extract subtitles straight to files without opening the browser (after npm release, or `node bin/subdrop.mjs`):

```bash
npx subdrop get 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out
```

| MCP Tool | What it does |
| --- | --- |
| `get_video` *(alias: `subtitle_video`)* | Fetches a link or local video and extracts timed subtitles |
| `get_transcript` | Reads subtitles (`json`, `srt`, `vtt`, `ass`, `txt`) |
| `save_translation` | Saves translations in **any language** (BCP-47) and checks line alignment |
| `save_summary` | Saves optional summaries & chapters in any language |
| `save_note` | Saves highlights, memos, or phrases locally |
| `list_library` | Lists saved videos and translation progress |
| `search_library` | Searches transcripts and saved notes |
| `get_study_notes` | Reads your highlights and memos |
| `get_due_reviews` | Lists saved phrases due for review |
| `quiz_video` | Builds flashcards from your saved phrases |

See a real `claude -p --model sonnet` translation round-trip in [docs/claude-skill-demo.md](docs/claude-skill-demo.md).

## Screenshots

**Study view** — subtitles sit cleanly below the YouTube video with both your language and the original English side by side. If a video isn't translated yet, pick any target language and copy the one-line prompt for your Claude.

![subdrop study screen](docs/screenshots/en/study_1440.png)

**Local setup** — connect Claude and check local tools (no API keys).

![subdrop local setup screen](docs/screenshots/en/settings_1440.png)

<details>
<summary>More views: mobile (390 px), shadowing, review cards, and playlists</summary>

![subdrop study view on mobile](docs/screenshots/en/study_390.png)

![subdrop local shadowing practice](docs/screenshots/r6/study_review_shadow_ko.png)

![subdrop review flashcard](docs/screenshots/r6/review_card_ko.png)

![subdrop playlist queue](docs/screenshots/r6/playlist_tab_en.png)

</details>

## Extras (built in, optional)

- **Summaries & Q&A** — save timestamp-linked summaries and ask questions through your Claude.
- **Notes & phrase review** — highlight lines, write memos, review saved phrases, export Anki CSV.
- **Shadowing practice** — loop a line, record locally (deleted right after scoring), compare with Whisper.
- **Exports** — `SRT`, `VTT`, `ASS`, Markdown, PDF, caption burn-in MP4, and MP3 (MP4/MP3 enabled only for your own or licensed/CC videos).
- **Playlists & browser button** — queue videos from a playlist, or load the open-source Chrome/Edge extension in [`packages/extension`](packages/extension/README.md).
- **English / Korean UI chrome** — auto-detected from your browser (fallback English).

## Extra: motion explainer (optional)

`subdrop` does not include a motion-graphics engine. If you ever want to turn your own or licensed/public-domain footage into a short explainer clip, your own Claude can follow [`docs/motion-guideline.md`](docs/motion-guideline.md) (or [`plugins/subdrop/skills/motion-explainer/SKILL.md`](plugins/subdrop/skills/motion-explainer/SKILL.md)).

![Before and after motion explainer authored by real claude CLI on NASA public-domain footage](docs/motion-explainer-example.gif)
<sub>NASA public-domain footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`). Results depend on your own Claude and run locally on your machine.</sub>

## Measured Local Checks

| Check | Input | Result |
| --- | --- | --- |
| Cold start (`node scripts/bench.mjs`) | Empty local DB + UI boot | **`151 ms`** |
| Local Whisper (`mlx-whisper`*, Apple M5 Pro) | NASA upload (`01:07`) | **`39.6 s`** STT |
| Translation alignment check (`save_translation`) | NASA (`26` cues, real `claude -p`) | **`26 / 26` (`100%`)** in `ko`, `ja`, and `es` |
| Live shadowing (`MediaRecorder` + `mlx-whisper`*) | NASA cue 0 audio (`0.0–3.7 s`) | **`100%` (`11 / 11` words)** |
| Linux CPU (Docker — **app only**) | `1:00:06` | *not measured* (`docker` not installed on authoring Mac) |

*<sub>**Docker is app only — no MP4/PDF export and no `claude` CLI inside.** On macOS, `WHISPER_PYTHON=/usr/bin/python3` helps if `HOME` is overridden.</sub>*

## Security, privacy & rights

- **Local-only:** binds to `127.0.0.1`, requires a per-install token (`~/.subdrop/token`, `0600`), zero accounts, zero telemetry, zero API keys stored.
- **What leaves your computer:** `subdrop` sends nothing to AI vendors. Your Claude client sends only what you ask it to translate. Opening a study page embeds the YouTube player and loads thumbnails from Google servers; `yt-dlp` contacts the link you paste.
- **Rights gate:** personal-study links stay preview-only; MP4 burn-in and MP3 export are locked (`403`) server-side unless the video is yours or licensed/CC/public domain.
- **Delete everything:** stop `subdrop`, run `rm -rf ~/.subdrop`, and run `npx -y subdrop@latest setup --uninstall` to remove MCP entries.
- **Disclaimer:** Not affiliated with or endorsed by Anthropic, YouTube/Google, or NASA. Provided **AS IS**; not legal advice. You are responsible for rights to any link or file you use. See [docs/LEGAL.md](docs/LEGAL.md) and [SECURITY.md](SECURITY.md).

## FAQ

**Why Node 22.13+?** Built-in `node:sqlite`, no native compilation.

**`claude` CLI says "Invalid API key"?** Run `unset ANTHROPIC_API_KEY` so `claude` uses your Claude login.

**Note on npm README images:** Images under `docs/` are excluded from the npm tarball to keep installs small; view them on GitHub.

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=woocheol33/subdrop&type=Date)](https://star-history.com/#woocheol33/subdrop&Date)

## Maker

Built by **UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CONTRIBUTING.md](CONTRIBUTING.md)
