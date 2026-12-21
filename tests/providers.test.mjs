import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const _TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-test-prov-'));
process.env.SUBDROP_DATA_DIR = _TEST_DATA_DIR;
after(() => { try { fs.rmSync(_TEST_DATA_DIR, { recursive: true, force: true }); } catch {} });
import { anthropicAdapter } from '../server/engine/providers/anthropic.mjs';
import { geminiAdapter } from '../server/engine/providers/gemini.mjs';
import { ollamaAdapter } from '../server/engine/providers/ollama.mjs';
import { openaiCompatibleAdapter } from '../server/engine/providers/openai-compatible.mjs';
import { openaiAdapter } from '../server/engine/providers/openai.mjs';

test('Provider adapters contract test (Gemini uses x-goog-api-key header, never ?key= query)', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url.includes('/v1/messages')) res.end(JSON.stringify({ content: [{ text: 'OK-anth' }] }));
      else if (req.url.includes('/chat/completions')) res.end(JSON.stringify({ choices: [{ message: { content: 'OK-oai' } }] }));
      else if (req.url.includes(':generateContent')) res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK-gem' }] } }] }));
      else if (req.url.includes('/api/chat')) res.end(JSON.stringify({ message: { content: 'OK-oll' } }));
      else res.end(JSON.stringify({ models: [{ name: 'qwen2.5:14b' }] }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal(await anthropicAdapter.generate({ prompt: 'hi', apiKey: 'test-a', baseUrl: base }), 'OK-anth');
    assert.equal(await openaiAdapter.generate({ prompt: 'hi', apiKey: 'test-o', baseUrl: `${base}/v1` }), 'OK-oai');
    assert.equal(await geminiAdapter.generate({ prompt: 'hi', apiKey: 'test-g', baseUrl: base }), 'OK-gem');
    assert.equal(await ollamaAdapter.generate({ prompt: 'hi', baseUrl: base }), 'OK-oll');
    assert.equal(await openaiCompatibleAdapter.generate({ prompt: 'hi', baseUrl: `${base}/v1` }), 'OK-oai');

    const gemReq = seen.find((r) => r.url.includes(':generateContent'));
    assert.ok(gemReq, 'gemini request recorded');
    assert.equal(gemReq.headers['x-goog-api-key'], 'test-g');
    assert.ok(!gemReq.url.includes('key='), 'Gemini API key must never appear in query string');
  } finally {
    srv.close();
  }
});
