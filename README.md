# subdrop

<img width="100%" alt="subdrop 공부 일기 표지: 복면 고양이와 허스키 듀오" src="docs/diary/cover.png">

**영어로만 된 영상, 전부 한국어로 만들어버리겠다.**

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-woocheol33-subdrop-41663177/badge.svg)](https://www.tensorblock.co/mcp/servers/github-woocheol33-subdrop-41663177)

[![GitHub stars](https://img.shields.io/github/stars/woocheol33/subdrop?style=social)](https://github.com/woocheol33/subdrop/stargazers) [![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE) [![subdrop on Glama](https://glama.ai/mcp/servers/woocheol33/subdrop/badges/score.svg)](https://glama.ai/mcp/servers/woocheol33/subdrop)

*AI 전문가들은 영어로만 떠들고, 저는 한국어로 듣고 싶어서 만들었습니다. — UCHAL*

링크 하나 던지면, 내 Claude(또는 GPT)가 한 줄도 안 빼고 한국어 자막을 달아 줍니다.
문장을 누르면 바로 그 장면으로 이동하는, 내 컴퓨터 전용 공부 도구예요.

[English](README.en.md) · [사용법](docs/usage.ko.md) · [변경 이력](CHANGELOG.md) · [권리 안내](docs/LEGAL.md)

![실제 CC BY AI 연구자 인터뷰에 한국어·영어 두 줄 자막을 달아 재생한 subdrop 화면](docs/readme-hero.gif)
<sub>영상: 「Ex-OpenAI Researcher: Superhuman AI is 0–4 Years Away」 — Palisade Research, CC BY (YouTube). 원본에 subdrop 자막 화면을 덧입혀 편집했습니다. 영상 출연자·채널은 이 도구와 관계가 없으며 추천·보증하지 않았습니다.</sub>

- 🎤 **15분짜리 영어 연설, 188줄 중 188줄 번역. 빠진 줄 0.** *(Claude로 약 80초)*
- 🧠 **앱 안에 AI 0개. 머리는 내 Claude(또는 GPT)가 씁니다.**
- 🏠 **전부 내 컴퓨터에서. API 키 저장 0.**

### 설치는 한 줄

```bash
npx -y github:woocheol33/subdrop setup
```

끝. 이제 Claude에게 유튜브 링크를 주고 **"한국어 자막 달아줘"** 라고만 하세요.

마음에 들었다면 ⭐ 하나만 던져 주세요. 그게 제일 큰 힘이에요.

---

## 이럴 때 꺼내 쓰세요

- 🔥 **AI 업계 인터뷰가 막 올라왔는데 영어뿐일 때.** 누가 한국어로 정리해 주길 기다리면 이미 지난 얘기가 됩니다. 올라온 날 바로 한국어로 봅니다.
- 🎙 **1시간짜리 해외 팟캐스트·컨퍼런스 발표.** 듣다 놓친 문장은 누르면 그 장면으로 되감깁니다.
- 📝 **보고서·발표에 인용할 문장이 필요할 때.** 원문과 번역이 한 줄씩 붙어 있어서 그대로 확인하고 가져다 씁니다.
- 🧠 **영어 공부까지 덤으로.** 두 줄 자막으로 보고, 형광펜·메모·복습 카드로 남깁니다.

### 유튜브 자동 번역이랑 뭐가 달라요?

- **자동 번역:** 문장 중간에서 끊기고, 앞뒤 맥락 없이 한 조각씩 기계 번역 → 전문 용어가 엉망이 됩니다.
- **subdrop:** 내 Claude가 **영상 전체를 읽고 문맥에 맞게** 번역 → "chain of thought"는 "사고 과정(chain of thought)"처럼 용어를 살립니다. 빠진 줄이 있으면 저장할 때 바로 잡아냅니다.
- **게다가:** 추가 요금 0원. 이미 쓰는 Claude·GPT 구독 그대로, 내 컴퓨터에서만 돌아갑니다.

---

## 기능 둘러보기

> 클릭 없이 쭉 내려 보세요. 전부 실제 화면입니다.

<img width="100%" alt="기능 1: 영상 밑에 두 줄 자막, 문장 누르면 그 장면으로 이동" src="docs/diary/f1.png">

<img width="100%" alt="기능 2: 크게 보기 영화관 모드" src="docs/diary/f2.png">

<img width="100%" alt="기능 3: 3줄 요약과 근거 보기" src="docs/diary/f3.png">

<img width="100%" alt="기능 4: 형광펜과 메모, Markdown·PDF·Anki 내보내기" src="docs/diary/f4.png">

<img width="100%" alt="기능 5: 번역만 또는 원문만 읽기" src="docs/diary/f5.png">

<img width="100%" alt="기능 6: 내 영상 서재와 검색" src="docs/diary/f6.png">

<img width="100%" alt="기능 7: 휴대폰 화면" src="docs/diary/f7.png">

<img width="100%" alt="기능 8: Claude 연결 상태 점검" src="docs/diary/f8.png">

---

## 목차

- [이럴 때 꺼내 쓰세요](#이럴-때-꺼내-쓰세요)
- [기능 둘러보기](#기능-둘러보기)
- [빠른 시작](#빠른-시작)
- [설치 · 연결](#설치--연결)
- [다른 나라 사용자](#다른-나라-사용자)
- [더 있는 기능](#더-있는-기능)
- [검증 결과](#검증-결과)
- [자주 묻는 질문](#자주-묻는-질문)
- [개인용 · 법적 안내](#개인용--법적-안내)
- [만든 사람](#만든-사람)

---

## 빠른 시작

1. 아래 [설치 · 연결](#설치--연결)로 **`subdrop`을 설치하고 내 Claude나 GPT(Codex)를 연결**합니다.
2. 아래처럼 한 마디만 보냅니다 *(macOS zsh에서는 `?` 오류 방지를 위해 주소를 따옴표로 감싸 주세요)*.

```text
이 영상 한국어 자막으로 번역해줘: 'https://www.youtube.com/watch?v=4dbeEN12S-U'
```

3. `npx -y github:woocheol33/subdrop open`(소스 실행 시 `npm start`)을 열면 영상 아래 두 줄 자막으로 바로 공부할 수 있어요.

> 브라우저 없이 자막 파일만 뽑기: `npx -y github:woocheol33/subdrop get 'https://www.youtube.com/watch?v=IwZVXmQdX1E' -o ./out`


---

## 설치 · 연결

준비물: **Node.js `22.13+`**, **`ffmpeg`**, **`yt-dlp`**, 본인 계정의 **Claude 또는 GPT(Codex)**.

```bash
# macOS 한 줄 설치
brew install ffmpeg yt-dlp

# (권장) 음성 인식: 유튜브가 자막을 막을 때 자동으로 대신 받아 적어요
pip3 install mlx-whisper   # Apple Silicon Mac

# 실행 (깃허브에서 바로 받아 실행)
npx -y github:woocheol33/subdrop open

# 환경 점검
npx -y github:woocheol33/subdrop doctor --lang ko
```

### 내 Claude나 GPT(Codex)를 연결

`--dry-run` 미리보기, `--uninstall` 언제든 해제 가능.

| 클라이언트 | 명령어 |
| --- | --- |
| **Claude Desktop** | `npx -y github:woocheol33/subdrop setup` |
| **Claude Code** | `npx -y github:woocheol33/subdrop setup --client claude-code` |
| **Codex (GPT)** | `npx -y github:woocheol33/subdrop setup --client codex` |
| **Cursor** | `npx -y github:woocheol33/subdrop setup --client cursor` |

- Claude Code 플러그인: `claude plugin marketplace add woocheol33/subdrop` → `claude plugin install subdrop@subdrop`
- MCP 서버 직접 실행: `npx -y github:woocheol33/subdrop mcp`

---

## 다른 나라 사용자

UI 메뉴는 한국어·영어(브라우저 자동 선택, 기본 영어)이며, **번역 자막은 일본어·스페인어·중국어·프랑스어·독일어·베트남어·아랍어·히브리어(RTL) 등 어떤 언어도 됩니다.**

설치 → Claude/GPT 연결 → 한 마디면 끝:

```text
translate this video into <language>: 'https://www.youtube.com/watch?v=4dbeEN12S-U'
```

영문 페이지: [README.en.md](README.en.md)

---

## 더 있는 기능

- **누락 자동 검사:** 번역을 저장할 때 줄 번호와 개수를 확인해서, 빠진 줄이 있으면 바로 잡아냅니다.
- **그 밖에:** 복습 카드, 로컬 쉐도잉(녹음은 비교 직후 삭제), `SRT`/`VTT`/`ASS` 자막 파일, 재생목록, Chrome/Edge 확장([`packages/extension`](packages/extension/README.md)), 자막 MP4/MP3(내 영상·허락받은 영상·CC 영상만).

### 추가 기능: 모션 설명 영상 (선택)

내장 모션 엔진은 없어요. 내 영상이나 CC·공공저작물 영상으로 짧은 설명 영상을 만들고 싶다면 내 Claude에게 [`docs/motion-guideline.md`](docs/motion-guideline.md)를 따라 달라고 하면 됩니다.

![실제 claude CLI가 가이드라인을 따라 만든 NASA 공공저작물 모션 설명 영상 전후 비교](docs/motion-explainer-example.gif)
<sub>NASA 공공저작물 영상(`https://www.youtube.com/watch?v=IwZVXmQdX1E`). 결과물은 각자 컴퓨터에서 만들어집니다.</sub>

---

## 검증 결과

| 테스트 | 결과 | 비고 |
| --- | --- | --- |
| 깃허브 설치 → Claude 연결 → 11분 AI 인터뷰 | **`182/182`줄** | 유튜브 자막이 막혀도 Whisper로 자동 전환, 약 **`190초`** |
| 15분 영어 연설 (텍스트 기록) | **`188/188`줄**, 누락 `0` | Claude Sonnet 약 **`80초`** |
| NASA 다국어 (`ko`/`ja`/`es`) | 모두 **`26/26` (`100%`)** | `20.2초` · `19.1초` · `18.0초` |
| 첫 실행 속도 (`bench.mjs`) | **`151 ms`** | Apple M5 Pro |
| 로컬 Whisper (`mlx-whisper`*) | STT **`39.6초`** | NASA `01:07`, 자막 없을 때만 사용 |
| 라이브 쉐도잉 | **`100%` (`11/11` 단어)** | 비교 직후 녹음 삭제 |
| Docker (Linux CPU, 앱 전용) | *미측정* | 작성 Mac `docker` 미설치; MP4/PDF·CLI 미포함 |

*<sub>실제 `claude -p` 로그: [docs/claude-skill-demo.md](docs/claude-skill-demo.md). macOS에서 `HOME` 변경 시 `WHISPER_PYTHON=/usr/bin/python3`.</sub>*

---

## 자주 묻는 질문

**Q. Claude 없이도 되나요?**
A. 영어 자막까지는 뽑아 드려요. 번역은 머리가 필요해서요. 본인 계정의 Claude나 GPT(Codex)를 연결하면 됩니다.

**Q. 이거 돈 내야 하나요?**
A. `subdrop`은 공짜(MIT)예요. API 키도 안 받고요. 원래 쓰시던 Claude나 ChatGPT(Codex) 구독 그대로 쓰시면 됩니다. *(`claude` CLI에서 `"Invalid API key"`가 뜨면 `unset ANTHROPIC_API_KEY` 한 번만 쳐 주세요.)*

**Q. 친구들이랑 서버로 같이 써도 되나요?**
A. 안 돼요. 내 컴퓨터에서 혼자 공부하는 개인용 도구예요. 공개 서비스 운영이나 영상·자막 재배포는 하지 말아 주세요.

**Q. 영상 저작권은 괜찮은가요?**
A. 붙여 넣는 링크와 파일 권리는 본인 책임이에요. 개인 공부용은 미리보기 전용이고, 자막 MP4·MP3 내보내기는 내 영상이나 허락/CC/공공저작물에서만 열립니다(`403` 서버 잠금).

**Q. 왜 Node 22.13+ 인가요?**
A. 별도 빌드 없이 내장 `node:sqlite`를 쓰려고요.

---

## 개인용 · 법적 안내

> **개인 학습 전용 안내:** `subdrop`은 내 컴퓨터에서 혼자 공부하기 위한 개인용 로컬 도구입니다. 공개 서비스 운영, 영상·자막 재배포, 대량·상업적 용도로는 사용하지 마세요. *(소스 코드는 MIT 라이선스이며, 이 문구는 라이선스 변경이 아니라 콘텐츠 권리 안내입니다. 호스팅·공개 데모 서비스는 없습니다.)*

- **로컬 보호:** `127.0.0.1` 전용, 설치별 토큰(`~/.subdrop/token`, `0600`), 회원가입·텔레메트리·API 키 저장 없음. 완전 삭제: `rm -rf ~/.subdrop` 및 `npx -y github:woocheol33/subdrop setup --uninstall`.
- **외부 접속:** `subdrop`은 AI 서버로 데이터를 보내지 않습니다. 내 Claude/GPT에 요청한 자막만 해당 클라이언트가 전송하며, 학습 화면을 열면 YouTube 플레이어와 썸네일이 Google 서버에서 로드됩니다. `yt-dlp`는 붙여 넣은 사이트에 접속합니다.
- **비제휴 · 면책:** YouTube/Google, Anthropic, OpenAI, NASA와 제휴·후원 관계가 없으며 보증 없이 **있는 그대로(AS IS)** 제공됩니다(법률 자문 아님). 히어로 GIF·기능 화면·데모 영상은 CC BY 영상(`Palisade Research`, `4dbeEN12S-U`)에 자막 화면을 덧입혀 출처 표기와 함께 사용하며, 출연자·채널은 이 도구를 추천·보증하지 않았습니다. 내장 오프라인 샘플은 NASA 공공저작물입니다. 자세한 내용은 [docs/LEGAL.md](docs/LEGAL.md), [SECURITY.ko.md](SECURITY.ko.md).

---

<img width="100%" alt="오늘의 일기 끝. 별 하나 눌러 주세요" src="docs/diary/end.png">

## 만든 사람

**UCHAL (woocheol33)** · MIT License · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CONTRIBUTING.ko.md](CONTRIBUTING.ko.md)

[![Star History Chart](https://api.star-history.com/svg?repos=woocheol33/subdrop&type=Date)](https://star-history.com/#woocheol33/subdrop&Date)
