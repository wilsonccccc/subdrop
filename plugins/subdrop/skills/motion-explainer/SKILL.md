---
name: motion-explainer
description: Create a bespoke motion-graphics explainer MP4 locally from a subdrop project using HTML/CSS/SVG, headless Chrome, and ffmpeg. Use when the user asks to make a motion-graphics video or explainer cut from a subdrop transcript.
---

# subdrop Motion Explainer Skill

`subdrop` stores processed transcripts locally and does **not** ship a template engine. Follow this workflow (mirroring `docs/motion-guideline.md`) to author custom motion graphics directly for the user's video.

## 1. Locate Local Files

Check `${SUBDROP_DATA_DIR:-$HOME/.subdrop}/jobs/<projectId>/`:
- `meta.json` — title, channel, duration, `sourceLang`, `targetLang`, `attribution`
- `subs.json` — `{ cues: [{ start, end, ko, en, si }] }`
- `outline.txt` — chapters
- `summary_ko.json` / `summary_en.json` — timestamp-grounded summary
- `subtitles.srt` / `subtitles.vtt` — 2-line bilingual captions
- `source.mp4` — local video file (present for uploads and `own`/`licensed` projects)

If the project isn't processed yet, call `get_video` first via subdrop MCP (or `npx -y github:woocheol33/subdrop get '<url>'`).

## 2. Rights Gate

Verify the source is **own**, **licensed**, **Creative Commons**, or **public domain** before exporting or publishing a composited MP4. For `personal_study` links, keep outputs strictly private (do not publish).

## 3. Plan & Author Custom HTML/CSS/SVG

1. Select 4–6 non-overlapping moments (5–8 s each) covering the talk's key chapters.
2. Enforce strict grounding:
   - Use **only literal numbers and facts** present in the transcript around that timestamp (`[mm:ss]`).
   - Never fabricate charts, scores, progress bars, or tags.
   - Never treat an ordinal (`1단계`, `Phase 1`) as a big-number metric card.
   - Format 4-digit years without commas (`2028년`, never `2,028년`).
   - Quote marks and author attribution are strictly for **verbatim** transcript lines (or direct translations).
3. Write a standalone `stage.html` with a deterministic pure function `window.renderAt(t)`:
   - **16:9 (`1920×1080`):** compact top-center editorial card (`width ≤ 1240px`, `height ≤ 432px`), keeping the footage clearly visible.
   - **9:16 (`1080×1920`):** vertical stack — card top (`y ≈ 160–851`), video middle (`y ≈ 875`), dark-glass 2-line caption band directly underneath (no empty blurred band).
   - Warm editorial aesthetic (Pretendard/system font, subtle dark glass or `#FBFAF7` paper accents, 150–400 ms ease-out transitions, no shake, no slide counters `02 / 06`, no progress bars, no `subdrop` watermark).
   - Write visible card text in the user's target language (keep proper nouns intact).

## 4. Render, Composite & Visually Verify

1. Render each active scene segment at `24 fps` with headless Chrome (`omitBackground: true`) piped to `ffmpeg -c:v libvpx-vp9 -pix_fmt yuva420p scene_XX.webm`.
2. Composite onto `source.mp4` using `enable='between(t,start,end)'`, overlay 2-line captions (KO top / EN bottom via a single subtitle/concat input) and the automatic source attribution line, and encode H.264/AAC MP4 (`-movflags +faststart`).
3. Grab a frame from the middle of each scene (`ffmpeg -ss <t> -i out.mp4 -frames:v 1 check.jpg`) and inspect visually for clipping, overlap, contrast, and factual accuracy. Re-render any scene that needs tuning.
