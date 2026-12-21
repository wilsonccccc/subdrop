---
name: subdrop
description: Make bilingual study notes from any public video link, answer cited questions, and quiz yourself on what you watched using the local subdrop MCP server.
---

# subdrop skill

Use the `subdrop` MCP tools when the user asks to **"make study notes from this link"**, ask questions about a video, or **"quiz me on the last video"**:

## Workflow: "make study notes from this link"
1. Call `subtitle_video` with the public video URL (or local file path) and target language (`ko` or `en`).
2. Call `summarize_video` to retrieve the timestamp-grounded 3-line summary, key points, chapters, quotes, and action items.
3. Call `get_transcript` only when the user wants full cues or SRT/VTT/TXT export.
4. Present clean, scannable study notes with `[mm:ss]` citations and source attribution.

## Workflow: "ask a question" / "quiz me on the last video"
- Call `ask_video` with `projectId`, `question`, and matching `uiLang` to answer strictly from transcript evidence.
- Call `get_due_reviews` to list saved expressions due for SM-2 review today.
- Call `quiz_video` (omit `projectId` for the latest studied video) and run an interactive Q&A quiz one card at a time.
- Call `get_study_notes` or `search_library` to look up highlights, memos, and saved expressions across videos.

Always remind users that MP4 export is enabled only for videos they own or have permission/license to use.
