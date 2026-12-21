# Contributing

[English](CONTRIBUTING.md) | [한국어](CONTRIBUTING.ko.md)

## Dev setup

```bash
npm ci
npm run build && npm run build:packages
npm run dev
```

## Checks before opening a PR

```bash
npm run preflight
```

## Developer Certificate of Origin (DCO)

Every commit must include a DCO sign-off (`git commit -s`):

```text
Signed-off-by: Your Name <your-noreply-or-email>
```

- Keep all UI strings inside `src/i18n/locales/{en,ko}.ts`.
- Do not add external font/CDN URLs, personal paths, or copyrighted media fixtures.
- Never commit `.subdrop/`, `data/`, `.env`, or large MP4 files.
