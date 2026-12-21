---
name: subdrop
description: Study any public video with your local subdrop MCP server — extract timed subtitles, translate every cue into the user's language (any BCP-47 language), and save bilingual subtitles back to the local player.
---

# subdrop skill ("study / translate this video")

`subdrop` contains **no AI inside** (just like `kordoc`): `subdrop` handles downloading (`yt-dlp`), local transcription (`Whisper`), alignment validation, local storage, and SRT/VTT/ASS/burn-in exports. **You (Claude)** do the translation, and optionally summaries, Q&A, quizzes, or motion explainers.

## Workflow: "translate / study this video: <url or path>"

1. **Extract timed source cues:** call `get_video` with `urlOrPath` (and `targetLang`: any BCP-47 code matching the user's requested language, e.g. `ko`, `ja`, `zh-Hans`, `es`, `fr`, `de`, `vi`, `ar`, `he`, `en`; `rightsType`: `own` | `licensed` | `personal_study`, default `personal_study`).
2. **Read cues:** call `get_transcript` (`format: "json"`) to inspect every cue `{ id, start, end, source, en, ko }`.
3. **Translate into the user's language & save back:**
   - **Language rule:** translate into the language the user speaks or asks for (**any language**). If unclear, use the language of the user's message. Pass that exact BCP-47 tag as `targetLang`.
   - **Split-sentence rule (important!):** when one English sentence spans 2 or more cues, split the translation across them naturally. **Never repeat the previous cue's translation in parentheses** (bad example: repeating `"(앞 문장을 다시 반복하는 괄호 표현)"` in the next cue). Each cue must carry **only** the meaning of that cue's words and read cleanly on its own.
   - Preserve numbers (no commas in years like `2028`), proper nouns, and technical terms accurately.
   - Call `save_translation` with `{ projectId, targetLang, items: [{ id, text }, ...] }`.
   - For long videos (>120 cues), save in chunks using `allowPartial: true`, then verify `coveragePct === 100` (`missingIds: []`).
   - `subdrop` rejects unknown IDs, duplicates, empty lines, invalid BCP-47 tags, or mismatched counts — fix any reported IDs and retry.
4. **Optional summary & chapters:** if the user asks for a summary, call `save_summary` using the same language (`uiLang`: same BCP-47 tag as the user's language; if unclear, use the language of the user's message) with timestamp-grounded `threeLines`, `keyPoints`, `chapters`, `quotes` (verbatim lines only), and `actionItems`.
5. **Optional notes:** call `save_note` to save useful expressions into the user's local review list.
6. **Report cleanly:** confirm the target language and translated cue count (`N/N`), and tell the user they can open the local player (`npx -y github:woocheol33/subdrop open`) to watch with bilingual subtitles.

## Other workflows
- **"Quiz me on the last video":** call `get_due_reviews` or `quiz_video` and run an interactive flashcard quiz one question at a time.
- **"Ask this video":** call `get_transcript` and answer strictly from the transcript with `[mm:ss]` citations.
- **"Make a motion explainer":** follow `plugins/subdrop/skills/motion-explainer/SKILL.md` (`docs/motion-guideline.md`). Only export/publish own or licensed/CC videos.
