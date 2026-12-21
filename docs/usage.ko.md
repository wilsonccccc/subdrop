# 사용법 안내

[English](usage.md) | [한국어](usage.ko.md)

## 빠른 시작

```bash
# 로컬 학습 플레이어 열기 (http://127.0.0.1:8830)
npx -y github:woocheol33/subdrop open

# 또는 자막·대본 파일만 바로 추출
npx -y github:woocheol33/subdrop get '<링크-또는-파일>' -o ./out
```

실행하면 `http://127.0.0.1:8830`에서 NASA 공공저작물 샘플이 바로 열린 학습 화면으로 시작해요. `subdrop` 안에는 **AI SDK나 API 키가 전혀 없으며**, 번역·요약·Q&A·퀴즈·모션 설명 영상은 `npx -y github:woocheol33/subdrop setup`으로 내 Claude(MCP)를 연결해 사용합니다.

## CLI 명령

- `subdrop open` (`start` / `serve`) — 로컬 서버 실행 (`HOST=127.0.0.1`, `PORT=8830`).
- `subdrop get <링크|파일> -o ./out` — 자막/Whisper 대본을 SRT, VTT, ASS, `subs.json`, `study.md`, `studydoc.json`으로 결정적 추출.
- `subdrop doctor --lang ko|en` — Node.js, ffmpeg, yt-dlp, Whisper, Chrome, 디스크 및 선택 `claude` CLI 설치 상태 점검.
- `subdrop setup --dry-run` — 파일을 건드리지 않고 MCP 등록 변경 사항만 미리보기.
- `subdrop setup` — Claude Desktop / Code / Cursor / Codex에 MCP 자동 등록 (기존 설정 백업 후 반영; `--client`, `--scope project` 지원).
- `subdrop reset-demo --yes` — 내 영상·노트는 그대로 두고 NASA 샘플만 초기화.
- `subdrop mcp` — stdio MCP 서버 실행.

## 모션 설명 영상 (내 Claude와 함께)

`subdrop`에는 내장 모션그래픽 템플릿 엔진이 없습니다. [`docs/motion-guideline.md`](motion-guideline.md)(또는 `plugins/subdrop/skills/motion-explainer/SKILL.md`) 규칙에 따라 내 Claude가 `~/.subdrop/jobs/<id>/` 파일을 읽고 HTML/CSS 애니메이션을 직접 작성·렌더링·프레임 검수합니다.

## 데이터 저장 위치

모든 데이터는 `~/.subdrop/` (`0700`)에 저장돼요: `subdrop.sqlite`, `token` (`0600`), `jobs/`, `uploads/`.
