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

## 개발자 원산지 증명 (DCO)

모든 커밋에는 DCO 서명(`git commit -s`)을 포함해 주세요:

```text
Signed-off-by: Your Name <your-noreply-or-email>
```

- UI 문구는 모두 `src/i18n/locales/{en,ko}.ts` 안에 넣어 주세요.
- 외부 폰트 CDN, 개인 경로, 저작권이 있는 영상 샘플은 넣지 말아 주세요.
- `.subdrop/`, `data/`, `.env`, 큰 MP4 파일은 커밋하지 마세요.
