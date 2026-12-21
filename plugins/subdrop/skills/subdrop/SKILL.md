---
name: subdrop
description: Study any public video with your local subdrop MCP server — extract timed transcripts deterministically, translate every cue back via save_translation, save grounded summaries/notes, and quiz yourself.
---

# subdrop skill ("study this video")

`subdrop` contains **no AI inside** (just like `kordoc`): `subdrop` handles deterministic downloading (`yt-dlp`), local transcription (`Whisper`), strict cue-ID alignment validation, local storage, and SRT/VTT/ASS/burn-in exports. **You (Claude)** do the translation, summarization, Q&A, quizzes, and optional motion explainers.

## Workflow: "study this video: <url or path>"

1. **Extract timed source cues:** call `get_video` with `urlOrPath` (and `rightsType`: `own` | `licensed` | `personal_study`, default `personal_study`).
2. **Read cues:** call `get_transcript` (`format: "json"`) to inspect every cue `{ id, start, end, en, ko }`.
3. **Translate & save back:** translate every cue accurately into the user's language (`ko` or `en`), preserving numbers and proper nouns, then call `save_translation` with `{ projectId, targetLang, items: [{ id, text }, ...] }`.
   - For long videos (>120 cues), save in chunks using `allowPartial: true`, then verify `coveragePct === 100` (`missingIds: []`).
   - `subdrop` deterministically rejects unknown IDs, duplicates, empty lines, or mismatched counts — fix any reported IDs and retry.
4. **Summarize & chapter:** call `save_summary` with timestamp-grounded `threeLines`, `keyPoints`, `chapters`, `quotes` (verbatim lines only), and `actionItems`.
5. **Highlight key phrases (optional):** call `save_note` to save useful expressions into the user's SM-2 daily review loop.
6. **Report cleanly:** share the 3-line summary, chapters with `[mm:ss]` citations, and tell the user they can open the local player (`npx subdrop open`) to study.

## Other workflows
- **"Quiz me on the last video":** call `get_due_reviews` or `quiz_video` and run an interactive flashcard quiz one question at a time.
- **"Ask this video":** call `get_transcript` and answer strictly from the transcript with `[mm:ss]` citations.
- **"Make a motion explainer":** follow `plugins/subdrop/skills/motion-explainer/SKILL.md` (`docs/motion-guideline.md`). Only export/publish own or licensed/CC videos.
