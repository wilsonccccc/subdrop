# 기여 안내

[English](CONTRIBUTING.md) | [한국어](CONTRIBUTING.ko.md)

## 개발 환경

```bash
npm ci
npm run build && npm run build:packages
npm run dev
```

## PR 전 점검

```bash
npm run preflight
```

- UI 문구는 모두 `src/i18n/locales/{en,ko}.ts` 안에 넣어 주세요.
- 외부 폰트 CDN, 개인 경로, 저작권이 있는 영상 샘플은 넣지 말아 주세요.
- `.subdrop/`, `data/`, `.env`, 큰 MP4 파일은 커밋하지 마세요.
