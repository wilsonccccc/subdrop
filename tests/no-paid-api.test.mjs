import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.name === 'node_modules') return [];
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p) : [p];
});

test('shipped code never calls a paid AI API, reads an AI key, or reads browser cookies', () => {
  const banned = /api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|openrouter\.ai|(OPENAI|ANTHROPIC|GEMINI|GOOGLE)_[A-Z_]*API_KEY|cookies-from-browser/;
  const files = ['server', 'src', 'bin', 'packages', 'plugins', 'dist'].flatMap((d) => walk(path.join(root, d)))
    .filter((f) => /\.(mjs|js|ts|tsx|py|json|html)$/.test(f))
    .concat(path.join(root, '.env.example'));
  const hits = files.filter((f) => banned.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
  assert.deepEqual(hits, []);
});
