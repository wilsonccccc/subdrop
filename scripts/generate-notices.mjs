import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const lock = fs.existsSync(path.join(ROOT, 'package-lock.json'))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'))
  : { packages: {} };

const deps = Object.keys(pkg.dependencies || {}).sort();
const rows = deps.map((name) => {
  const entry = lock.packages?.[`node_modules/${name}`] || {};
  return `| \`${name}\` | ${entry.version || pkg.dependencies[name]} | ${entry.license || 'See package LICENSE'} | runtime |`;
});

const devDeps = ['react', 'react-dom', 'react-router-dom', 'lucide-react', 'vite', 'tailwindcss', 'typescript'];
const devRows = devDeps.map((name) => {
  const entry = lock.packages?.[`node_modules/${name}`] || {};
  return `| \`${name}\` | ${entry.version || pkg.devDependencies?.[name] || '-'} | ${entry.license || 'MIT / ISC'} | build-only |`;
});

const md = `# Third-Party Notices

Generated automatically from \`package.json\` and \`package-lock.json\` via \`npm run notices\`.

## npm Dependencies

| Package | Version | License | Scope |
| --- | --- | --- | --- |
${rows.join('\n')}
${devRows.join('\n')}

## Bundled Fonts & Icons

| Asset | License | Notes |
| --- | --- | --- |
| Pretendard Variable (\`public/assets/pretendard-var.woff2\`) | SIL Open Font License 1.1 (OFL-1.1) | Self-hosted Korean/Latin UI font |
| JetBrains Mono (\`public/assets/jbm-700.woff2\`, \`jbm-800.woff2\`) | SIL Open Font License 1.1 (OFL-1.1) | Self-hosted monospace timecodes and counters |
| Lucide Icons (\`lucide-react\`) | ISC | UI icons (bundled at build time) |

## Original Artwork

- \`public/brand/duo/*.jpg\` (masked black cat & mint husky vinyl figures): original artwork by the author (AI-assisted), distributed with this repository under the MIT License (see \`NOTICE\`).

## External Tools (Installed Separately by User)

- **yt-dlp** (Unlicense) — invoked as an external subprocess, not bundled in the npm package.
- **FFmpeg / ffprobe** (LGPL / GPL depending on user build) — invoked as an external subprocess, not bundled in the npm package. Note: when building the Docker image from \`Dockerfile\`, Debian's system \`ffmpeg\` package is installed from distro repositories.
- **Whisper / mlx-whisper / faster-whisper / whisper.cpp** (MIT) — invoked optionally as an external subprocess.
- **Google Chrome / Chromium** — optional system browser for headless PDF and motion-mix MP4 export.

## Sample Media

- \`fixtures/seed_orbital/*\` and local sample clip: NASA public-domain footage (\`https://www.youtube.com/watch?v=IwZVXmQdX1E\`). No NASA insignia or endorsement is implied.
`;

fs.writeFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), md, 'utf8');
console.log('[subdrop] Generated THIRD_PARTY_NOTICES.md');
