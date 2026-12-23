# Legal, Privacy & Rights Guide

> **Personal use only:** `subdrop` is a personal, local study tool. Use it on your own computer for your own study. Not for running a public service, redistributing videos/subtitles, or bulk/commercial use. *(The source code remains under the MIT license; this is a usage note about third-party content rights, not a license change. There is no hosted or public demo service.)*
>
> **Disclaimer (Not Legal Advice):** `subdrop` is open-source, local-first software provided **"AS IS"**, without warranty of any kind. Nothing in this repository constitutes legal advice. `subdrop` is **not affiliated with or endorsed by Anthropic, YouTube/Google, NASA, or any third-party platform**; product names are used solely to describe compatibility.

## Local-First Model & User Responsibility
- `subdrop` is **not a hosted service**: there are no accounts, sign-ups, telemetry, analytics, API keys, or subdrop-operated servers. The core tool is deterministic (`yt-dlp`, local Whisper, cue-ID alignment validation, local player, SRT/VTT/ASS/burn-in exports). Translation, summaries, Q&A, quizzes, and optional motion explainers run through your own connected Claude via MCP.
- You are responsible for ensuring you have the right to download, transcribe, summarize, or remix any link or file you pass to `subdrop`, and for complying with the terms of service of the platforms and AI clients you connect to.
- Downloading media from external sites may be restricted by a platform's terms. `yt-dlp` and `ffmpeg` are external open-source tools installed and invoked separately by you — they are not bundled in the npm package.

## Rights Gate & Public Media
- **Default:** `personal_study` (in-app reading, saved summaries, personal notes, shadowing, and SM-2 review only). Caption burn-in MP4 export and audio extraction are locked server-side (`403`).
- **Your own videos (`own`) & Licensed / CC / Public domain (`licensed`):** caption burn-in MP4 and audio extraction are enabled with automatic source attribution and **zero `subdrop` watermark**.
- **No YouTube overlays or logos:** captions and study cards never overlay the YouTube iframe.
- **Third-party footage used:** the bundled sample clip is NASA footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`). README images, the hero GIF and the demo video show "Ex-OpenAI Researcher: Superhuman AI is 0–4 Years Away" by Palisade Research (`https://www.youtube.com/watch?v=4dbeEN12S-U`), published on YouTube under [CC BY](https://creativecommons.org/licenses/by/3.0/); subtitles and the subdrop interface were added. No endorsement by NASA, Palisade Research or the speaker is implied.

## Privacy & Local Storage
- **What is stored:** SQLite library database, project transcripts, saved translations/summaries/notes, and random session token (`0600`). No API keys are collected or stored.
- **Where it is stored:** `~/.subdrop/` (directory mode `0700`; override with `SUBDROP_DATA_DIR`).
- **What leaves your machine:** `subdrop` itself sends zero data to any AI vendor. If you connect Claude via MCP, whatever transcript cues you ask Claude to translate or summarize are sent by your Claude client. The study screen embeds the YouTube player and loads thumbnails from Google servers when opened; `yt-dlp` contacts the site you paste.
- **How to delete everything:** Stop `subdrop` and run `rm -rf ~/.subdrop` (or reset just the NASA sample with `subdrop reset-demo --yes`). Remove MCP entries (`~/.claude.json`, etc.) with `npx -y github:woocheol33/subdrop setup --uninstall`, and delete any `-o` output folders you created manually.

## Security Safeguards & Rights Reports
- No DRM circumvention. subdrop never reads browser cookies or logins.
- Report rights or content concerns via the GitHub `Rights or content report` issue template. Report security vulnerabilities privately via GitHub Security Advisories (`SECURITY.md`).

---

## 한국어 안내 (비법률 자문)

> **개인 학습 전용 안내:** `subdrop`은 내 컴퓨터에서 혼자 공부하기 위한 개인용 로컬 도구입니다. 공개 서비스 운영, 영상·자막 재배포, 대량·상업적 용도로는 사용하지 마세요. *(소스 코드는 MIT 라이선스이며, 본 문구는 라이선스 변경이 아니라 제3자 콘텐츠 권리에 대한 안내입니다. 호스팅/공개 데모 서비스는 운영하지 않습니다.)*
>
> **면책 고지:** `subdrop`은 어떠한 보증도 없이 **"있는 그대로(AS IS)"** 제공되는 오픈소스 로컬 도구이며, 본 문서는 법률 자문이 아닙니다. `subdrop`은 **Anthropic, YouTube/Google, NASA 및 어떠한 플랫폼과도 제휴·후원·보증 관계가 없으며**, 명칭은 호환성 설명 목적으로만 사용됩니다.

- **로컬 우선 및 사용자 책임:** 별도 서버·회원가입·텔레메트리·API 키 없이 내 컴퓨터에서 결정적으로 실행됩니다(`yt-dlp`, 로컬 Whisper, 큐 ID 검증, 로컬 플레이어, SRT/VTT/ASS/자막 입히기). 번역·요약·Q&A·퀴즈·모션 설명 영상은 사용자가 MCP로 연결한 자신의 Claude가 수행합니다. 입력한 링크·파일의 이용 권리와 각 플랫폼·클라이언트 약관 준수 책임은 사용자에게 있습니다.
- **외부 도구 고지:** `yt-dlp`, `ffmpeg`는 사용자가 별도로 설치·실행하는 외부 도구이며 npm 패키지에 번들되지 않습니다. 플랫폼 약관에 따라 내려받기가 제한될 수 있습니다.
- **권리 게이트 (기본: 개인 학습용):** `personal_study`는 앱 내 읽기·저장된 요약·노트·쉐도잉·복습만 지원하며 자막 입히기 MP4 내보내기와 오디오 추출은 서버에서 `403`으로 잠깁니다. 내 영상(`own`)·허락/CC/공공저작물(`licensed`)에서만 출처 자동 표기(워터마크 없음)와 함께 내보내기가 열립니다.
- **사용한 외부 영상:** 기본 샘플은 NASA 영상(`IwZVXmQdX1E`)입니다. README 그림·움직이는 화면·데모 영상에는 Palisade Research의 「Ex-OpenAI Researcher: Superhuman AI is 0–4 Years Away」(`4dbeEN12S-U`, YouTube [CC BY](https://creativecommons.org/licenses/by/3.0/))에 자막과 subdrop 화면을 더해 사용했습니다. NASA·Palisade Research·출연자가 이 도구를 보증한다는 뜻이 아닙니다. 앱은 YouTube 플레이어 위에 자막·카드를 덮거나 YouTube 로고를 쓰지 않습니다.
- **로그인 정보:** 브라우저 쿠키나 로그인 정보를 읽지 않습니다.
- **개인정보 및 삭제 방법:** 모든 데이터는 `~/.subdrop/`(`0700`), 세션 토큰은 권한 `0600`으로 저장되며 API 키는 수집·저장하지 않습니다. `subdrop` 자체는 외부 AI 서버로 데이터를 보내지 않으며, 사용자가 MCP로 Claude에 요청한 구간만 Claude 클라이언트가 처리합니다. 학습 화면을 열면 YouTube 플레이어와 썸네일이 Google 서버에서 로드되며, `yt-dlp`는 직접 붙여 넣은 사이트에 접속합니다. 전체 삭제는 `rm -rf ~/.subdrop`, 샘플 초기화는 `subdrop reset-demo --yes`, MCP 등록 해제는 `npx -y github:woocheol33/subdrop setup --uninstall`입니다(`-o` 출력 폴더는 직접 삭제).
