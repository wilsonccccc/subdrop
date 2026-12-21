import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
const packages = lock.packages || {};

// Collect ALL production runtime packages (non-dev) from package-lock.json
const runtimeRows = [];
for (const [key, meta] of Object.entries(packages)) {
  if (!key.startsWith('node_modules/')) continue;
  if (meta.dev) continue;
  const name = key.replace(/^node_modules\//, '');
  runtimeRows.push({
    name,
    version: meta.version || '-',
    license: meta.license || 'See package LICENSE',
    scope: 'runtime',
  });
}

// Browser-bundled frontend deps compiled into dist/assets/index-*.js (VERIFY_A4 Gate 6)
const bundledNames = ['react', 'react-dom', 'react-router-dom', 'react-router', 'scheduler', 'lucide-react'];
const bundledRows = bundledNames
  .filter((n) => packages[`node_modules/${n}`])
  .map((n) => {
    const meta = packages[`node_modules/${n}`];
    return {
      name: n,
      version: meta.version || '-',
      license: meta.license || 'MIT / ISC',
      scope: 'bundled in dist/',
    };
  });

runtimeRows.sort((a, b) => a.name.localeCompare(b.name));
const fmtRow = (r) => `| \`${r.name}\` | ${r.version} | ${r.license} | ${r.scope} |`;

const licCounts = {};
for (const r of [...runtimeRows, ...bundledRows]) {
  licCounts[r.license] = (licCounts[r.license] || 0) + 1;
}
const summaryLine = Object.entries(licCounts)
  .sort((a, b) => b[1] - a[1])
  .map(([k, v]) => `${k}: ${v}`)
  .join(', ');

const md = `# Third-Party Notices

Generated automatically from \`package-lock.json\` via \`npm run notices\`.

**License summary (${runtimeRows.length} production packages + ${bundledRows.length} browser-bundled packages):** ${summaryLine}.

## Browser-Bundled Packages (shipped inside \`dist/assets/index-*.js\`)

| Package | Version | License | Scope |
| --- | --- | --- | --- |
${bundledRows.map(fmtRow).join('\n')}

## Production Runtime Dependencies (all transitive packages)

| Package | Version | License | Scope |
| --- | --- | --- | --- |
${runtimeRows.map(fmtRow).join('\n')}

## Bundled Fonts & Icons (OFL-1.1 texts shipped alongside fonts in \`dist/assets/\`)

| Asset | License | Notes |
| --- | --- | --- |
| Pretendard Variable (\`pretendard-var.woff2\`) | SIL Open Font License 1.1 (OFL-1.1) | License text: \`OFL-Pretendard.txt\` |
| JetBrains Mono (\`jbm-700.woff2\`, \`jbm-800.woff2\`) | SIL Open Font License 1.1 (OFL-1.1) | License text: \`OFL-JetBrainsMono.txt\` |
| Lucide Icons (\`lucide-react\`) | ISC | Bundled into \`dist/assets/index-*.js\` |

## Original Artwork

- \`public/brand/duo/*.jpg\` (masked black cat & mint husky vinyl figures): original artwork by the author (AI-assisted), distributed with this repository under the MIT License (see \`NOTICE\`).

## External Tools (Installed Separately by User)

- **yt-dlp** (Unlicense) — invoked as an external subprocess, not bundled in the npm package.
- **FFmpeg / ffprobe** (LGPL / GPL depending on user build) — invoked as an external subprocess, not bundled in the npm package.
- **Whisper / mlx-whisper / faster-whisper / whisper.cpp** (MIT) — invoked optionally as an external subprocess.
- **Google Chrome / Chromium** — optional system browser for headless PDF and motion-mix MP4 export.

## Sample Media

- \`fixtures/seed_orbital/*\` and \`fixtures/sample_en.mp4\`: NASA public-domain footage (\`https://www.youtube.com/watch?v=IwZVXmQdX1E\`). No NASA insignia or endorsement is implied.
`;

fs.writeFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), md, 'utf8');
console.log(`[subdrop] Generated THIRD_PARTY_NOTICES.md (${runtimeRows.length} runtime + ${bundledRows.length} bundled)`);
