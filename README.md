# subdrop

**Drop any video link — study it with below-player bilingual captions, full-video chapters, cited Q&A, personal notes, and a motion-graphics mix editor.**

[English](README.md) | [한국어](README.ko.md) · [Usage](docs/usage.md) · [Changelog](CHANGELOG.md) · [Legal](docs/LEGAL.md)

[![CI](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/subdrop.svg)](https://www.npmjs.com/package/subdrop)
[![npm downloads](https://img.shields.io/npm/dm/subdrop.svg)](https://www.npmjs.com/package/subdrop)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)
[![MCP Registry](https://img.shields.io/badge/MCP-io.github.woocheol33%2Fsubdrop-FF5A36.svg)](server.json)

*Built by UCHAL (woocheol33) — a local-first tool made to study long English talks and turn owned/licensed clips into clear visual explainers without cloud lock-in.*

![subdrop real output on NASA public-domain footage](docs/readme-hero.gif)
<sub>Real output captured from subdrop running locally on NASA public-domain footage (compact top-center card band, no watermark, attribution included automatically).</sub>

- **Fast long-video pipeline** — 60-min video processed end-to-end in **149 s** in R2 (`149–208 s` across R1/Phase-3/R2 runs; first readable cues in **24 s**, **99.7%** cue coverage, **20** real chapters) using YouTube captions + `claude` CLI; 23-min Korean→English run in **65 s**.
- **Motion-graphics mix** — 8 code-rendered templates (`number`, `bar_compare`, `line_compare`, `steps`, `keyword`, `quote`, `chapter`, `timeline`), compact top-center editorial band on `16:9` (keeps main video unobstructed), stacked native `9:16`, evidence-backed LLM planning, single-input `ffconcat` caption export tested to **1,500 cues** and **60-min** videos.
- **Security by design** — binds `127.0.0.1` by default, Host allowlist (`421`), per-install token (`~/.subdrop/token`), env-only binary paths, changing a provider base URL clears any saved key, and zero external font CDNs.

If subdrop saves you time, a star helps others find it.

## Contents

- [Install](#install)
- [Quick Start](#quick-start)
- [Features](#features)
- [Measured Results](#measured-results)
- [Bring Your Own AI](#bring-your-own-ai)
- [Embed in Your App](#embed-in-your-app)
- [Security & Rights](#security--rights)
- [FAQ](#faq)
- [Maker](#maker)

## Install

| Door | Command |
| --- | --- |
| Local Web App | `npx subdrop` |
| MCP Auto-Setup | `npx -y subdrop@latest setup` (preview first with `--dry-run`) |
| Claude Code Plugin | `claude plugin marketplace add woocheol33/subdrop` |
| Official MCP Registry | `io.github.woocheol33/subdrop` (`server.json`) |
| Docker | `docker compose up --build` (binds `0.0.0.0` inside container with `SUBDROP_ALLOW_NONLOOPBACK_BIND=1`, published strictly on `127.0.0.1:8830`) |

Prerequisites: Node.js `>=22.13`, `ffmpeg`, `yt-dlp`. Run `npx subdrop doctor` to inspect your machine.

## Quick Start

```bash
npx subdrop
```

`subdrop` opens straight into the working study screen with the local NASA public-domain sample loaded at `http://127.0.0.1:8830`.

Headless CLI:

```bash
npx subdrop https://www.youtube.com/watch?v=IwZVXmQdX1E -o ./out --to ko
```

## Features

- **Read**: flowing chaptered prose paragraphs synchronized sentence-by-sentence with playback. Captions stay strictly **below** the YouTube iframe, plus custom fullscreen (`V`) keeps big translated + original captions below the video.
- **Summary**: timestamp-grounded 3-line summary, key points, chapters, quotes, action items, evidence view, and `"Ask this video"` Q&A.
- **My notes**: highlights, memos, saved expressions, and export to Markdown, PDF, SRT, VTT, or Anki CSV with source attribution.
- **Motion mix**: LLM-planned, transcript-grounded visual cards (`evidenceCueIds`) over continuously playing video — local `<video>` or live YouTube embed (card cleanly above iframe, never a blank gradient). Stacked-lane timeline + scene list for long videos, subtitle burn-in, audio MP3 extraction, and rights-gated `16:9` / native `9:16` MP4 export (`own` / `licensed` only).
- **Library & import**: bulk links (up to 20 URLs), JSON study import, Trash with restore & permanent delete, in-app `/terms`, proper `404` page, and complete `en` / `ko` UI across desktop (`1440px`) and mobile (`390px`).

## Measured Results

Aggregate local benchmark metrics measured with `claude` CLI (`sonnet`, Apple Silicon M5 Pro; no third-party transcripts, thumbnails, or frames committed):

| Run | Duration | First cues | Total | Cue coverage | Chapters | Motion scenes |
| --- | --- | --- | --- | --- | --- | --- |
| EN → KO long talk (YouTube captions) | `1:00:06` | `23.7 s` | **`149.1 s`** *(range `149–208 s` across runs)* | `99.7%` (946 cues) | 20 | 9 (6 types, all grounded) |
| EN → KO multi-audio podcast (YouTube captions) | `1:36:03` | `13.8 s` | **`288.5 s`** *(Phase-3: `190.3 s`)* | `99.6%` (1,274 cues) | 29 (`96.5%`) | 12 |
| KO → EN lecture (YouTube captions) | `23:38` | `23.9 s` | **`64.5 s`** *(R1: `106.8 s`)* | `98.1%` (279 cues) | 9 (0 source fragments) | 7 (5 types, all grounded) |
| NASA upload (`mlx-whisper`, `/usr/bin/python3`) | `01:07` | `19.2 s` | **`32.8 s`** *(STT `2.8 s`)* | `19` cues (`0` missing) | real + closing | 6 (5 types) |
| Long-video export (`ffconcat` single input) | `10:00` (1,500 cues) / `1:00:06` (946 cues) | — | **`210.9 s`** / **`402.8 s`** | 100% | — | 1 / 6 scenes |

*Note: On Apple Silicon, `subdrop` auto-probes `/usr/bin/python3` and `python3` for `mlx_whisper` / `faster_whisper`; set `WHISPER_PYTHON` to override.*

## Bring Your Own AI

| Provider | Local? | Auth | Notes |
| --- | --- | --- | --- |
| **Claude CLI** (recommended) | Local CLI | Logged-in session | Tuned for natural Korean/English phrasing, summaries, and motion plans |
| Ollama | 100% local | None | Zero data leaves your machine |
| Anthropic API | Cloud | `ANTHROPIC_API_KEY` | Stored locally (`~/.subdrop/ai-config.json`, mode `0600`); cleared if base URL changes |
| OpenAI API | Cloud | `OPENAI_API_KEY` | Stored locally (`0600`); cleared if base URL changes |
| Google Gemini API | Cloud | `GEMINI_API_KEY` | Sent via `x-goog-api-key` header only; cleared if base URL changes |
| OpenAI-compatible | Custom | Optional key | LM Studio, vLLM, OpenRouter |

## Embed in Your App

- `@subdrop/core` — canonical motion-graphics validator and deterministic HTML/SVG stage renderer.
- `@subdrop/element` — `<subdrop-reader>` XSS-safe Shadow DOM web component.
- `@subdrop/react` — `<StudyReader />` React component.
- See `examples/` for minimal plain HTML, Next.js, Python client, and MCP setups.

## Security & Rights

- Loops strictly on `127.0.0.1` by default; invalid `Host` headers return `421`; non-GET writes enforce same-origin and JSON/multipart; `/api/*` requires `~/.subdrop/token`.
- Changing any provider's `baseUrl` deletes its stored key immediately, and env keys are never paired with a non-default stored `baseUrl`.
- Data lives in `~/.subdrop/` (`0700`). Resetting demo samples is CLI-only (`subdrop reset-demo --yes`) and never touches user projects.
- MP4 export, subtitle burn-in, and audio download are disabled server-side (`403`) for `personal_study` sources. Every export carries automatic source attribution and zero `subdrop` watermark. See [docs/LEGAL.md](docs/LEGAL.md).

## FAQ

**Why Node 22.13+?** `subdrop` uses the built-in `node:sqlite` module with zero native addons.

**Can I run without Whisper?** Yes for YouTube videos that already have manual or auto-generated original captions. For videos without captions or local files, install `mlx-whisper` (Apple Silicon), `faster-whisper` (Linux/CPU), or set `WHISPER_CPP_BIN` / `WHISPER_CPP_MODEL`.

## Maker

**UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
