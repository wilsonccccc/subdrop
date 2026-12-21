# subdrop

**영상 링크 하나로, 한영 자막 보며 공부하고 모션그래픽 설명 영상까지.**

[English](README.md) | [한국어](README.ko.md) · [사용법](docs/usage.ko.md) · [변경 이력](CHANGELOG.md) · [권리 안내](docs/LEGAL.md)

[![CI](https://img.shields.io/github/actions/workflow/status/woocheol33/subdrop/ci.yml?branch=main&label=CI)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)
[![MCP Registry](https://img.shields.io/badge/MCP-io.github.woocheol33%2Fsubdrop-FF5A36.svg)](server.json)

*UCHAL (woocheol33)가 만들었습니다. 긴 강연을 내 컴퓨터에서 편하게 공부할 수 있도록 열었고, 피드백을 함께 나누며 키워 가고 싶어요.*

![NASA 공공저작물 샘플로 실행한 subdrop 학습 화면·요약·16:9 모션그래픽 믹스](docs/readme-hero.gif)
<sub>NASA 공공저작물 샘플에서 로컬로 녹화했습니다: 한영 학습 화면 → 3줄 근거 요약 → 16:9 모션그래픽 믹스.</sub>

- **1시간짜리 영어 강연도 2분 안에 한국어 학습 노트와 20개 챕터로 정리돼요.**
- **96분 팟캐스트도 약 2분 20초면 한영 자막과 31개 챕터가 완성돼요.**
- **8가지 카드 템플릿으로 내 영상이나 허락받은 영상을 깔끔한 16:9 · 9:16 영상으로 만들 수 있어요.**

쓸모 있었다면 ⭐ 하나 부탁드려요.

---

## 화면 미리보기

**학습 화면** — YouTube 영상은 가리지 않고 자막을 아래에 두며, 왼쪽 챕터와 오른쪽 문단형 한영 대본이 재생을 따라가요.

![subdrop 학습 화면](docs/screenshots/ko/study_1440.png)

**모션그래픽 믹스** — 상단 중앙 슬림 카드로 원본 화면을 살리고, 긴 영상은 스택형 타임라인과 장면 목록으로 쉽게 고칠 수 있어요.

![subdrop 모션그래픽 믹스 편집 화면](docs/screenshots/ko/motion_1440.png)

<details>
<summary>모바일 화면 보기 (390 px)</summary>

![subdrop 모바일 학습 화면](docs/screenshots/ko/study_390.png)

![subdrop 모바일 모션그래픽 믹스](docs/screenshots/ko/motion_390.png)

</details>

## 빠른 시작

준비물: Node.js `>=22.13`, `ffmpeg`, `yt-dlp` (각자 컴퓨터에 별도로 설치).

```bash
# 지금은 소스에서 바로 실행할 수 있어요
git clone https://github.com/woocheol33/subdrop.git
cd subdrop
npm ci && npm run build && npm start

# npm 배포 후에는 한 줄로 실행
npx subdrop
```

실행하면 NASA 공공저작물 샘플이 바로 열린 학습 화면으로 시작해요. 환경 점검은 `npx subdrop doctor --lang ko`로 확인하세요.

CLI 모드 (npm 배포 후, 또는 `node bin/subdrop.mjs`):

```bash
npx subdrop 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out --to ko
```

<sub>macOS 기본 셸(zsh)에서 `?` 때문에 오류가 나지 않도록 주소를 꼭 따옴표로 감싸 주세요.</sub>

## Claude와 함께 쓰기

별도 API 키 없이 내 **`claude` CLI** 로그인만으로 로컬에서 바로 쓸 수 있어요(API 키는 선택 사항). 한 줄 명령으로 Claude Desktop과 Claude Code에 연결하세요:

```bash
# 파일 수정 없이 미리 보기 (npm 배포 후 동작; 소스에서는 `node bin/subdrop.mjs setup`)
npx subdrop setup --dry-run

# MCP 서버 등록 (기존 설정 자동 백업, 여러 번 실행해도 안전; --client claude-code / --scope project 지원)
npx subdrop setup

# 언제든 등록 해제
npx subdrop setup --uninstall

# npm 배포 전 MCP 직접 연결 예시:
# npx -y github:woocheol33/subdrop mcp

# 선택 사항: Claude Code 플러그인 설치 (두 명령 모두 실행)
claude plugin marketplace add woocheol33/subdrop
claude plugin install subdrop@subdrop
```

![Claude Code에서 subdrop MCP 종단 간 실행 화면](docs/mcp-demo.gif)
<sub>실제 Claude Code 세션 로그를 바탕으로 렌더링한 화면입니다(`subtitle_video`, `get_transcript`, `summarize_video`, `ask_video`, NASA 공공저작물 샘플).</sub>

| MCP 도구 | 하는 일 |
| --- | --- |
| `subtitle_video` | 공개 링크·로컬 파일을 한영 자막·챕터·모션 장면으로 정리 |
| `get_transcript` | 이중언어 자막(`json`), `srt`, `vtt`, `txt` 조회 |
| `summarize_video` | 타임스탬프 근거가 붙은 3줄 요약·핵심 포인트·챕터·인용·복습 항목 |
| `ask_video` | 대본 근거 기반 질의응답(`[mm:ss]` 인용 포함) |
| `get_due_reviews` | 오늘 복습할 저장 표현(SM-2 간격 반복) 조회 |
| `quiz_video` | 방금 공부한 영상의 저장 표현·핵심 문장으로 퀴즈 카드 생성 |
| `get_study_notes` | 내 형광펜·메모·저장한 표현 조회 |
| `search_library` | 저장한 영상의 대본·메모·표현 통합 검색 |

실제 `claude -p` 플러그인·복습 퀴즈 실행 로그는 [docs/claude-skill-demo.md](docs/claude-skill-demo.md)에서 볼 수 있어요.

## 주요 기능

- **읽기**: 재생을 따라가는 문단형 한영 대본. YouTube 영상 위에 자막을 덮지 않고 아래 띠에 두며, `V` 크게 보기에서도 유지돼요.
- **오늘 복습 (SM-2 간격 반복)**: 저장한 표현이 학습 화면에 **`오늘 복습 N개`** 배지로 뜨고, **내 영상 → 오늘 복습**에서 플래시카드로 복습해요(Anki CSV 내보내기 유지).
- **로컬 쉐도잉 연습**: 문장 A-B 반복, `0.75×` / `1×` 배속, 내 컴퓨터 전용 마이크 녹음(비교 직후 자동 삭제) 후 Whisper로 놓친 단어를 표시해요.
- **요약**: 근거 타임스탬프가 붙은 3줄 요약, 핵심 포인트, 챕터, 인용, 복습 항목, `"이 영상에 물어보기"` Q&A.
- **모션 믹스**: 로컬 저장 **브랜드 프리셋**(글꼴·강조색·다크 글래스/종이/미니멀), **이 장면 다시 만들기**, 편집 프로그램용 2줄 **SRT · ASS** 내보내기, 자막 입히기, MP3 받기, `16:9` · 네이티브 `9:16` MP4 내보내기(내 영상·허락/CC 영상 전용).
- **재생목록 · 브라우저 확장**: YouTube 재생목록/채널 주소를 붙여 원하는 영상만 골라 통합 진행률 대기열에 추가하고, 오픈소스 MV3 확장([`packages/extension`](packages/extension/README.md))으로 YouTube 영상 아래 **Open in subdrop** 버튼을 쓸 수 있어요(플레이어 위 오버레이 없음).
- **보관함**: 여러 링크, JSON 가져오기, 휴지통(복원·영구 삭제), `/terms` 안내, `404` 페이지, 데스크톱·모바일 완전 한글/영문 UI.

### 복습 · 쉐도잉 · 프리셋 화면

![오늘 복습 배지와 로컬 쉐도잉 연습이 열린 학습 화면](docs/screenshots/r6/study_review_shadow_ko.png)

![브랜드 프리셋·장면 다시 만들기·SRT/ASS 내보내기가 추가된 모션 믹스](docs/screenshots/r6/motion_r6_presets_ko.png)

## 실측 결과

**2026-12-21** `claude` CLI(`sonnet`)로 측정한 단일 일관 실행 결과입니다(제3자 영상 대본·썸네일·프레임 미포함). 콜드 스타트는 `node scripts/bench.mjs`로 재현할 수 있어요:

| 환경 / 테스트 | 길이 | 콜드 스타트 | 첫 자막 | 총 시간 | 범위 | 챕터 | 모션 장면 |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| Apple M5 Pro · 영어 → 한국어 강연 (자막) | `1:00:06` | `151 ms` | `27.6초` | **`112.1초`** | `99.7%` (963개, 누락 0) | 20개 | 9개 (6종) |
| Apple M5 Pro · 영어 → 한국어 팟캐스트 (자막) | `1:36:03` | `151 ms` | `18.5초` | **`140.4초`** | `99.6%` (1,278개, 누락 0) | 31개 | 12개 (6종) |
| Apple M5 Pro · 한국어 → 영어 강연 (자막) | `23:38` | `151 ms` | `35.8초` | **`100.7초`** | `98.1%` (281개, 누락 0) | 9개 (조각 0) | 7개 (5종) |
| Apple M5 Pro · NASA 업로드 (`mlx-whisper`*) | `01:07` | `151 ms` | `52.4초` | **`66.9초`** *(STT `39.6초`)* | `91.3%` (21개, 누락 0) | 3개 | 6개 (4종) |
| Linux CPU (Docker) | `1:00:06` | *미측정* | *미측정* | *미측정* | — | — | — |

*<sub>작성 Mac에 `docker` CLI가 설치돼 있지 않아 Linux CPU(Docker) 칸은 측정 전까지 비워 두었습니다. Docker 이미지 안내: 컨테이너 안에 `claude` CLI와 Chromium이 없으므로 API 키나 Ollama를 써야 하며, 이미지 안에서는 MP4/PDF 내보내기를 쓸 수 없습니다. Apple Silicon 수치는 macOS 백그라운드 우선순위(`taskpolicy -c utility nice -n 15`) 기준입니다. Phase-4 독립 검증 기준 실행 편차는 Claude CLI 응답 속도에 따라 YC `112~195초`, Ilya `140~215초`였고, R5에서는 개요·요약·모션 기획을 3병렬로 실행합니다. Apple Silicon에서는 `/usr/bin/python3`와 `python3`에서 `mlx_whisper` / `faster_whisper`를 자동 탐지하며, `WHISPER_PYTHON`으로 직접 지정할 수 있어요. 긴 영상 MP4 내보내기 스트레스 테스트(R2): 10분/1,500자막 `210.9초`, 60분/946자막 `402.8초`.</sub>*

## AI 연결

| 제공사 | 로컬? | 인증 | 비고 |
| --- | --- | --- | --- |
| **Claude CLI** (기본) | 로컬 CLI | 로그인 세션 | API 키 없이 내 Claude 로그인 사용 |
| Ollama | 100% 로컬 | 없음 | 외부 전송 0건 |
| Anthropic API | 클라우드 | `ANTHROPIC_API_KEY` | 선택 사항, 로컬에만 저장 |
| OpenAI API | 클라우드 | `OPENAI_API_KEY` | 선택 사항, 로컬에만 저장 |
| Google Gemini API | 클라우드 | `GEMINI_API_KEY` | `x-goog-api-key` 헤더 전용 |
| OpenAI 호환 | 사용자 지정 | 선택 키 | LM Studio, vLLM, OpenRouter |

## 내 서비스에 넣기

- `@subdrop/core`: 모션그래픽 검증기 및 결정적 HTML/SVG 렌더러.
- `@subdrop/element`: `<subdrop-reader>` Shadow DOM 웹 컴포넌트.
- `@subdrop/react`: `<StudyReader />` React 컴포넌트.

## 보안과 개인정보

`subdrop`에는 **서버, 회원가입, 텔레메트리, 분석 도구가 없습니다**:

- **네트워크 · 인증 보호:** 기본 `127.0.0.1` 전용 바인딩(Docker는 `SUBDROP_ALLOW_NONLOOPBACK_BIND=1`로 내부 `0.0.0.0`, 호스트는 `127.0.0.1:8830`), `Host`(`421`) · `Origin`(`403`) 검사, `/api/*` 설치별 토큰(`~/.subdrop/token`, 권한 `0600`), 환경변수 전용 실행 경로, 외부 폰트 CDN 미사용.
- **저장 내용 · 위치:** SQLite DB, 대본·노트·모션 JSON, 토큰(`0600`), 선택 AI 설정(`ai-config.json`, `0600`)이 `~/.subdrop/`(권한 `0700`, `SUBDROP_DATA_DIR`로 변경 가능)에 저장돼요. `setup` 실행 시 선택한 MCP 설정 파일(`~/.claude.json` 또는 `.mcp.json`, `npx subdrop setup --uninstall`로 삭제)과 CLI의 `-o` 출력 폴더도 기록됩니다.
- **키 안전성:** 제공사 또는 STT 백엔드의 기본 주소(Base URL)를 변경하면 기존 저장 키가 즉시 삭제되며, 환경변수 키는 기본 외 주소로 전송되지 않아요.
- **외부 전송 범위:** 선택한 AI 제공사로 보내는 프롬프트·대본 발췌만 전송됩니다(로컬 `ollama` 사용 시 0건). 학습 화면을 열면 YouTube 플레이어와 썸네일이 Google 서버에서 로드되며, `yt-dlp`는 직접 붙여 넣은 사이트에 접속합니다.
- **완전 삭제:** 앱을 종료하고 `rm -rf ~/.subdrop` 실행(NASA 샘플만 초기화: `subdrop reset-demo --yes`). MCP 등록 해제는 `npx subdrop setup --uninstall`을 실행하세요.
- **모션 내보내기 · 근거 검증:** `16:9` 카드는 `1240×432 px` 상단 중앙 밴드를 유지(슬라이드 번호·진행 바 없음), `9:16`은 카드·영상·자막을 겹침 없이 세로로 배치하며, 숫자·비교 카드는 ±60초 이내 원문 대본에 실제로 등장한 숫자(`numericEvidence`, 서수·임의 진행 바 제외)가 있을 때만 표시하고, 긴 영상은 단일 크롭 밴드 `ffconcat` 오버레이로 내보냅니다. 자세한 내용은 [SECURITY.ko.md](SECURITY.ko.md)를 참고하세요.

## 면책 · 권리 안내

> **면책 고지:** `subdrop`은 Anthropic, YouTube/Google, NASA 및 어떠한 외부 플랫폼·AI 제공사와도 제휴·후원·보증 관계가 없으며, 명칭은 호환성 설명 목적으로만 사용됩니다. 본 소프트웨어는 보증 없이 **"있는 그대로(AS IS)"** 제공되며 **법률 자문이 아닙니다**.

- **사용자 책임:** 입력한 링크·파일의 이용 권리와 각 플랫폼·AI 제공사 약관 준수 책임은 사용자에게 있습니다.
- **외부 도구:** `yt-dlp`, `ffmpeg`는 사용자가 별도로 설치·실행하는 외부 오픈소스 도구이며 npm 패키지에 번들되지 않습니다. 플랫폼 약관에 따라 내려받기가 제한될 수 있습니다.
- **권리 게이트 (기본: 개인 학습용):** `personal_study`는 앱 내 미리보기만 가능하며 MP4 내보내기·자막 입히기·오디오 받기가 서버(`403`)에서 잠겨 있습니다. 내 영상(`own`)·허락/CC/공공저작물(`licensed`)에서만 출처 자동 표기(워터마크 없음)와 함께 열립니다.
- **제3자 콘텐츠 미포함:** 데모·문서는 NASA 공공저작물 샘플만 사용하며, YouTube 로고를 쓰지 않고 YouTube 플레이어 위에 자막·카드를 덮지 않습니다. 자세한 내용은 [docs/LEGAL.md](docs/LEGAL.md)를 참고하세요.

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
