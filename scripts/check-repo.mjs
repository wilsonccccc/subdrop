import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'dist-demo', 'data', '.subdrop', 'proof'].includes(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// 1. Zero Hangul inside src/ outside src/i18n/
const hangulRe = /[\uac00-\ud7af]/;
for (const file of walk(path.join(ROOT, 'src'))) {
  if (!/\.(ts|tsx|css|js|jsx)$/.test(file)) continue;
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel.startsWith('src/i18n/')) continue;
  const text = fs.readFileSync(file, 'utf8');
  if (hangulRe.test(text)) {
    errors.push(`Hard-coded Hangul outside src/i18n/: ${rel}`);
  }
}

// 2. Zero forbidden legacy/content/path strings across source & docs
const forbidden = [
  { name: 'personal path (/Users/)', re: /\/Users\// },
  { name: 'private tmp path', re: /\/private\/tmp\// },
  { name: 'panda reference', re: /\bpanda(3d)?\b/i },
  { name: 'crypto/bitcoin text', re: /\b(bitcoin|비트코인|crypto\s+exchange|blockchain)\b/i },
  { name: 'water-drop mascot', re: /드롭이|DropiMascot/i },
  { name: 'external font CDN', re: /fonts\.googleapis\.com|cdn\.jsdelivr\.net/i },
  { name: 'old magic-link auth', re: /DEV_SHOW_MAGIC_LINK|demo@subdrop\.dev/i },
  { name: 'forbidden test video IDs in tracked docs', re: /KJNuwtFXeQI|GHyH31hzeOA|Stur8t-9g7c/ },
];

for (const file of walk(ROOT)) {
  if (!/\.(mjs|js|ts|tsx|py|md|json|yml|yaml|html|css|cff)$/.test(file)) continue;
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel === 'scripts/check-repo.mjs' || rel === 'package-lock.json' || rel.startsWith('fixtures/')) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const rule of forbidden) {
    if (rule.re.test(text)) {
      errors.push(`Forbidden pattern (${rule.name}) in ${rel}`);
    }
  }
}

// 3. Relative markdown link check
const mdLinkRe = /\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)/g;
const mdFiles = walk(ROOT).filter((f) => f.endsWith('.md'));
for (const file of mdFiles) {
  const text = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = mdLinkRe.exec(text))) {
    const target = m[1];
    if (/^(https?:|mailto:|data:)/i.test(target)) continue;
    const resolved = path.resolve(path.dirname(file), target);
    if (!fs.existsSync(resolved)) {
      errors.push(`Broken markdown link in ${path.relative(ROOT, file)}: ${target}`);
    }
  }
}

// 4. Verify server.json version matches package.json version
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const srvJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'server.json'), 'utf8'));
if (srvJson.version !== pkg.version) {
  errors.push(`Version mismatch: package.json=${pkg.version} vs server.json=${srvJson.version}`);
}

// 5. Verify no duplicate README files (README.md = Korean main, README.en.md = English)
for (const bad of ['README-EN.md', 'README.ko.md', 'README-KO.md']) {
  if (fs.existsSync(path.join(ROOT, bad))) errors.push(`Duplicate README file present: ${bad}`);
}

if (errors.length) {
  console.error('[subdrop] check-repo FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}
console.log(`[subdrop] check-repo PASS (${mdFiles.length} markdown docs, zero violations)`);
