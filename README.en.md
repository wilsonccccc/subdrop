# subdrop

**Every English-only video. In your language. All of it.**

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-woocheol33-subdrop-41663177/badge.svg)](https://www.tensorblock.co/mcp/servers/github-woocheol33-subdrop-41663177)

[![GitHub stars](https://img.shields.io/github/stars/woocheol33/subdrop?style=social)](https://github.com/woocheol33/subdrop/stargazers) [![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE) [![subdrop on Glama](https://glama.ai/mcp/servers/woocheol33/subdrop/badges/score.svg)](https://glama.ai/mcp/servers/woocheol33/subdrop)

*AI experts kept talking in English only, and I wanted to listen in Korean — so I built this. — UCHAL*

Drop one link, and your own Claude (or GPT) translates every single line into your language.
Click any line below the video to jump straight there. Personal, local study tool.

[한국어 (메인 페이지)](README.md) · [Usage](docs/usage.md) · [Changelog](CHANGELOG.md) · [Legal](docs/LEGAL.md)

![Real subdrop study player on a CC BY AI researcher interview with bilingual subtitles](docs/readme-hero.gif)
<sub>Video: Ex-OpenAI Researcher: Superhuman AI is 0–4 Years Away — Palisade Research, CC BY (YouTube). Edited: subdrop subtitle UI overlaid on the original. The speaker and channel are not affiliated with and do not endorse this tool.</sub>

- 🎤 **15-minute English speech: 188 out of 188 lines translated. Missing: 0.** *(about 80 s with Claude)*
- 🧠 **0 AI inside the app. Your own Claude (or GPT) does the thinking.**
- 🏠 **All on your computer. API keys stored: 0.**

If this saved your brain a few rewind loops, toss a ⭐!

---

## When you'll reach for it

- 🔥 **A big AI interview just dropped, English only.** Don't wait for someone to summarize it. Watch it in your language the same day.
- 🎙 **Hour-long podcasts and conference talks.** Missed a sentence? Tap it and the video jumps back.
- 📝 **Quoting for a report or deck.** Original and translation sit line by line, so you can check before you quote.
- 🧠 **Language practice on the side.** Bilingual lines, highlights, notes and review cards.

### How is this different from auto-translated captions?

- **Auto-translate:** cut mid-sentence, translated chunk by chunk with no context, so technical terms get mangled.
- **subdrop:** your own Claude **reads the whole video and translates in context**, keeping terms like "chain of thought" intact. Missing lines are caught when saving.
- **And:** zero extra cost. Your existing Claude or GPT plan, running only on your machine.

---

## Contents

- [When you'll reach for it](#when-youll-reach-for-it)
- [Quick Start](#quick-start)
- [Install & Connect](#install--connect)
- [Any Language](#any-language)
- [Features](#features)
- [Verified Results](#verified-results)
- [FAQ](#faq)
- [Personal Use & Legal](#personal-use--legal)
- [Maker](#maker)

---

## Quick Start

1. **Install `subdrop` and connect your Claude or GPT (Codex)** below.
2. Send one line *(always quote URLs containing `?` in zsh)*:

```text
translate this video into Japanese: 'https://www.youtube.com/watch?v=4dbeEN12S-U'
```

3. Open `npx -y github:woocheol33/subdrop open` (`npm start` from source) and study with bilingual subtitles right below the video.

> Files only without a browser: `npx -y github:woocheol33/subdrop get 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out`

<details>
<summary>Screenshots (study, setup, mobile)</summary>

![subdrop study screen](docs/screenshots/en/study_1440.png)

![subdrop local setup screen](docs/screenshots/en/settings_1440.png)

![subdrop mobile study screen](docs/screenshots/en/study_390.png)

</details>

---

## Install & Connect

Needs **Node.js `22.13+`**, **`ffmpeg`**, **`yt-dlp`**, and your own **Claude or GPT (Codex)**.

```bash
# macOS
brew install ffmpeg yt-dlp

# (Recommended) speech-to-text fallback when YouTube blocks captions
pip3 install mlx-whisper   # Apple Silicon Mac

# Run straight from GitHub
npx -y github:woocheol33/subdrop open

# Check setup
npx -y github:woocheol33/subdrop doctor
```

### Connect Claude or GPT (Codex)

Supports `--dry-run` preview and `--uninstall` removal.

| Client | Command |
| --- | --- |
| **Claude Desktop** | `npx -y github:woocheol33/subdrop setup` |
| **Claude Code** | `npx -y github:woocheol33/subdrop setup --client claude-code` |
| **Codex (GPT)** | `npx -y github:woocheol33/subdrop setup --client codex` |
| **Cursor** | `npx -y github:woocheol33/subdrop setup --client cursor` |

- Claude Code plugin: `claude plugin marketplace add woocheol33/subdrop` → `claude plugin install subdrop@subdrop`
- Run the MCP server directly: `npx -y github:woocheol33/subdrop mcp`

---

## Any Language

UI menus are Korean/English (auto from browser, fallback English). **Translated subtitles work in any language** — Japanese, Spanish, Chinese, French, German, Vietnamese, Arabic, Hebrew (RTL), Korean, and more.

Install → connect Claude/GPT → say: **`translate this video into <language>`**.

---

## Features

- **Bilingual subtitles in your language:** sits below the YouTube video (no player overlay); click any line to jump.
- **Line-count check:** `save_translation` checks every line number and count before saving.
- **Optional extras:** timestamp-linked summaries, highlights/memos, review cards + Anki CSV, local shadowing (recording deleted right after), `SRT`/`VTT`/`ASS`/MD/PDF, playlists, Chrome/Edge extension ([`packages/extension`](packages/extension/README.md)), burn-in MP4/MP3 (own or licensed/CC only).

### Extra: motion explainer (optional)

No built-in motion engine. For own or CC/public-domain footage, ask your Claude to follow [`docs/motion-guideline.md`](docs/motion-guideline.md).

![Before and after motion explainer authored by real claude CLI on NASA public-domain footage](docs/motion-explainer-example.gif)
<sub>NASA public-domain footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`). Generated locally on your computer.</sub>

---

## Verified Results

| Test | Result | Notes |
| --- | --- | --- |
| Install from GitHub → connect Claude → 11-min AI interview | **`182/182`** lines | YouTube captions blocked → auto Whisper fallback, about **`190 s`** |
| 15-min English speech (text log) | **`188/188` lines**, `0` missing | ~**`80 s`** with Claude Sonnet |
| NASA multi-language (`ko`/`ja`/`es`) | All **`26/26` (`100%`)** | `20.2 s` · `19.1 s` · `18.0 s` |
| Cold start (`bench.mjs`) | **`151 ms`** | Apple M5 Pro |
| Local Whisper (`mlx-whisper`*) | **`39.6 s`** STT | NASA `01:07`, captions missing only |
| Live shadowing | **`100%` (`11/11` words)** | Temp recording deleted right after |
| Docker (Linux CPU, app only) | *not measured* | No `docker` on authoring Mac; no MP4/PDF or CLI |

*<sub>Real `claude -p` log: [docs/claude-skill-demo.md](docs/claude-skill-demo.md). On macOS, pass `WHISPER_PYTHON=/usr/bin/python3` if `HOME` is overridden.</sub>*

---

## FAQ

**Q. Does it work without Claude or GPT?**
A. It still pulls the English subtitles for you. Translation just needs a brain — connect your own Claude (Desktop/Code) or GPT (Codex).

**Q. Do I have to pay for this?**
A. `subdrop` is free (MIT) and asks for zero API keys. Use the Claude or ChatGPT (Codex) subscription you already have. *(If `claude` CLI says `"Invalid API key"`, run `unset ANTHROPIC_API_KEY`.)*

**Q. Can I host it as a shared service?**
A. Nope — personal, local study on your own computer only. No public services, no redistributing videos or subtitles.

**Q. What about video copyrights?**
A. You're responsible for rights to any link or file you feed in. Personal-study links stay preview-only; burn-in MP4 and MP3 exports are locked (`403`) server-side unless the footage is yours or licensed/CC/public domain.

**Q. Why Node 22.13+?**
A. Built-in `node:sqlite`, zero native build headaches.

---

## Personal Use & Legal

> **Personal use only:** `subdrop` is a personal, local study tool. Use it on your own computer for your own study. Not for running a public service, redistributing videos/subtitles, or bulk/commercial use. *(Code is MIT licensed; this note is about content rights, not a license change. No hosted or public demo service.)*

- **Local privacy:** `127.0.0.1` only, per-install token (`~/.subdrop/token`, `0600`), zero accounts, zero telemetry, zero API keys stored. Remove everything with `rm -rf ~/.subdrop` and `npx -y github:woocheol33/subdrop setup --uninstall`.
- **Traffic:** `subdrop` sends nothing to AI vendors. Only cues you ask your Claude/GPT to translate leave via that client. Study pages embed YouTube and load thumbnails from Google; `yt-dlp` contacts the link you paste.
- **Not affiliated / AS IS:** Not affiliated with or endorsed by YouTube/Google, Anthropic, OpenAI, or NASA. Provided **AS IS**; not legal advice. Hero GIF & demo video use CC BY footage (`Palisade Research`, `4dbeEN12S-U`) with attribution; bundled offline sample is NASA public domain. See [docs/LEGAL.md](docs/LEGAL.md) and [SECURITY.md](SECURITY.md).

---

## Maker

**UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CONTRIBUTING.md](CONTRIBUTING.md)

[![Star History Chart](https://api.star-history.com/svg?repos=woocheol33/subdrop&type=Date)](https://star-history.com/#woocheol33/subdrop&Date)
