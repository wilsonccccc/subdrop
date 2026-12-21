# 사용법 안내

[English](usage.md) | [한국어](usage.ko.md)

## 빠른 시작

```bash
npx subdrop
```

실행하면 `http://127.0.0.1:8830`에서 NASA 공공저작물 샘플이 바로 열린 학습 화면으로 시작해요.

## CLI 명령

- `subdrop` — 로컬 서버 실행 (`HOST=127.0.0.1`, `PORT=8830`).
- `subdrop <url|file> -o ./out` — 헤드리스로 SRT, VTT, `study.md`, `studydoc.json` 생성.
- `subdrop doctor --lang ko|en` — Node.js, ffmpeg, yt-dlp, Whisper, AI 연결, Chrome, 디스크 점검.
- `subdrop setup --dry-run` — 파일을 건드리지 않고 MCP 등록 변경 사항만 미리보기.
- `subdrop setup` — Claude Desktop / Code / Cursor / Codex에 MCP 자동 등록 (기존 설정 백업 후 반영).
- `subdrop reset-demo --yes` — 내 영상·노트는 그대로 두고 NASA 샘플만 초기화.
- `subdrop mcp` — stdio MCP 서버 실행.

## 모션그래픽 믹스

영상의 **모션 믹스** 탭에서 **장면 자동 만들기** 또는 타임라인 편집기로 텍스트·숫자·템플릿·시간을 수정하고 `16:9` / `9:16` 미리보기를 확인한 뒤 MP4로 내보낼 수 있어요(내 영상·허락받은/CC 영상에서만 내보내기 활성).

## 데이터 저장 위치

모든 데이터는 `~/.subdrop/` (`0700`)에 저장돼요: `subdrop.sqlite`, `token` (`0600`), `ai-config.json` (`0600`), `jobs/`, `uploads/`.
