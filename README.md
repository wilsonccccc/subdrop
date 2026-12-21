# subdrop

**Drop a video link — study with bilingual captions, summaries, and motion-graphics explainers.**

[English](README.md) | [한국어](README.ko.md) · [Usage](docs/usage.md) · [Changelog](CHANGELOG.md) · [Legal](docs/LEGAL.md)

[![CI](https://img.shields.io/github/actions/workflow/status/woocheol33/subdrop/ci.yml?branch=main&label=CI)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)
[![MCP Registry](https://img.shields.io/badge/MCP-io.github.woocheol33%2Fsubdrop-FF5A36.svg)](server.json)

*Made by UCHAL (woocheol33) so anyone can learn from long talks on their own computer, and share feedback so we grow this tool together.*

![subdrop study screen, grounded summary, and 16:9 motion-graphics mix on NASA public-domain footage](docs/readme-hero.gif)
<sub>Recorded locally on NASA public-domain footage: flowing bilingual study screen → 3-line grounded summary → 16:9 motion-graphics mix.</sub>

- **A 1-hour English talk becomes Korean study notes and 20 chapters in under 2 minutes.**
- **A 96-minute podcast turns into bilingual study notes and 31 chapters in about 2.3 minutes.**
- **8 visual card templates turn your own or licensed clips into clean 16:9 and 9:16 videos.**

If subdrop helped you study, a ⭐ helps others find it.

---

## Screenshots

**Study view** — captions sit cleanly below the player, synced word-by-word with chapters on the left and a flowing bilingual transcript on the right.

![subdrop study screen](docs/screenshots/en/study_1440.png)

**Motion-graphics mix** — compact top-center cards keep the footage visible, with stacked timeline lanes and a clickable scene list for long videos.

![subdrop motion-graphics mix editor](docs/screenshots/en/motion_1440.png)

<details>
<summary>Mobile views (390 px)</summary>

![subdrop study view on mobile](docs/screenshots/en/study_390.png)

![subdrop motion-graphics mix on mobile](docs/screenshots/en/motion_390.png)

</details>

## Quick Start

Prerequisites: Node.js `>=22.13`, `ffmpeg`, and `yt-dlp` (installed separately on your machine).

```bash
# Run from source today
git clone https://github.com/woocheol33/subdrop.git
cd subdrop
npm ci && npm run build && npm start

# Or via npm (after npm release)
npx subdrop
```

`subdrop` opens straight into the study screen with a local NASA public-domain sample ready to play. Run `npx subdrop doctor` to check your machine.

Headless CLI (after npm release, or `node bin/subdrop.mjs`):

```bash
npx subdrop 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out --to ko
```

<sub>Always quote URLs containing `?` in zsh (the default macOS shell).</sub>

## Use with Claude

`subdrop` runs locally using your own **`claude` CLI** login by default — no API key needed (API keys are optional). Register it with Claude Desktop or Claude Code in one command:

```bash
# Preview changes without writing files (available after npm release; from source use `node bin/subdrop.mjs setup`)
npx subdrop setup --dry-run

# Register subdrop's MCP server (idempotent, backs up existing config; add --client claude-code or --scope project)
npx subdrop setup

# Remove registered entries anytime
npx subdrop setup --uninstall

# Before npm publish, point MCP directly at GitHub or a local checkout:
# npx -y github:woocheol33/subdrop mcp

# Optional: install the Claude Code plugin (both commands are needed)
claude plugin marketplace add woocheol33/subdrop
claude plugin install subdrop@subdrop
```

![subdrop MCP running end-to-end inside Claude Code](docs/mcp-demo.gif)
<sub>Rendered from a real Claude Code session log calling `subtitle_video`, `get_transcript`, `summarize_video`, and `ask_video` on NASA public-domain footage.</sub>

| MCP Tool | What it does |
| --- | --- |
| `subtitle_video` | Turns a public link or local video into bilingual captions, chapters, and motion scenes |
| `get_transcript` | Reads bilingual captions (`json`), `srt`, `vtt`, or `txt` |
| `summarize_video` | Returns the grounded 3-line summary, key points, chapters, quotes, and action items |
| `ask_video` | Answers questions strictly from the transcript with `[mm:ss]` citations |
| `get_due_reviews` | Lists saved expressions due for daily SM-2 spaced-repetition review |
| `quiz_video` | Builds quiz flashcards from your saved expressions (or key lines) of the last video |
| `get_study_notes` | Reads your highlights, memos, and saved expressions |
| `search_library` | Searches transcripts, memos, and expressions across saved videos |

See a real `claude -p` plugin & review transcript in [docs/claude-skill-demo.md](docs/claude-skill-demo.md).

## Features

- **Read**: flowing chaptered prose synced with playback. Captions stay strictly **below** the YouTube video, including in fullscreen (`V`).
- **Daily review loop (SM-2)**: saved phrases show up as **`N due today`** on the study screen, flip as flashcards in **My videos → Daily review**, and still export to Anki CSV.
- **Local shadowing mode**: A-B loop any cue at `0.75×` / `1×`, record your voice locally (deleted right after scoring), compare with Whisper, and highlight missed words.
- **Summary**: timestamp-grounded 3-line summary, key points, chapters, quotes, action items, and `"Ask this video"` Q&A.
- **Motion mix**: transcript-grounded visual cards with saved **brand presets** (font, accent, dark glass / paper / minimal), **Remake this scene**, editor-ready 2-line **SRT & ASS** export, subtitle burn-in, MP3 extraction, and `16:9` / native `9:16` MP4 export for your own or licensed clips.
- **Playlists & browser companion**: paste a YouTube playlist/channel URL to pick videos into a combined progress queue, or load the open-source MV3 extension in [`packages/extension`](packages/extension/README.md) for a quiet **Open in subdrop** button below YouTube videos (zero player overlay).
- **Library**: bulk links, JSON import, Trash with restore, `/terms` page, `404` page, and full English/Korean UI on desktop and mobile.

### Practice & Editor Views

![subdrop study view with daily review pill and local shadowing practice](docs/screenshots/r6/study_review_shadow_ko.png)

![subdrop motion mix with brand presets, remake scene, and SRT/ASS export](docs/screenshots/r6/motion_r6_presets_ko.png)

## Measured Results

One consistent local run on **2026-12-21** (`claude` CLI `sonnet`; no third-party transcripts, thumbnails, or frames committed). Reproduce cold start on any machine with `node scripts/bench.mjs`:

| Machine / Test | Length | Cold start | First cues | Total | Coverage | Chapters | Motion scenes |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| Apple M5 Pro · EN → KO talk (YT captions) | `1:00:06` | `151 ms` | `27.6 s` | **`112.1 s`** | `99.7%` (963 cues, 0 missing) | 20 | 9 (6 types) |
| Apple M5 Pro · EN → KO podcast (YT captions) | `1:36:03` | `151 ms` | `18.5 s` | **`140.4 s`** | `99.6%` (1,278 cues, 0 missing) | 31 | 12 (6 types) |
| Apple M5 Pro · KO → EN lecture (YT captions) | `23:38` | `151 ms` | `35.8 s` | **`100.7 s`** | `98.1%` (281 cues, 0 missing) | 9 (0 fragments) | 7 (5 types) |
| Apple M5 Pro · NASA upload (`mlx-whisper`*) | `01:07` | `151 ms` | `52.4 s` | **`66.9 s`** *(STT `39.6 s`)* | `91.3%` (21 cues, 0 missing) | 3 | 6 (4 types) |
| Linux CPU (Docker) | `1:00:06` | *not measured* | *not measured* | *not measured* | — | — | — |

*<sub>`docker` CLI is not installed on the authoring Mac, so Linux CPU (Docker) numbers are intentionally left blank until measured. Docker image note: no `claude` CLI or Chromium is bundled inside the container, so use an API key or Ollama and note that MP4/PDF export is unavailable inside the image. Apple Silicon timings above ran under macOS background priority (`taskpolicy -c utility nice -n 15`). Variance across runs in Phase-4 independent testing was YC `112–195 s` and Ilya `140–215 s` depending on Claude CLI latency; R5 now runs outline, summary, and motion plan in 3-way parallel. `subdrop` auto-probes `/usr/bin/python3` and `python3` for `mlx_whisper` / `faster_whisper`; set `WHISPER_PYTHON` to override. Long-video MP4 export stress tests (R2): 10 min / 1,500 cues in `210.9 s` and 60 min / 946 cues in `402.8 s`.</sub>*

## Bring Your Own AI

| Provider | Local? | Auth | Notes |
| --- | --- | --- | --- |
| **Claude CLI** (default) | Local CLI | Logged-in session | Uses your own Claude login; no API key required |
| Ollama | 100% local | None | Zero data leaves your computer |
| Anthropic API | Cloud | `ANTHROPIC_API_KEY` | Optional; saved locally only |
| OpenAI API | Cloud | `OPENAI_API_KEY` | Optional; saved locally only |
| Google Gemini API | Cloud | `GEMINI_API_KEY` | Sent via `x-goog-api-key` header only |
| OpenAI-compatible | Custom | Optional key | LM Studio, vLLM, OpenRouter |

## Embed in Your App

- `@subdrop/core` — motion-graphics validator and deterministic HTML/SVG stage renderer.
- `@subdrop/element` — `<subdrop-reader>` Shadow DOM web component.
- `@subdrop/react` — `<StudyReader />` React component.
- See `examples/` for minimal HTML, Next.js, Python, and MCP snippets.

## Security & privacy

`subdrop` is local-first with **no hosted backend, no accounts, no telemetry, and no analytics**:

- **Network & auth hardening:** binds strictly to `127.0.0.1` by default (Docker uses `HOST=0.0.0.0` with `SUBDROP_ALLOW_NONLOOPBACK_BIND=1`, published on `127.0.0.1:8830`), validates `Host` (`421`) and `Origin` (`403`), requires a per-install session token (`~/.subdrop/token`, mode `0600`) on `/api/*`, reads binary/model paths from env vars only, and loads zero external font CDNs.
- **Stored data:** SQLite library, transcripts, notes, motion JSON, token (`0600`), and optional AI config (`ai-config.json`, `0600`) live in `~/.subdrop/` (mode `0700`; override with `SUBDROP_DATA_DIR`), plus MCP entries you opt into via `setup` (e.g., `~/.claude.json` or `.mcp.json`, removed via `npx subdrop setup --uninstall`) and any `-o` output folder you pass to the CLI.
- **Key safety:** changing any provider's or STT backend's `baseUrl` immediately clears its stored API key, and env keys are never paired with a non-default stored `baseUrl`.
- **What leaves your machine:** only the prompts/transcript excerpts sent to the AI provider you pick (nothing with local `ollama`). The study screen embeds the YouTube player and loads thumbnails from Google servers when opened; `yt-dlp` contacts the site you paste.
- **Delete everything:** stop `subdrop` and run `rm -rf ~/.subdrop` (or reset just the NASA sample with `subdrop reset-demo --yes`). Run `npx subdrop setup --uninstall` to remove MCP entries.
- **Motion export & grounding internals:** `16:9` cards stay strictly within `1240×432 px` top-center (no slide counters or progress bars), `9:16` stacks card / video / captions cleanly with zero overlap, `number` / `bar_compare` / `line_compare` scenes require literal source-language transcript numbers within ±60 s (`numericEvidence`, no ordinals or fake bars), and long-video exports render captions through a single cropped-band `ffconcat` overlay. See [SECURITY.md](SECURITY.md).

## Disclaimer & rights

> **Disclaimer:** Not affiliated with or endorsed by Anthropic, YouTube/Google, NASA, or any third-party platform or AI provider; names are used only to describe compatibility. Provided **AS IS**, without warranty of any kind; **not legal advice**.

- **User responsibility:** you are responsible for having rights to process any link or file you pass to `subdrop` and for complying with the terms of the platforms and AI providers you connect to.
- **External tools:** `yt-dlp` and `ffmpeg` are external open-source tools you install and run separately (not bundled in the npm package). Downloading media may be restricted by a platform's terms.
- **Rights gate (default: `personal_study`):** MP4 export, subtitle burn-in, and audio extraction are locked server-side (`403`) for `personal_study` sources. Only `own` / `licensed` sources enable export, always with automatic source attribution and zero `subdrop` watermark.
- **No third-party media shipped:** demos and docs use **only** NASA public-domain footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`). No YouTube logos are used, and captions/cards never overlay the YouTube player. See [docs/LEGAL.md](docs/LEGAL.md).

## FAQ

**Why Node 22.13+?** `subdrop` uses Node's built-in `node:sqlite` module so nothing needs native compilation.

**Why does `claude` CLI say "Invalid API key"?** If `ANTHROPIC_API_KEY` is exported in your shell, run `unset ANTHROPIC_API_KEY` so `claude` CLI uses your Claude subscription login instead.

**Can I run without Whisper?** Yes for YouTube videos that already have captions. For videos without captions or local files, install `mlx-whisper` (Apple Silicon), `faster-whisper` (Linux/CPU), or set `WHISPER_CPP_BIN` / `WHISPER_CPP_MODEL`.

**Note on npm README images:** Preview GIFs and screenshots under `docs/` are excluded from the npm tarball to keep installs small; once published on GitHub, view them directly on the repository page (or switch to raw GitHub URLs at publish time).

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=woocheol33/subdrop&type=Date)](https://star-history.com/#woocheol33/subdrop&Date)

## Maker

Built by **UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CONTRIBUTING.md](CONTRIBUTING.md)

Issues, translation tips, and pull requests are always welcome — let's build a calmer study tool together.
