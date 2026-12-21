# subdrop

**영상 링크 하나만 붙이면, 아래 자막·챕터·요약·Q&A·내 노트·모션그래픽 믹스까지 한 번에 공부해요.**

[English](README.md) | [한국어](README.ko.md) · [사용법](docs/usage.ko.md) · [변경 이력](CHANGELOG.md) · [권리 안내](docs/LEGAL.md)

[![CI](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/woocheol33/subdrop/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/subdrop.svg)](https://www.npmjs.com/package/subdrop)
[![npm downloads](https://img.shields.io/npm/dm/subdrop.svg)](https://www.npmjs.com/package/subdrop)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node 22.13+](https://img.shields.io/badge/Node-22.13%2B-339933.svg)](.nvmrc)
[![MCP Registry](https://img.shields.io/badge/MCP-io.github.woocheol33%2Fsubdrop-FF5A36.svg)](server.json)

*UCHAL (woocheol33)가 만들었습니다 — 긴 영어 강연을 내 컴퓨터에서 안전하게 공부하고, 내 영상·허락받은 영상은 모션그래픽 설명 컷으로 깔끔하게 만들 수 있는 로컬 우선 도구입니다.*

![NASA 공공저작물 샘플로 실행한 subdrop 실제 출력](docs/readme-hero.gif)
<sub>NASA 공공저작물 샘플에서 로컬로 실행해 만든 실제 결과물입니다 (상단 슬림 카드 밴드, 워터마크 없음, 출처 자동 표기).</sub>

- **긴 영상도 빠른 단일 패스 파이프라인** — 60분 영어 영상 R2 실측 **149초**(반복 측정 범위 `149~208초`, 첫 번역 **24초**, 자막 커버리지 **99.7%**, 실제 챕터 **20개**), 23분 한국어→영어 영상 **65초**(`claude` CLI 기준).
- **모션그래픽 믹스** — 코드로 그리는 8가지 템플릿(`큰 숫자`, `막대 비교`, `선 비교`, `단계 흐름`, `키워드`, `인용`, `챕터`, `타임라인`), `16:9` 상단 슬림 카드 밴드(원본 영상 가림 최소화), 네이티브 `9:16`, 대본 근거(`evidenceCueIds`) 검증, **1,500개 자막·60분 영상**도 단일 `ffconcat` 입력으로 안정 내보내기.
- **설계부터 안전한 로컬 구조** — 기본 `127.0.0.1` 전용 바인딩, `Host` 허용 목록(`421`), 설치별 토큰(`~/.subdrop/token`), 환경변수 전용 실행 경로, 기본 주소 변경 시 저장 키 자동 삭제, 외부 폰트 CDN 없음.

## 목차

- [설치](#설치)
- [빠른 시작](#빠른-시작)
- [주요 기능](#주요-기능)
- [실측 결과](#실측-결과)
- [AI 연결](#ai-연결)
- [내 서비스에 넣기](#내-서비스에-넣기)
- [보안 · 권리 안내](#보안--권리-안내)
- [자주 묻는 질문](#자주-묻는-질문)

## 설치

| 방식 | 명령어 |
| --- | --- |
| 로컬 웹 앱 | `npx subdrop` |
| MCP 자동 등록 | `npx -y subdrop@latest setup` (미리보기: `--dry-run`) |
| Claude Code 플러그인 | `claude plugin marketplace add woocheol33/subdrop` |
| 공식 MCP 레지스트리 | `io.github.woocheol33/subdrop` (`server.json`) |
| Docker | `docker compose up --build` (컨테이너 내부 `SUBDROP_ALLOW_NONLOOPBACK_BIND=1`로 `0.0.0.0` 바인딩, 호스트 포트는 `127.0.0.1:8830` 전용) |

필수 환경: Node.js `>=22.13`, `ffmpeg`, `yt-dlp`. 설치 상태는 `npx subdrop doctor --lang ko`로 확인하세요.

## 빠른 시작

```bash
npx subdrop
```

실행하면 `http://127.0.0.1:8830`에서 로컬 NASA 공공저작물 샘플이 바로 열린 학습 화면으로 시작해요.

## 주요 기능

- **읽기**: 재생을 따라가는 문단형 통합 자막. YouTube iframe 위에는 아무것도 덮지 않고 자막을 아래 띠에 두며, `V` 크게 보기에서도 큰 2줄 자막이 영상 아래에 유지돼요.
- **요약**: 타임스탬프 근거가 붙은 3줄 요약, 핵심 포인트, 챕터, 인용 문장, 복습 항목, `"이 영상에 물어보기"` Q&A.
- **내 노트**: 형광펜, 메모, 표현 저장, 출처가 포함된 Markdown · PDF · SRT · VTT · Anki CSV 내보내기.
- **모션 믹스**: 로컬 영상 위 슬림 상단 밴드 또는 실제 YouTube 영상 위 카드(iframe 가림 없음)로 미리 보고, 긴 영상용 스택형 타임라인·장면 목록으로 편집해요. 내 영상·허락/CC 영상에서만 `16:9` · 네이티브 `9:16` MP4 내보내기, 자막 입히기 MP4, 오디오 MP3 받기가 열려요.
- **보관 · 가져오기**: 여러 링크 일괄 추가(최대 20개), JSON 가져오기, 휴지통(복원·영구 삭제), `/terms` 권리 안내, `404` 페이지, 데스크톱(`1440px`)·모바일(`390px`) 완전 한글/영문 UI.

## 실측 결과

로컬 Apple Silicon(`M5 Pro`) 환경에서 `claude` CLI(`sonnet`)로 측정한 집계 수치입니다(제3자 영상 대본·썸네일·프레임 미포함).

| 테스트 | 길이 | 첫 번역 | 총 시간 | 자막 범위 | 챕터 | 모션 장면 |
| --- | --- | --- | --- | --- | --- | --- |
| 영어 → 한국어 강연 (자막) | `1:00:06` | `23.7초` | **`149.1초`** *(`149~208초`)* | `99.7%` (946개) | 20개 | 9개 (6종, 근거 포함) |
| 영어 → 한국어 다중 오디오 | `1:36:03` | `13.8초` | **`288.5초`** *(Phase-3: `190.3초`)* | `99.6%` (1,274개) | 29개 (`96.5%`) | 12개 |
| 한국어 → 영어 강연 (자막) | `23:38` | `23.9초` | **`64.5초`** *(R1: `106.8초`)* | `98.1%` (279개) | 9개 (원문 조각 0개) | 7개 (5종, 근거 포함) |
| NASA 업로드 (`mlx-whisper`) | `01:07` | `19.2초` | **`32.8초`** *(STT `2.8초`)* | 19개 (누락 0) | 실제 + 마무리 | 6개 (5종) |
| 긴 영상 내보내기 (`ffconcat`) | `10:00` (1,500개) / `1:00:06` (946개) | — | **`210.9초`** / **`402.8초`** | 100% | — | 1개 / 6개 장면 |

*Apple Silicon에서는 `/usr/bin/python3`와 `python3`에서 `mlx_whisper` / `faster_whisper`를 자동 탐지하며, `WHISPER_PYTHON`으로 직접 지정할 수 있어요.*

## AI 연결

Claude CLI가 기본 권장이며, Ollama(완전 로컬), Anthropic API, OpenAI API, Google Gemini API(`x-goog-api-key` 헤더), OpenAI 호환 엔드포인트도 연결할 수 있어요. API 키는 `~/.subdrop/ai-config.json`(파일 권한 `0600`)에만 저장되며, 기본 주소(Base URL)를 변경하면 기존 저장 키는 자동으로 삭제돼요.

## 내 서비스에 넣기

- `@subdrop/core`: 모션그래픽 검증기 및 결정적 HTML/SVG 렌더러.
- `@subdrop/element`: XSS 안전한 `<subdrop-reader>` 웹 컴포넌트.
- `@subdrop/react`: `<StudyReader />` React 컴포넌트.

## 보안 · 권리 안내

- 모든 데이터는 `~/.subdrop/`(`0700`)에 저장돼요. 샘플 초기화는 CLI 전용(`subdrop reset-demo --yes`)이며 내 영상과 노트는 건드리지 않아요.
- 개인 공부용 영상(`personal_study`)은 앱 내 미리보기만 가능하며 MP4 내보내기·자막 입히기·오디오 받기가 서버(`403`)에서 잠겨 있어요. 자세한 내용은 [docs/LEGAL.md](docs/LEGAL.md)를 참고하세요.

## 자주 묻는 질문

**왜 Node 22.13 이상이 필요한가요?** 네이티브 빌드 없이 내장 `node:sqlite`를 쓰기 때문이에요.

**Whisper 없이도 되나요?** YouTube 자막이 있는 영상은 Whisper 없이 바로 처리해요. 자막이 없는 영상이나 로컬 파일은 `mlx-whisper`(Apple Silicon), `faster-whisper`(Linux/CPU), 또는 `WHISPER_CPP_BIN` / `WHISPER_CPP_MODEL`을 설정해 주세요.

## 만든 사람

**UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
