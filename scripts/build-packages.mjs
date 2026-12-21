import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tscBin = path.join(ROOT, 'node_modules', '.bin', 'tsc');

// 1. Build @subdrop/element from single source packages/element/src/subdrop-reader.ts
const elDist = path.join(ROOT, 'packages', 'element', 'dist');
fs.mkdirSync(elDist, { recursive: true });
execFileSync(tscBin, [
  path.join(ROOT, 'packages', 'element', 'src', 'subdrop-reader.ts'),
  '--outDir', elDist,
  '--module', 'ESNext',
  '--target', 'ES2022',
  '--moduleResolution', 'bundler',
  '--skipLibCheck',
  '--strict',
], { stdio: 'inherit' });

// Mirror identical compiled output to public/embed and plain-html example (zero drift!)
const elBuilt = path.join(elDist, 'subdrop-reader.js');
for (const dst of [
  path.join(ROOT, 'public', 'embed', 'subdrop-reader.js'),
  path.join(ROOT, 'examples', 'plain-html-embed', 'subdrop-reader.js'),
]) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(elBuilt, dst);
}

// 2. Build @subdrop/react
const reactDist = path.join(ROOT, 'packages', 'react', 'dist');
fs.mkdirSync(reactDist, { recursive: true });
execFileSync(tscBin, [
  path.join(ROOT, 'packages', 'react', 'src', 'index.ts'),
  '--outDir', reactDist,
  '--module', 'ESNext',
  '--target', 'ES2022',
  '--moduleResolution', 'bundler',
  '--skipLibCheck',
  '--strict',
], { stdio: 'inherit' });
const builtReactJs = path.join(reactDist, 'index.js');
const targetReactMjs = path.join(reactDist, 'index.mjs');
if (fs.existsSync(builtReactJs)) fs.renameSync(builtReactJs, targetReactMjs);

console.log('[subdrop] Built packages: @subdrop/core, @subdrop/element, @subdrop/react');
