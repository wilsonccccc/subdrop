# Third-Party Notices

Generated automatically from `package.json` and `package-lock.json` via `npm run notices`.

## npm Dependencies

| Package | Version | License | Scope |
| --- | --- | --- | --- |
| `@modelcontextprotocol/sdk` | 1.32.3 | MIT | runtime |
| `express` | 5.3.0 | MIT | runtime |
| `multer` | 2.5.0 | MIT | runtime |
| `playwright-core` | 1.66.1 | Apache-2.0 | runtime |
| `react` | 19.3.1 | MIT | build-only |
| `react-dom` | 19.3.1 | MIT | build-only |
| `react-router-dom` | 7.18.8 | MIT | build-only |
| `lucide-react` | 0.511.0 | ISC | build-only |
| `vite` | 6.4.6 | MIT | build-only |
| `tailwindcss` | 4.3.5 | MIT | build-only |
| `typescript` | 5.9.3 | Apache-2.0 | build-only |

## Bundled Fonts & Icons

| Asset | License | Notes |
| --- | --- | --- |
| Pretendard Variable (`public/assets/pretendard-var.woff2`) | SIL Open Font License 1.1 (OFL-1.1) | Self-hosted Korean/Latin UI font |
| JetBrains Mono (`public/assets/jbm-700.woff2`, `jbm-800.woff2`) | SIL Open Font License 1.1 (OFL-1.1) | Self-hosted monospace timecodes and counters |
| Lucide Icons (`lucide-react`) | ISC | UI icons (bundled at build time) |

## Original Artwork

- `public/brand/duo/*.jpg` (masked black cat & mint husky vinyl figures): original artwork by the author (AI-assisted), distributed with this repository under the MIT License (see `NOTICE`).

## External Tools (Installed Separately by User)

- **yt-dlp** (Unlicense) — invoked as an external subprocess, not bundled in the npm package.
- **FFmpeg / ffprobe** (LGPL / GPL depending on user build) — invoked as an external subprocess, not bundled in the npm package. Note: when building the Docker image from `Dockerfile`, Debian's system `ffmpeg` package is installed from distro repositories.
- **Whisper / mlx-whisper / faster-whisper / whisper.cpp** (MIT) — invoked optionally as an external subprocess.
- **Google Chrome / Chromium** — optional system browser for headless PDF and motion-mix MP4 export.

## Sample Media

- `fixtures/seed_orbital/*` and local sample clip: NASA public-domain footage (`https://www.youtube.com/watch?v=IwZVXmQdX1E`). No NASA insignia or endorsement is implied.
