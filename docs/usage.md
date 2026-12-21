# Usage Guide

[English](usage.md) | [한국어](usage.ko.md)

## Quick Start

```bash
# Open the local study player (http://127.0.0.1:8830)
npx -y github:woocheol33/subdrop open

# Or extract timed transcripts headlessly into ./out
npx -y github:woocheol33/subdrop get '<url-or-file>' -o ./out
```

`subdrop` opens directly into the working study screen with the NASA public-domain sample loaded. It contains **no AI SDKs or API keys** — connect your own Claude via MCP (`npx -y github:woocheol33/subdrop setup`) for translation, summaries, Q&A, quizzes, and custom motion explainers.

## CLI Commands

- `subdrop open` (`start` / `serve`) — start the local server (`HOST=127.0.0.1`, `PORT=8830`).
- `subdrop get <url|file> -o ./out` — deterministically extract captions/Whisper cues into SRT, VTT, ASS, `subs.json`, `study.md`, and `studydoc.json`.
- `subdrop doctor --lang en|ko` — inspect Node.js, ffmpeg, yt-dlp, Whisper, Chrome, disk space, and optional `claude` CLI availability.
- `subdrop setup --dry-run` — preview MCP registration without modifying files.
- `subdrop setup` — register `subdrop` MCP in Claude Desktop, Claude Code, Cursor, and Codex (backs up existing configs first; supports `--client` and `--scope project`).
- `subdrop reset-demo --yes` — reset only the NASA sample project, keeping your videos and notes untouched.
- `subdrop mcp` — start the stdio MCP server.

## Motion Explainer (with your own Claude)

`subdrop` does not ship a built-in motion-graphics template engine. Follow [`docs/motion-guideline.md`](motion-guideline.md) (or `plugins/subdrop/skills/motion-explainer/SKILL.md`) so your own Claude reads `~/.subdrop/jobs/<id>/`, writes bespoke HTML/CSS animation, renders with headless Chrome + `ffmpeg`, and verifies frames visually.

## Data Location

All local data lives in `~/.subdrop/` (`0700`): `subdrop.sqlite`, `token` (`0600`), `jobs/`, and `uploads/`.
