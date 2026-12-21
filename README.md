# subdrop

**Deterministic video transcript extractor and local study player — with zero AI inside.**

[English](README.md) | [한국어](README.ko.md) · [Usage](docs/usage.md) · [Motion Guideline](docs/motion-guideline.md) · [Changelog](CHANGELOG.md) · [Legal](docs/LEGAL.md)

[![CI](https://img.shields.io/github/actions/workflow/status/woocheol33/subdrop/ci.yml?branch=main&label=CI)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)
[![MCP Registry](https://img.shields.io/badge/MCP-io.github.woocheol33%2Fsubdrop-FF5A36.svg)](server.json)

*Made by UCHAL (woocheol33). Just like `kordoc`, `subdrop` ships zero AI SDKs, zero API keys, and zero in-app LLM calls — it does the deterministic work reliably (`yt-dlp`, local Whisper, cue-ID alignment validation, player, SRT/VTT/ASS/burn-in exports) and exposes everything to **your own Claude** over MCP.*

- **Works without AI** for downloading captions, local Whisper transcription, below-player reading, shadowing practice, SM-2 spaced repetition, playlists, and SRT/VTT/ASS/burn-in exports.
- **Connect your own Claude** (`npx -y subdrop@latest setup`) for translation (`save_translation` with strict cue-ID validation), timestamp-grounded summaries, Q&A, quizzes, and custom motion explainers.

If subdrop helped you study, a ⭐ helps others find it.

---

## Quick Start

Prerequisites: Node.js `>=22.13`, `ffmpeg`, and `yt-dlp` (installed separately on your machine).

```bash
# Run from source today
git clone https://github.com/woocheol33/subdrop.git
cd subdrop
npm ci && npm run build && npm start

# Or via npm (after npm release)
npx subdrop open
```

`subdrop open` opens straight into the local study player with a NASA public-domain sample ready to play. Run `npx subdrop doctor` to inspect your machine.

Extract timed transcripts directly from the CLI (after npm release, or `node bin/subdrop.mjs`):

```bash
npx subdrop get 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out
```

<sub>Always quote URLs containing `?` in zsh (the default macOS shell).</sub>

## Connect Claude (MCP)

Translation, summaries, Q&A, quizzes, and motion explainers run through **your own Claude** via MCP — no API keys stored in `subdrop`:

```bash
# Preview changes without writing files (after npm release; from source use `node bin/subdrop.mjs setup`)
npx -y subdrop@latest setup --dry-run

# Register subdrop's MCP server (idempotent, backs up existing config; supports --client claude-code / --scope project)
npx -y subdrop@latest setup

# Remove registered entries anytime
npx -y subdrop@latest setup --uninstall

# Before npm publish, point MCP directly at GitHub or a local checkout:
# npx -y github:woocheol33/subdrop mcp

# Optional: install the Claude Code plugin (both commands are needed)
claude plugin marketplace add woocheol33/subdrop
claude plugin install subdrop@subdrop
```

| MCP Tool | What it does |
| --- | --- |
| `get_video` *(alias: `subtitle_video`)* | Downloads a public link or local video and extracts deterministic timed source cues |
| `get_transcript` | Reads source/bilingual cues (`json`), `srt`, `vtt`, or `txt` |
| `save_translation` | Saves translated lines back by cue ID; rejects unknown, duplicate, empty IDs, or count mismatches (`allowPartial` supported) |
| `save_summary` | Saves timestamp-grounded `threeLines`, `keyPoints`, `chapters`, `quotes`, and `actionItems` (updates `outline.txt`) |
| `save_note` | Saves highlights, memos, or phrases into your local SM-2 daily review queue |
| `list_library` | Lists saved projects with translation coverage and summary status |
| `search_library` | Searches transcripts, memos, and saved expressions across your library |
| `get_study_notes` | Reads your highlights, memos, and saved expressions |
| `get_due_reviews` | Lists saved expressions due for today's SM-2 review |
| `quiz_video` | Builds quiz flashcards from saved expressions or key lines |

See a real `claude -p --model sonnet` round-trip (`get_transcript` → `save_translation` `26/26` cues / `100%` → `save_summary` in **`20.2 s`**) in [docs/claude-skill-demo.md](docs/claude-skill-demo.md).

## Motion Explainer with Your Own Claude

`subdrop` intentionally does **not** ship a built-in motion-graphics template engine. Instead, follow [`docs/motion-guideline.md`](docs/motion-guideline.md) (or the Claude Code skill [`plugins/subdrop/skills/motion-explainer/SKILL.md`](plugins/subdrop/skills/motion-explainer/SKILL.md)) so your own Claude reads `~/.subdrop/jobs/<id>/`, writes standalone HTML/CSS/SVG animation itself, renders with headless Chrome + `ffmpeg`, and inspects the frames.

![Before and after motion explainer authored by real claude CLI following docs/motion-guideline.md on NASA public-domain footage](docs/motion-explainer-example.gif)
<sub>NASA public-domain footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`): plain clip → 2-line KO/EN captions + grounded `2028년` card, 6 partners, and verbatim quote — HTML/CSS authored directly by `claude -p --model sonnet` following `docs/motion-guideline.md`.</sub>

```bash
claude "Follow subdrop's docs/motion-guideline.md on ~/.subdrop/jobs/nasa-moon-base/ (licensed NASA public-domain video). Pick 3–5 grounded moments in Korean, write the HTML/CSS animation, render a 16:9 MP4 with 2-line KO/EN captions, and inspect a frame from each scene."
```

*Results depend on your own Claude model and are generated locally on your computer.*

## Screenshots

**Study view** — clean 3-tab layout (`Read` / `Summary` / `My notes`). Captions sit strictly **below** the YouTube player, synced with chapters on the left and flowing text on the right. When a video is untranslated, the player shows source lines and a copyable one-line prompt for Claude.

![subdrop study screen](docs/screenshots/en/study_1440.png)

**Local setup** — connect Claude via MCP and inspect deterministic system diagnostics (zero API key forms).

![subdrop local setup screen](docs/screenshots/en/settings_1440.png)

<details>
<summary>More views: mobile (390 px), shadowing, SM-2 review, and playlist queue</summary>

![subdrop study view on mobile](docs/screenshots/en/study_390.png)

![subdrop local shadowing practice](docs/screenshots/r6/study_review_shadow_ko.png)

![subdrop SM-2 daily review card](docs/screenshots/r6/review_card_ko.png)

![subdrop playlist queue](docs/screenshots/r6/playlist_tab_en.png)

</details>

## Features

- **Read**: flowing chaptered prose synced with playback (`Read` / `Summary` / `My notes`). Captions stay strictly **below** the YouTube video, including in fullscreen (`V`).
- **Deterministic cue validation**: `save_translation` checks cue IDs, duplicates, empty lines, and counts before writing `subs.json` and regenerating `subtitles.{srt,vtt,ass}`.
- **Daily review loop (SM-2)**: saved phrases show up as **`N due today`**, flip as flashcards in **My videos → Daily review**, and export to Anki CSV.
- **Local shadowing mode**: A-B loop any cue at `0.75×` / `1×`, record locally (deleted right after scoring), compare with Whisper, and highlight missed words.
- **Exports (rights-gated)**: `SRT`, `VTT`, `ASS`, Markdown, PDF, caption-only **burn-in MP4**, and MP3 extraction (`burn-in` and `MP3` are locked `403` server-side for `personal_study` links).
- **Playlists & browser companion**: paste a YouTube playlist/channel URL to queue selected videos, or load the open-source MV3 extension in [`packages/extension`](packages/extension/README.md) for a quiet **Open in subdrop** button below YouTube videos (zero player overlay).
- **Library**: bulk links, JSON import, Trash with restore, `/terms`, `404`, and full English/Korean UI on desktop and mobile.

## Measured Deterministic Results

Only **deterministic** components are benchmarked here — reproduce cold start anytime with `node scripts/bench.mjs`:

| Component / Check | Input | Measured Result |
| --- | --- | --- |
| Cold start (`scripts/bench.mjs`) | Empty local DB + SPA boot | **`151 ms`** |
| Local Whisper STT (`mlx-whisper`*, Apple M5 Pro) | NASA public-domain upload (`01:07`) | **`39.6 s`** STT |
| Cue-ID alignment validator (`save_translation`) | NASA raw (`26` cues, real `claude -p`) | **`26 / 26` (`100%`)**, `0` missing, `2028` preserved |
| Live shadowing (`MediaRecorder` + `mlx-whisper`*) | NASA cue 0 real audio (`0.0–3.7 s`) | **`100%` (`11 / 11` words matched)** |
| Long-video caption burn-in (`ffconcat`) | 10 min / 1,500 cues · 60 min / 946 cues | Unit-tested 1,500-cue manifest; caption-only MP4 export runs via single cropped-band `ffconcat` overlay |
| Linux CPU (Docker — **app only**) | `1:00:06` | *not measured* (`docker` CLI is not installed on the authoring Mac) |

*<sub>**Docker is app only — no MP4/PDF export and no `claude` CLI inside the image.** `subdrop` auto-probes `/usr/bin/python3` and `python3` for `mlx_whisper` / `faster_whisper`; set `WHISPER_PYTHON` to override (on macOS, user site-packages require the real `HOME` or explicit `WHISPER_PYTHON=/usr/bin/python3`).</sub>*

## Embed in Your App

- `@subdrop/core` — shared deterministic helpers (`esc`, `safeNum`, `formatDuration`).
- `@subdrop/element` — `<subdrop-reader>` Shadow DOM web component.
- `@subdrop/react` — `<StudyReader />` React component.
- See `examples/` for minimal HTML, Next.js, Python, and MCP snippets.

## Security & privacy

`subdrop` is local-first with **no hosted backend, no accounts, no telemetry, no analytics, and zero API keys**:

- **Network & auth hardening:** binds strictly to `127.0.0.1` by default (Docker uses `HOST=0.0.0.0` with `SUBDROP_ALLOW_NONLOOPBACK_BIND=1`, published on `127.0.0.1:8830`), validates `Host` (`421`) and `Origin` (`403`), requires a per-install session token (`~/.subdrop/token`, mode `0600`) on `/api/*`, reads binary/model paths from env vars only, and loads zero external font CDNs.
- **Stored data:** SQLite library, transcripts, saved translations/summaries/notes, and session token (`0600`) live in `~/.subdrop/` (mode `0700`; override with `SUBDROP_DATA_DIR`), plus MCP entries you opt into via `setup` (e.g. `~/.claude.json` or `.mcp.json`, removed via `npx -y subdrop@latest setup --uninstall`) and any `-o` output folder you pass to `subdrop get`.
- **What leaves your machine:** `subdrop` itself sends zero data to any AI vendor. If you connect Claude via MCP, whatever cues you ask Claude to translate or summarize are sent by your Claude client. The study screen embeds the YouTube player and loads thumbnails from Google servers when opened; `yt-dlp` contacts the site you paste.
- **Delete everything:** stop `subdrop` and run `rm -rf ~/.subdrop` (or reset just the NASA sample with `subdrop reset-demo --yes`). Run `npx -y subdrop@latest setup --uninstall` to remove MCP entries. See [SECURITY.md](SECURITY.md).

## Disclaimer & rights

> **Disclaimer:** Not affiliated with or endorsed by Anthropic, YouTube/Google, NASA, or any third-party platform; names are used only to describe compatibility. Provided **AS IS**, without warranty of any kind; **not legal advice**.

- **User responsibility:** you are responsible for having rights to process any link or file you pass to `subdrop` and for complying with the terms of the platforms you use.
- **External tools:** `yt-dlp` and `ffmpeg` are external open-source tools you install and run separately (not bundled in the npm package). Downloading media may be restricted by a platform's terms.
- **Rights gate (default: `personal_study`):** caption burn-in MP4 export and audio extraction are locked server-side (`403`) for `personal_study` sources. Only `own` / `licensed` sources enable export, always with automatic source attribution and zero `subdrop` watermark.
- **No third-party media shipped:** demos and docs use **only** NASA public-domain footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`). No YouTube logos are used, and captions never overlay the YouTube player. See [docs/LEGAL.md](docs/LEGAL.md).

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
