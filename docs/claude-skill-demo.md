# Real `claude -p` R9 MCP Round-Trip Log

Recorded locally on **NASA public-domain footage** (`https://www.youtube.com/watch?v=IwZVXmQdX1E`) using the **R9 kordoc-style MCP server** (zero AI inside `subdrop`).

- **Elapsed:** `20.2 s` (`claude -p --model sonnet`)
- **Result verified on disk:** `26/26` cues translated back via `save_translation`, `2028` preserved, `summary_ko.json` + `outline.txt` saved via `save_summary`.

## Prompt

```text
Using the subdrop MCP tools on project "nasa-raw":
1. Call list_library and get_transcript (projectId: "nasa-raw", format: "json").
2. Translate ALL 26 cues naturally into Korean and call save_translation (projectId: "nasa-raw", targetLang: "ko", items: [...]). Preserve "2028" and proper company names.
3. Call save_summary (projectId: "nasa-raw", uiLang: "ko", threeLines, keyPoints, chapters, quotes, actionItems) grounded strictly in the transcript timestamps.
4. Reply with a concise summary of what you saved, including the exact coveragePct returned by save_translation and when Phase 1 ends.
```

## Claude Output

`nasa-raw`의 번역과 요약을 모두 저장했습니다.

- **번역:** 26개 큐를 한국어로 번역해 저장했습니다. `save_translation`이 돌려준 `coveragePct`는 **100**입니다(적용 26/26, 누락 없음). "2028"과 회사명(블루 오리진, 애스트롤랩, 루나 아웃포스트, 애스트로보틱, 파이어플라이, 인튜이티브 머신스)은 그대로 살렸습니다.
- **요약:** 한국어(`uiLang: ko`)로 저장했습니다. 세 줄 요약 3개, 핵심 포인트 6개, 챕터 4개, 인용구 2개, 실행 항목 2개입니다. 모두 트랜스크립트 타임스탬프를 근거로 했습니다.
- **Phase 1 종료 시점:** **2028년**입니다. 25.78~36.36초 구간에서 "지금부터 2028년까지"라고 말합니다.

라이브러리에는 같은 영상의 `nasa-moon-base`도 있습니다. 이미 100% 번역된 상태라 손대지 않았습니다.
