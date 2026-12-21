# Legal, Privacy & Rights Guide

> **Disclaimer (Not Legal Advice):** `subdrop` is open-source, local-first software provided **"AS IS"**, without warranty of any kind. Nothing in this repository constitutes legal advice. `subdrop` is **not affiliated with or endorsed by Anthropic, YouTube/Google, NASA, or any third-party platform or AI provider**; product names are used solely to describe compatibility.

## Local-First Model & User Responsibility
- `subdrop` is **not a hosted service**: there are no accounts, sign-ups, telemetry, analytics, or subdrop-operated servers. Everything runs on your own machine with your own AI connection (`claude` CLI login or your optional API key).
- You are responsible for ensuring you have the right to download, transcribe, summarize, or remix any link or file you pass to `subdrop`, and for complying with the terms of service of the platforms and AI providers you connect to.
- Downloading media from external sites may be restricted by a platform's terms. `yt-dlp` and `ffmpeg` are external open-source tools installed and invoked separately by you — they are not bundled in the npm package.

## Rights Gate & Public Media
- **Default:** `personal_study` (in-app reading, summaries, Q&A, personal notes, and in-app motion preview only). MP4 export, subtitle burn-in, and audio extraction are locked server-side (`403`).
- **Your own videos (`own`) & Licensed / CC / Public domain (`licensed`):** export, burn-in, and audio extraction are enabled with automatic source attribution and **zero `subdrop` watermark**.
- **No YouTube overlays or logos:** captions and study cards never overlay the YouTube iframe.
- **No third-party content shipped:** demos and documentation use **only** NASA public-domain footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`). No NASA insignia or endorsement is implied.

## Privacy & Local Storage
- **What is stored:** SQLite library database, project transcripts/notes/motion JSON, random session token (`0600`), and optional BYO AI config (`ai-config.json`, mode `0600`).
- **Where it is stored:** `~/.subdrop/` (directory mode `0700`; override with `SUBDROP_DATA_DIR`).
- **What leaves your machine:** Only the transcript excerpts/prompts you choose to send to your configured AI provider (or nothing when using local `ollama`). The study screen embeds the YouTube player and loads thumbnails from Google servers when opened; `yt-dlp` contacts the site you paste. Changing a provider's `baseUrl` (or `stt.baseUrl`) immediately clears its stored API key.
- **How to delete everything:** Stop `subdrop` and run `rm -rf ~/.subdrop` (or reset just the NASA sample with `subdrop reset-demo --yes`). Remove MCP entries (`~/.claude.json`, etc.) with `npx subdrop setup --uninstall`, and delete any `-o` output folders you created manually.

## Security Safeguards & Rights Reports
- No DRM circumvention and no browser cookie scraping by default.
- Report rights or content concerns via the GitHub `Rights or content report` issue template. Report security vulnerabilities privately via GitHub Security Advisories (`SECURITY.md`).

---

## 한국어 안내 (비법률 자문)

> **면책 고지:** `subdrop`은 어떠한 보증도 없이 **"있는 그대로(AS IS)"** 제공되는 오픈소스 로컬 도구이며, 본 문서는 법률 자문이 아닙니다. `subdrop`은 **Anthropic, YouTube/Google, NASA 및 어떠한 플랫폼·AI 제공사와도 제휴·후원·보증 관계가 없으며**, 명칭은 호환성 설명 목적으로만 사용됩니다.

- **로컬 우선 및 사용자 책임:** 별도 서버·회원가입·텔레메트리 없이 내 컴퓨터에서 내 Claude 로그인(또는 직접 입력한 API 키)으로 실행됩니다. 입력한 링크·파일의 이용 권리와 각 플랫폼·AI 제공사 약관 준수 책임은 사용자에게 있습니다.
- **외부 도구 고지:** `yt-dlp`, `ffmpeg`는 사용자가 별도로 설치·실행하는 외부 도구이며 npm 패키지에 번들되지 않습니다. 플랫폼 약관에 따라 내려받기가 제한될 수 있습니다.
- **권리 게이트 (기본: 개인 학습용):** `personal_study`는 앱 내 읽기·요약·Q&A·노트·모션 미리보기만 지원하며 내보내기·자막 입히기·오디오 추출은 서버에서 `403`으로 잠깁니다. 내 영상(`own`)·허락/CC/공공저작물(`licensed`)에서만 출처 자동 표기(워터마크 없음)와 함께 내보내기가 열립니다.
- **제3자 콘텐츠 미포함:** 데모와 README에는 NASA 공공저작물 샘플만 사용하며, YouTube 플레이어 위에 자막·카드를 덮거나 YouTube 로고를 쓰지 않습니다.
- **개인정보 및 삭제 방법:** 모든 데이터는 `~/.subdrop/`(`0700`), 토큰·AI 설정은 권한 `0600`으로 저장됩니다. 학습 화면을 열면 YouTube 플레이어와 썸네일이 Google 서버에서 로드되며, `yt-dlp`는 사용자가 붙여 넣은 사이트에 접속합니다. 선택한 AI 제공사로 전송되는 프롬프트 외 외부 전송은 없으며, 기본 주소(Base URL·STT 주소) 변경 시 저장된 키는 자동 삭제됩니다. 전체 삭제는 `rm -rf ~/.subdrop`, 샘플 초기화는 `subdrop reset-demo --yes`, MCP 등록 해제는 `npx subdrop setup --uninstall`입니다(`-o` 출력 폴더는 직접 삭제).
