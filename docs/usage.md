# Usage Guide

[English](usage.md) | [한국어](usage.ko.md)

## Quick Start

```bash
npx subdrop
```

`subdrop` opens directly into the working study screen with the NASA public-domain sample loaded at `http://127.0.0.1:8830`.

## CLI Commands

- `subdrop` — start the local server (`HOST=127.0.0.1`, `PORT=8830`).
- `subdrop <url|file> -o ./out` — process a video headlessly into SRT, VTT, `study.md`, and `studydoc.json`.
- `subdrop doctor --lang en|ko` — inspect Node.js, ffmpeg, yt-dlp, Whisper, AI provider, Chrome, and disk space.
- `subdrop setup --dry-run` — preview MCP registration without modifying files.
- `subdrop setup` — register `subdrop` MCP in Claude Desktop, Claude Code, Cursor, and Codex (backs up existing configs first).
- `subdrop reset-demo --yes` — reset only the NASA sample project, keeping your videos and notes untouched.
- `subdrop mcp` — start the stdio MCP server.

## Motion-Graphics Mix

Open any processed video, select **Motion mix**, click **Generate scenes** (or edit scenes on the timeline), toggle `16:9` / `9:16` live preview, and click **Export 16:9 MP4** or **Export 9:16 MP4** (enabled for `own` and `licensed` sources only).

## Data Location

All local data lives in `~/.subdrop/` (`0700`): `subdrop.sqlite`, `token` (`0600`), `ai-config.json` (`0600`), `jobs/`, and `uploads/`.
