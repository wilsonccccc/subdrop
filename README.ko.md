# subdrop

**이해하기 어려운 영어 AI 유튜브·인터뷰 영상 → 한국어 자막으로 편하게 보고 배우세요.**

> **개인 학습 전용 안내:** `subdrop`은 내 컴퓨터에서 혼자 공부하기 위한 개인용 로컬 도구예요. 공개 서비스 운영, 영상·자막 재배포, 대량·상업적 용도로는 쓰지 마세요. *(코드는 MIT 라이선스이며, 이 문구는 라이선스 변경이 아니라 콘텐츠 권리 안내입니다. 호스팅/공개 데모 서비스는 제공하지 않아요.)*

[한국어](README.ko.md) | [English (Any Language)](README.md) · [사용법](docs/usage.ko.md) · [권리 안내](docs/LEGAL.md)

[![CI](https://img.shields.io/github/actions/workflow/status/woocheol33/subdrop/ci.yml?branch=main&label=CI)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)

**링크 붙여넣기 → 자막 추출 → 내 Claude가 내 언어로 번역 → 두 줄 자막으로 보며 공부하기.**

한국어 사용자를 중심으로 만들었지만, 일본어·스페인어·중국어·프랑스어·독일어·베트남어·아랍어·히브리어(오른쪽에서 왼쪽 표시) 등 **어떤 언어로도** 번역해 볼 수 있어요.

`subdrop` 안에는 **AI나 API 키가 전혀 없어요**(`kordoc`과 같은 방식). 자막 추출과 플레이어는 내 컴퓨터에서 깔끔하게 돌리고, 번역은 이미 쓰고 계신 **내 Claude**가 담당해요.

---

## 3단계로 바로 시작하기

준비물: Node.js `>=22.13`, `ffmpeg`, `yt-dlp` (각자 컴퓨터에 별도로 설치).

```bash
# 1. 지금은 소스에서 바로 실행할 수 있어요 (npm 배포 후에는 `npx subdrop open`)
git clone https://github.com/woocheol33/subdrop.git
cd subdrop
npm ci && npm run build && npm start

# 2. 내 Claude 연결 (한 줄; --dry-run / --uninstall / --client / --scope project 지원)
npx -y subdrop@latest setup
# npm 배포 전에는 GitHub나 로컬 경로로 연결할 수 있어요:
# npx -y github:woocheol33/subdrop mcp
```

선택 사항: Claude Code 플러그인 설치 (두 명령 모두 실행)

```bash
claude plugin marketplace add woocheol33/subdrop
claude plugin install subdrop@subdrop
```

이제 Claude에게 이렇게 말해 보세요:

```text
이 영상 한국어로 번역해 줘: 'https://www.youtube.com/watch?v=IwZVXmQdX1E'
```

*(일본어·스페인어 등 원하는 언어를 그대로 적으면 돼요. macOS zsh에서는 `?` 오류를 막기 위해 주소를 꼭 따옴표로 감싸 주세요.)*

그다음 `npx subdrop open`을 열면 영상 아래 두 줄 자막으로 편하게 공부할 수 있어요.

## CLI · MCP 도구

브라우저 없이 자막 파일만 바로 뽑기 (npm 배포 후, 또는 `node bin/subdrop.mjs`):

```bash
npx subdrop get 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out
```

| MCP 도구 | 하는 일 |
| --- | --- |
| `get_video` *(별칭: `subtitle_video`)* | 링크·로컬 파일에서 타임코드 자막 추출 |
| `get_transcript` | 자막 조회 (`json`, `srt`, `vtt`, `ass`, `txt`) |
| `save_translation` | **원하는 언어(BCP-47)** 번역을 줄 수·번호 검사 후 저장 |
| `save_summary` | (선택) 원하는 언어로 요약·챕터 저장 |
| `save_note` | 형광펜·메모·표현 저장 |
| `list_library` | 저장한 영상과 번역률 목록 |
| `search_library` | 대본·메모 통합 검색 |
| `get_study_notes` | 저장한 형광펜·메모 조회 |
| `get_due_reviews` | 오늘 복습할 표현 조회 |
| `quiz_video` | 저장한 표현으로 퀴즈 카드 만들기 |

실제 `claude -p --model sonnet` 번역 왕복 로그는 [docs/claude-skill-demo.md](docs/claude-skill-demo.md)에서 볼 수 있어요.

## 화면 미리보기

**학습 화면** — YouTube 영상 위에 자막을 덮지 않고 아래에 두며, 한국어(또는 선택한 언어)와 원문을 함께 보여 줘요. 아직 번역 전이면 언어를 골라 Claude용 한 줄 프롬프트를 바로 복사할 수 있어요.

![subdrop 학습 화면](docs/screenshots/ko/study_1440.png)

**로컬 설정** — API 키 입력 칸 없이 Claude 연결과 환경 점검만 보여 줘요.

![subdrop 로컬 설정 화면](docs/screenshots/ko/settings_1440.png)

<details>
<summary>모바일(390 px)·쉐도잉·복습 카드·재생목록 화면 보기</summary>

![subdrop 모바일 학습 화면](docs/screenshots/ko/study_390.png)

![로컬 쉐도잉 연습 화면](docs/screenshots/r6/study_review_shadow_ko.png)

![복습 플래시카드 화면](docs/screenshots/r6/review_card_ko.png)

![재생목록 대기열 화면](docs/screenshots/r6/playlist_tab_en.png)

</details>

## 함께 들어 있는 부가 기능 (선택)

- **요약 · Q&A** — 내 Claude로 타임스탬프 근거 요약과 질의응답을 저장해요.
- **메모 · 표현 복습** — 형광펜·메모·저장 표현 복습과 Anki CSV 내보내기.
- **로컬 쉐도잉 연습** — 한 문장 반복, 내 컴퓨터 전용 녹음(비교 직후 삭제) 후 Whisper로 단어 비교.
- **내보내기** — `SRT`, `VTT`, `ASS`, Markdown, PDF, 자막 입힌 MP4, MP3 (MP4/MP3는 내 영상·허락/CC 영상 전용).
- **재생목록 · 브라우저 버튼** — 재생목록 일괄 추가, 오픈소스 Chrome/Edge 확장([`packages/extension`](packages/extension/README.md)).
- **UI 언어** — 브라우저 언어에 맞춰 한국어/영어 자동 선택 (기본 영어).

## 추가 기능: 모션 설명 영상 (선택)

`subdrop`에는 내장 모션그래픽 엔진이 없어요. 내 영상이나 허락·공공저작물 영상으로 짧은 설명 영상을 만들고 싶다면 내 Claude에게 [`docs/motion-guideline.md`](docs/motion-guideline.md)(또는 [`plugins/subdrop/skills/motion-explainer/SKILL.md`](plugins/subdrop/skills/motion-explainer/SKILL.md))를 따라 달라고 하면 됩니다.

![실제 claude CLI가 가이드라인을 따라 만든 NASA 공공저작물 모션 설명 영상 전후 비교](docs/motion-explainer-example.gif)
<sub>NASA 공공저작물 영상(`https://www.youtube.com/watch?v=IwZVXmQdX1E`). 결과물은 사용자의 컴퓨터에서 직접 만들어지며 사용하는 Claude 모델에 따라 달라집니다.</sub>

## 실측 결과 (로컬 점검)

| 항목 | 입력 | 결과 |
| --- | --- | --- |
| 앱 시작 (`node scripts/bench.mjs`) | 빈 로컬 DB + 화면 실행 | **`151 ms`** |
| 로컬 Whisper (`mlx-whisper`*, Apple M5 Pro) | NASA 업로드 (`01:07`) | STT **`39.6초`** |
| 번역 정렬 검사 (`save_translation`) | NASA (`26`개 줄, 실제 `claude -p`) | `ko` · `ja` · `es` 모두 **`26 / 26` (`100%`)** |
| 라이브 쉐도잉 (`MediaRecorder` + `mlx-whisper`*) | NASA 0번 문장 (`0.0–3.7초`) | **`100%` (`11 / 11` 단어 일치)** |
| Linux CPU (Docker — **앱 전용**) | `1:00:06` | *미측정* (작성 Mac에 `docker` 미설치) |

*<sub>**Docker 이미지는 앱 전용입니다 — MP4/PDF 내보내기 불가, `claude` CLI 미포함.** macOS에서 `HOME`을 바꿔 실행할 때는 `WHISPER_PYTHON=/usr/bin/python3`을 지정해 주세요.</sub>*

## 보안 · 개인정보 · 권리

- **로컬 전용:** `127.0.0.1` 전용, 설치별 토큰(`~/.subdrop/token`, `0600`), 회원가입·텔레메트리·API 키 저장 없음.
- **외부 전송:** `subdrop` 자체는 외부 AI 서버로 아무것도 보내지 않습니다. 내 Claude에 요청한 자막만 Claude 클라이언트가 전송해요. 학습 화면을 열면 YouTube 플레이어와 썸네일이 Google 서버에서 로드되며, `yt-dlp`는 붙여 넣은 사이트에 접속합니다.
- **권리 보호:** 개인 학습용 링크는 미리보기 전용이며 자막 MP4·MP3 내보내기는 서버에서 `403`으로 잠겨 있어요. 내 영상·허락/CC/공공저작물에서만 열립니다.
- **완전 삭제:** 앱을 끄고 `rm -rf ~/.subdrop`, MCP 해제는 `npx -y subdrop@latest setup --uninstall`.
- **면책:** Anthropic, YouTube/Google, NASA와 제휴·후원 관계가 없으며, 보증 없이 **있는 그대로(AS IS)** 제공됩니다(법률 자문 아님). 링크·파일 이용 권리 책임은 사용자에게 있어요. 자세한 내용은 [docs/LEGAL.md](docs/LEGAL.md), [SECURITY.ko.md](SECURITY.ko.md)를 참고하세요.

## 자주 묻는 질문

**왜 Node 22.13 이상이 필요한가요?** 네이티브 빌드 없이 내장 `node:sqlite`를 쓰기 때문이에요.

**`claude` CLI에서 "Invalid API key" 오류가 나요.** `unset ANTHROPIC_API_KEY` 실행 후 다시 시도하면 구독 로그인을 사용합니다.

**npm README 이미지 안내:** 패키지 용량을 줄이기 위해 `docs/` 아래 이미지는 npm tarball에서 제외돼 있습니다. GitHub 저장소에서 확인해 주세요.

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=woocheol33/subdrop&type=Date)](https://star-history.com/#woocheol33/subdrop&Date)

## 만든 사람

**UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CONTRIBUTING.ko.md](CONTRIBUTING.ko.md)
