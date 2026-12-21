# Motion Explainer Guideline (for your own Claude)

> **한국어 요약은 아래에 있습니다. / Korean guide is included below.**

`subdrop` intentionally does **not** ship a built-in motion-graphics template engine. Instead, your own local **Claude Code** reads the files `subdrop` already saved on your computer, writes bespoke HTML/CSS/SVG animation directly, renders it with headless Chrome + `ffmpeg`, and checks the rendered frames itself.

> **Rights reminder:** Only export or publish composited videos for footage you own, have permission to use, or is Creative Commons / public domain (such as NASA media). Personal-study links are strictly for private study.

---

## 1. Where `subdrop` stores your project files

By default, every project lives under `~/.subdrop/jobs/<projectId>/` (override root with `SUBDROP_DATA_DIR`).

| File | Format | Contents |
| --- | --- | --- |
| `meta.json` | JSON | `{ title, channel, duration, sourceLang, targetLang, attribution }` |
| `subs.json` | JSON | `{ id, meta, cues: [{ start, end, ko, en, si }] }` (timestamps in seconds) |
| `outline.txt` | Plain text | Chapters and structure (`[Chapters]` / `[챕터]`) |
| `summary_ko.json` / `summary_en.json` | JSON | `{ threeLines, keyPoints, chapters, quotes, actionItems }` with `start`/`end` grounding |
| `subtitles.srt` / `subtitles.vtt` | Text | Bilingual 2-line captions |
| `source.mp4` | Video | Present for local uploads and downloaded `own`/`licensed` projects |

You can also read the same data via subdrop's MCP tools (`list_library`, `get_transcript`, `get_study_notes`, `search_library`).

## 2. How to build a motion explainer (step by step)

1. **Read the project files** (`meta.json`, `subs.json`, `outline.txt`, `summary_*.json`). Verify `source.mp4` exists and rights allow exporting (`own` or `licensed`).
2. **Pick 4–6 high-value moments** across the video (5–8 s each, non-overlapping):
   - Opening chapter hook
   - Key entity list / concept breakdown
   - Literal number or date **stated directly in the source transcript**
   - Process / sequence of steps mentioned by the speaker
   - Verbatim closing quote (exact line or direct translation)
3. **Write a standalone HTML/CSS/SVG stage** (`stage.html`):
   - Viewport: `1920×1080` (16:9) or `1080×1920` (native 9:16 — stack card top, video middle, captions bottom; never crop).
   - Expose `window.renderAt(t)` as a **pure function of timestamp `t` (seconds)** so frames render deterministically.
   - Layout rules:
     - **16:9:** compact top-center card (`width ≤ 1240 px`, `height ≤ 432 px` / 40% of frame) so the main footage remains clearly visible.
     - **9:16:** card at `y ≈ 160–851`, video directly below (`y ≈ 875`), dark-glass 2-line caption band directly underneath (no empty blurred band).
     - Warm editorial styling (`Pretendard` font if installed locally, subtle glass or `#FBFAF7` paper accents, 150–400 ms ease-out transitions, no shake/zoompan, no slide counters like `02 / 06` or progress bars).
   - **Grounding rules (strict):**
     - **Never invent numbers, scores, progress bars, or tags** not in the transcript.
     - **Never make an ordinal** (`Phase 1`, `1단계`) a big-number metric card.
     - **Never put a paraphrase in quotation marks or attribute it to a real person** — quote cards must use verbatim source text (or direct translation) with `[mm:ss]`.
     - Match the user's target language (`ko` for EN→KO), keeping proper names intact.
     - Format 4-digit years without commas (`2028년`, never `2,028년`).
4. **Render frames with headless Chrome + `ffmpeg`:**
   - Capture each active scene interval at `24 fps` (transparent background via `omitBackground: true`) into a VP9-alpha WebM (`-c:v libvpx-vp9 -pix_fmt yuva420p`) or composite directly.
   - Overlay scene clips onto `source.mp4` with `enable='between(t,start,end)'`, plus 2-line captions (KO top / EN bottom, single input — e.g. ASS subtitles or `ffconcat` PNG band) and automatic source attribution.
   - Encode output as H.264/AAC MP4 (`-c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart`).
   - Add **no `subdrop` watermark**; keep the source attribution visible.
