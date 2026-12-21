# subdrop

**AI 없이 결정적으로 자막·대본을 뽑고, 내 Claude를 MCP로 연결해 공부하는 로컬 도구.**

[English](README.md) | [한국어](README.ko.md) · [사용법](docs/usage.ko.md) · [모션 가이드라인](docs/motion-guideline.md) · [변경 이력](CHANGELOG.md) · [권리 안내](docs/LEGAL.md)

[![CI](https://img.shields.io/github/actions/workflow/status/woocheol33/subdrop/ci.yml?branch=main&label=CI)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)
[![MCP Registry](https://img.shields.io/badge/MCP-io.github.woocheol33%2Fsubdrop-FF5A36.svg)](server.json)

*UCHAL (woocheol33)가 만들었습니다. `kordoc`과 같은 구조로 **`subdrop` 안에는 AI SDK, API 키, 앱 내 LLM 호출이 전혀 없습니다.** 결정적인 일(`yt-dlp`, 로컬 Whisper, 큐 ID 검증, 로컬 플레이어, SRT/VTT/ASS/자막 입히기)은 `subdrop`이 확실하게 처리하고, 번역·요약·Q&A·퀴즈·모션 설명 영상은 MCP로 연결한 **내 Claude**가 담당해요.*

- **AI 없이도 동작:** 자막 다운로드, 로컬 Whisper 받아쓰기, 영상 아래 자막 읽기, 쉐도잉 연습, SM-2 복습, 재생목록, SRT/VTT/ASS/자막 입히기 내보내기.
- **내 Claude 연결:** `npx -y subdrop@latest setup` 한 줄로 번역(`save_translation` 큐 ID 검증), 근거 요약, 질의응답, 퀴즈, 맞춤 모션 설명 영상까지 확장.

쓸모 있었다면 ⭐ 하나 부탁드려요.

---

## 빠른 시작

준비물: Node.js `>=22.13`, `ffmpeg`, `yt-dlp` (각자 컴퓨터에 별도로 설치).

```bash
# 지금은 소스에서 바로 실행할 수 있어요
git clone https://github.com/woocheol33/subdrop.git
cd subdrop
npm ci && npm run build && npm start

# npm 배포 후에는 한 줄로 실행
npx subdrop open
```

`subdrop open`을 실행하면 NASA 공공저작물 샘플이 바로 열린 로컬 학습 플레이어로 시작해요. 환경 점검은 `npx subdrop doctor --lang ko`로 확인하세요.

CLI로 대본·자막 파일만 바로 뽑기 (npm 배포 후, 또는 `node bin/subdrop.mjs`):

```bash
npx subdrop get 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out
```

<sub>macOS 기본 셸(zsh)에서 `?` 때문에 오류가 나지 않도록 주소를 꼭 따옴표로 감싸 주세요.</sub>

## Claude 연결하기 (MCP)

번역·요약·Q&A·퀴즈·모션 설명 영상은 MCP로 연결한 **내 Claude**가 처리하며, `subdrop`에는 API 키를 저장하지 않습니다:

```bash
# 파일 수정 없이 미리 보기 (npm 배포 후 동작; 소스에서는 `node bin/subdrop.mjs setup`)
npx -y subdrop@latest setup --dry-run

# MCP 서버 등록 (기존 설정 자동 백업, 여러 번 실행해도 안전; --client claude-code / --scope project 지원)
npx -y subdrop@latest setup

# 언제든 등록 해제
npx -y subdrop@latest setup --uninstall

# npm 배포 전 MCP 직접 연결 예시:
# npx -y github:woocheol33/subdrop mcp

# 선택 사항: Claude Code 플러그인 설치 (두 명령 모두 실행)
claude plugin marketplace add woocheol33/subdrop
claude plugin install subdrop@subdrop
```

| MCP 도구 | 하는 일 |
| --- | --- |
| `get_video` *(별칭: `subtitle_video`)* | 공개 링크·로컬 파일을 내려받고 결정적 타임코드 대본 추출 |
| `get_transcript` | 원문·이중언어 자막(`json`), `srt`, `vtt`, `txt` 조회 |
| `save_translation` | 큐 ID 기준으로 번역 저장(없는 ID·중복·빈 줄·개수 불일치 자동 거절, `allowPartial` 지원) |
| `save_summary` | 타임스탬프 근거 `threeLines`, `keyPoints`, `chapters`, `quotes`, `actionItems` 저장(`outline.txt` 갱신) |
| `save_note` | 형광펜·메모·표현을 로컬 SM-2 오늘 복습 목록에 저장 |
| `list_library` | 저장된 영상과 번역률·요약 여부 목록 조회 |
| `search_library` | 저장한 영상의 대본·메모·표현 통합 검색 |
| `get_study_notes` | 내 형광펜·메모·저장한 표현 조회 |
| `get_due_reviews` | 오늘 복습할 저장 표현(SM-2) 조회 |
| `quiz_video` | 저장 표현·핵심 문장으로 퀴즈 카드 생성 |

실제 `claude -p --model sonnet` 왕복 로그(`get_transcript` → `save_translation` `26/26`개 / `100%` → `save_summary`, **`20.2초`**)는 [docs/claude-skill-demo.md](docs/claude-skill-demo.md)에서 볼 수 있어요.

## 내 Claude로 모션 설명 영상 만들기

`subdrop`에는 내장 모션그래픽 템플릿 엔진이 없습니다. 대신 [`docs/motion-guideline.md`](docs/motion-guideline.md)(또는 Claude Code 스킬 [`plugins/subdrop/skills/motion-explainer/SKILL.md`](plugins/subdrop/skills/motion-explainer/SKILL.md))를 따라 내 Claude가 `~/.subdrop/jobs/<id>/` 파일을 읽고 HTML/CSS/SVG 애니메이션을 직접 짜고, 헤드리스 Chrome + `ffmpeg`으로 렌더링하고 프레임까지 점검합니다.

![실제 claude CLI가 docs/motion-guideline.md를 따라 만든 NASA 공공저작물 모션 설명 영상 전후 비교](docs/motion-explainer-example.gif)
<sub>NASA 공공저작물 영상(`https://www.youtube.com/watch?v=IwZVXmQdX1E`): 원본 영상 → 2줄 한영 자막 + 대본 근거 `2028년` 카드·6개 파트너·원문 인용 (`claude -p --model sonnet`이 가이드라인만 읽고 HTML/CSS를 직접 작성).</sub>

```bash
claude "docs/motion-guideline.md 규칙을 따라 ~/.subdrop/jobs/nasa-moon-base/ (공공저작물 NASA 영상)으로 한국어 16:9 모션 설명 영상을 만들어 줘. 대본 근거 3~5장면을 HTML/CSS로 짜고, 2줄 한영 자막과 함께 합성한 뒤 장면별 프레임을 확인해 줘."
```

*결과물은 사용자의 컴퓨터에서 직접 생성되며 사용하는 Claude 모델에 따라 달라집니다.*

## 화면 미리보기

**학습 화면** — 깔끔한 3탭(`읽기` / `요약` / `내 노트`). YouTube 영상은 가리지 않고 자막을 아래에 두며, 왼쪽 챕터와 오른쪽 문단형 대본이 재생을 따라가요. 아직 번역되지 않은 영상은 원문과 바로 복사해 Claude에 줄 한 줄 프롬프트를 보여 줘요.

![subdrop 학습 화면](docs/screenshots/ko/study_1440.png)

**로컬 설정** — API 키 입력 칸 없이 MCP 연결 안내와 결정적 환경 진단만 제공합니다.

![subdrop 로컬 설정 화면](docs/screenshots/ko/settings_1440.png)

<details>
<summary>모바일(390 px)·쉐도잉·오늘 복습·재생목록 화면 보기</summary>

![subdrop 모바일 학습 화면](docs/screenshots/ko/study_390.png)

![로컬 쉐도잉 연습이 열린 학습 화면](docs/screenshots/r6/study_review_shadow_ko.png)

![SM-2 오늘 복습 플래시카드](docs/screenshots/r6/review_card_ko.png)

![재생목록 대기열](docs/screenshots/r6/playlist_tab_en.png)

</details>

## 주요 기능

- **읽기**: 재생을 따라가는 문단형 대본(`읽기` / `요약` / `내 노트`). YouTube 영상 위에 자막을 덮지 않고 아래 띠에 두며, `V` 크게 보기에서도 유지돼요.
- **결정적 큐 ID 검증**: `save_translation`이 없는 ID·중복·빈 줄·개수 불일치를 걸러낸 뒤 `subs.json`과 `subtitles.{srt,vtt,ass}`를 다시 생성해요.
- **오늘 복습 (SM-2 간격 반복)**: 저장한 표현이 **`오늘 복습 N개`** 배지로 뜨고, **내 영상 → 오늘 복습**에서 플래시카드로 복습해요(Anki CSV 내보내기 유지).
- **로컬 쉐도잉 연습**: 문장 A-B 반복, `0.75×` / `1×` 배속, 내 컴퓨터 전용 마이크 녹음(비교 직후 자동 삭제) 후 Whisper로 놓친 단어를 표시해요.
- **권리 게이트 내보내기**: `SRT`, `VTT`, `ASS`, Markdown, PDF, 자막 전용 **burn-in MP4**, MP3 추출(`personal_study`는 `burn-in`과 `MP3`가 서버에서 `403`으로 잠김).
- **재생목록 · 브라우저 확장**: YouTube 재생목록/채널 주소를 붙여 원하는 영상만 대기열에 추가하고, 오픈소스 MV3 확장([`packages/extension`](packages/extension/README.md))으로 YouTube 영상 아래 **Open in subdrop** 버튼을 쓸 수 있어요(플레이어 위 오버레이 없음).
- **보관함**: 여러 링크, JSON 가져오기, 휴지통(복원·영구 삭제), `/terms`, `404`, 데스크톱·모바일 완전 한글/영문 UI.

## 결정적 실측 결과

확률적인 AI 생성 시간이 아니라 **결정적 구간만** 측정했습니다. 콜드 스타트는 `node scripts/bench.mjs`로 재현할 수 있어요:

| 항목 / 점검 | 입력 | 실측 결과 |
| --- | --- | --- |
| 콜드 스타트 (`scripts/bench.mjs`) | 빈 로컬 DB + SPA 부팅 | **`151 ms`** |
| 로컬 Whisper STT (`mlx-whisper`*, Apple M5 Pro) | NASA 공공저작물 업로드 (`01:07`) | STT **`39.6초`** |
| 큐 ID 정렬 검증 (`save_translation`) | NASA 원문 (`26`개 큐, 실제 `claude -p`) | **`26 / 26` (`100%`)**, 누락 `0`, `2028` 유지 |
| 라이브 쉐도잉 (`MediaRecorder` + `mlx-whisper`*) | NASA cue 0 실제 오디오 (`0.0–3.7초`) | **`100%` (`11 / 11` 단어 일치)** |
| 긴 영상 자막 입히기 (`ffconcat`) | 10분/1,500자막 · 60분/946자막 | 1,500자막 매니페스트 단위 테스트 통과; 단일 크롭 밴드 `ffconcat` 오버레이로 자막 전용 MP4 출력 |
| Linux CPU (Docker — **앱 전용**) | `1:00:06` | *미측정* (작성 Mac에 `docker` CLI 미설치) |

*<sub>**Docker 이미지는 앱 전용입니다 — MP4/PDF 내보내기 불가, `claude` CLI 미포함.** Apple Silicon에서는 `/usr/bin/python3`와 `python3`에서 `mlx_whisper` / `faster_whisper`를 자동 탐지하며, `WHISPER_PYTHON`으로 직접 지정할 수 있어요(macOS 사용자 site-packages 경로 때문에 `HOME`을 덮어쓸 때는 `WHISPER_PYTHON=/usr/bin/python3` 지정 권장).</sub>*

## 내 서비스에 넣기

- `@subdrop/core`: 공용 결정적 헬퍼(`esc`, `safeNum`, `formatDuration`).
- `@subdrop/element`: `<subdrop-reader>` Shadow DOM 웹 컴포넌트.
- `@subdrop/react`: `<StudyReader />` React 컴포넌트.

## 보안과 개인정보

`subdrop`에는 **서버, 회원가입, 텔레메트리, 분석 도구, API 키가 없습니다**:

- **네트워크 · 인증 보호:** 기본 `127.0.0.1` 전용 바인딩(Docker는 `SUBDROP_ALLOW_NONLOOPBACK_BIND=1`로 내부 `0.0.0.0`, 호스트는 `127.0.0.1:8830`), `Host`(`421`) · `Origin`(`403`) 검사, `/api/*` 설치별 토큰(`~/.subdrop/token`, 권한 `0600`), 환경변수 전용 실행 경로, 외부 폰트 CDN 미사용.
- **저장 내용 · 위치:** SQLite DB, 대본, 저장한 번역·요약·노트, 세션 토큰(`0600`)이 `~/.subdrop/`(권한 `0700`, `SUBDROP_DATA_DIR`로 변경 가능)에 저장돼요. `setup` 실행 시 선택한 MCP 설정 파일(`~/.claude.json` 또는 `.mcp.json`, `npx -y subdrop@latest setup --uninstall`로 삭제)과 `subdrop get -o` 출력 폴더도 기록됩니다.
- **외부 전송 범위:** `subdrop` 자체는 외부 AI 서버로 데이터를 보내지 않습니다. MCP로 Claude를 연결한 경우, 사용자가 요청한 구간만 Claude 클라이언트가 전송합니다. 학습 화면을 열면 YouTube 플레이어와 썸네일이 Google 서버에서 로드되며, `yt-dlp`는 직접 붙여 넣은 사이트에 접속합니다.
- **완전 삭제:** 앱을 종료하고 `rm -rf ~/.subdrop` 실행(NASA 샘플만 초기화: `subdrop reset-demo --yes`). MCP 등록 해제는 `npx -y subdrop@latest setup --uninstall`을 실행하세요. 자세한 내용은 [SECURITY.ko.md](SECURITY.ko.md)를 참고하세요.

## 면책 · 권리 안내

> **면책 고지:** `subdrop`은 Anthropic, YouTube/Google, NASA 및 어떠한 외부 플랫폼과도 제휴·후원·보증 관계가 없으며, 명칭은 호환성 설명 목적으로만 사용됩니다. 본 소프트웨어는 보증 없이 **"있는 그대로(AS IS)"** 제공되며 **법률 자문이 아닙니다**.

- **사용자 책임:** 입력한 링크·파일의 이용 권리와 각 플랫폼 약관 준수 책임은 사용자에게 있습니다.
- **외부 도구:** `yt-dlp`, `ffmpeg`는 사용자가 별도로 설치·실행하는 외부 오픈소스 도구이며 npm 패키지에 번들되지 않습니다. 플랫폼 약관에 따라 내려받기가 제한될 수 있습니다.
- **권리 게이트 (기본: 개인 학습용):** `personal_study`는 앱 내 미리보기만 가능하며 자막 입히기 MP4 내보내기·오디오 받기가 서버(`403`)에서 잠겨 있습니다. 내 영상(`own`)·허락/CC/공공저작물(`licensed`)에서만 출처 자동 표기(워터마크 없음)와 함께 열립니다.
- **제3자 콘텐츠 미포함:** 데모·문서는 NASA 공공저작물 샘플만 사용하며, YouTube 로고를 쓰지 않고 YouTube 플레이어 위에 자막을 덮지 않습니다. 자세한 내용은 [docs/LEGAL.md](docs/LEGAL.md)를 참고하세요.

## 자주 묻는 질문

**왜 Node 22.13 이상이 필요한가요?** 네이티브 빌드 없이 내장 `node:sqlite`를 쓰기 때문이에요.

**`claude` CLI에서 "Invalid API key" 오류가 나요.** 셸에 `ANTHROPIC_API_KEY`가 설정돼 있다면 `unset ANTHROPIC_API_KEY`로 해제하면 Claude 구독 로그인을 그대로 사용합니다.

**Whisper 없이도 되나요?** YouTube 자막이 있는 영상은 Whisper 없이 바로 처리해요. 자막이 없는 영상이나 로컬 파일은 `mlx-whisper`(Apple Silicon), `faster-whisper`(Linux/CPU), 또는 `WHISPER_CPP_BIN` / `WHISPER_CPP_MODEL`을 설정해 주세요.

**npm README 이미지 안내:** 패키지 용량을 줄이기 위해 `docs/` 아래 GIF·스크린샷은 npm tarball에서 제외돼 있습니다. 공개 저장소 페이지에서 직접 확인해 주세요.

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=woocheol33/subdrop&type=Date)](https://star-history.com/#woocheol33/subdrop&Date)

## 만든 사람

**UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CONTRIBUTING.ko.md](CONTRIBUTING.ko.md)

이슈, 번역 제안, PR 모두 환영해요 — 같이 더 편한 공부 도구로 키워 가요.