5. **Inspect rendered frames visually:**
   - Grab 1–2 frames per scene with `ffmpeg -ss <t> -i out.mp4 -frames:v 1 check.jpg` and inspect them to confirm: zero clipped/overlapping text, legible contrast, footage still visible, accurate `[mm:ss]` facts, and clean 2-line captions.
   - Fix and re-render any card that clips or looks crowded.

## 3. Example prompt

```bash
claude "Follow subdrop's docs/motion-guideline.md on ~/.subdrop/jobs/nasa-moon-base/ (licensed NASA public-domain video). Pick 5 grounded moments in Korean, write the HTML/CSS animation, render a 16:9 MP4 with 2-line KO/EN captions, and inspect a frame from each scene."
```

*Results are generated locally on your computer and depend on your own Claude model.*

---

# 모션 설명 영상 가이드라인 (내 Claude용)

`subdrop`에는 내장 모션그래픽 템플릿 엔진이 없습니다. 대신 사용자가 연결한 **Claude Code**가 내 컴퓨터에 저장된 `subdrop` 결과 파일을 읽고, HTML/CSS/SVG 애니메이션을 직접 작성한 뒤 헤드리스 Chrome + `ffmpeg`으로 렌더링하고 프레임까지 점검합니다.

> **권리 안내:** 내 영상, 허락받은 영상, CC·공공저작물(예: NASA 영상)만 내보내거나 공개하세요. 개인 학습용 링크는 개인 공부 용도로만 사용해야 합니다.

## 1. 로컬 파일 위치 (`~/.subdrop/jobs/<프로젝트ID>/`)

- `meta.json` — 제목, 채널, 길이(`duration`), 원본/목표 언어, 출처 문구(`attribution`)
- `subs.json` — `{ cues: [{ start, end, ko, en, si }] }` (초 단위 타임스탬프)
- `outline.txt` — 챕터 구성표
- `summary_ko.json` / `summary_en.json` — 타임스탬프 근거 요약
- `subtitles.srt` / `subtitles.vtt` — 2줄 한영 자막
- `source.mp4` — 로컬 업로드 또는 `own`/`licensed` 영상 파일

기존 MCP 도구(`list_library`, `get_transcript`, `get_study_notes`, `search_library`)로도 같은 내용을 조회할 수 있습니다.

## 2. 제작 절차 & 필수 규칙

1. `meta.json`, `subs.json`, `outline.txt`, `summary_*.json`을 읽고 `source.mp4` 및 이용 권리를 확인합니다.
2. 영상 전체에서 겹치지 않는 핵심 구간 4~6개(각 5~8초)를 고릅니다.
3. `window.renderAt(t)` 순수 함수를 가진 독립 `stage.html`을 작성합니다:
   - **16:9:** 상단 중앙 슬림 카드(`너비 ≤ 1240 px`, `높이 ≤ 432 px`)로 원본 화면이 충분히 보이게 유지합니다.
   - **9:16:** 카드 상단 → 영상 중단 → 2줄 자막 하단 다크 글래스 밴드(빈 흐림 여백 없이 세로 배치).
   - **근거 규칙:** 대본에 없는 숫자·막대·태그 금지, 서수(`1단계`, `Phase 1`)를 큰 숫자 카드로 쓰지 않기, 요약 문장을 따옴표에 넣거나 실존 인물·기관 이름으로 표기하지 않기(원문 인용만 허용), `[mm:ss]` 출처 명시, 연도는 쉼표 없이(`2028년`).
   - 슬라이드 번호(`02 / 06`), 진행 바, 흔들림(zoompan), `subdrop` 워터마크 금지.
4. 헤드리스 Chrome으로 투명 VP9 WebM(`yuva420p`)을 캡처하고 `ffmpeg`으로 원본 + 2줄 자막 + 출처 문구와 합성해 H.264/AAC MP4를 만듭니다.
5. `ffmpeg -ss <t> -frames:v 1`로 장면마다 프레임을 뽑아 잘림·겹침·대비·사실 일치를 눈으로 확인한 뒤 필요하면 수정합니다.

## 3. 예시 프롬프트

```bash
claude "docs/motion-guideline.md 규칙을 따라 ~/.subdrop/jobs/nasa-moon-base/ 영상으로 한국어 16:9 모션 설명 영상을 만들어 줘. 대본 근거 5장면을 HTML/CSS로 짜고, 2줄 한영 자막과 함께 합성한 뒤 장면별 프레임을 확인해 줘."
```

*결과물은 사용자의 컴퓨터에서 직접 생성되며 사용하는 Claude 모델에 따라 달라집니다.*
