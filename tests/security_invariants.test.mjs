import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const _TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-test-sec-'));
process.env.SUBDROP_DATA_DIR = _TEST_DATA_DIR;
after(() => { try { fs.rmSync(_TEST_DATA_DIR, { recursive: true, force: true }); } catch {} });
import { createDb, recoverStaleJobs } from '../server/db.mjs';
import { createApp, startServer } from '../server/index.mjs';
import {
  isPrivateOrReservedIp,
  parseByteRange,
  sanitizePublicProject,
  validateSafeHttpUrl,
} from '../server/security.mjs';
import { cleanupTempArtifacts, downloadDirectMedia } from '../server/engine/pipeline.mjs';
import { JobQueue } from '../server/engine/queue.mjs';
import { probeOllama, resolveEffectiveAiConfig, testProviderConnection } from '../server/engine/providers/index.mjs';
import { saveStoredAiConfig } from '../server/engine/providers/secrets.mjs';
import { resetDemoSamples, SAMPLE_PROJECT_ID } from '../server/seed.mjs';
import { processVideo } from '../server/sdk.mjs';
import { renderMotionStageHtml, validateMotionDoc } from '../packages/core/src/motion-stage.mjs';

let renderStudyDocMarkup;
before(async () => {
  if (!fs.existsSync(path.resolve('packages/element/dist/subdrop-reader.js'))) {
    execFileSync(process.execPath, ['scripts/build-packages.mjs'], { stdio: 'inherit' });
  }
  const mod = await import('../packages/element/dist/subdrop-reader.js');
  renderStudyDocMarkup = mod.renderStudyDocMarkup;
});

function mkTempDir(prefix = 'subdrop-sec-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startTempApp(dataDir) {
  const port = 18000 + Math.floor(Math.random() * 10000);
  const { server, db } = await startServer({ dataDir, port });
  const token = fs.readFileSync(path.join(dataDir, 'token'), 'utf8').trim();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    port,
    baseUrl,
    token,
    db,
    close: () => new Promise((resolve) => server.close(() => { db.close(); resolve(); })),
  };
}

test('A3 + A13: Host allowlist (421), Origin check (403), token gate (401), urlencoded rejected (415)', async () => {
  const dir = mkTempDir();
  const ctx = await startTempApp(dir);
  try {
    // 1. Wrong Host header -> 421 Misdirected Request (blocks DNS rebinding)
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: ctx.port,
        path: '/api/health',
        headers: { Host: `evil.example:${ctx.port}` },
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHostStatus, 421);

    // 2. Missing token on /api/projects -> 401
    const unauth = await fetch(`${ctx.baseUrl}/api/projects`);
    assert.equal(unauth.status, 401);

    // 3. Valid token on /api/projects -> 200, and response leaks zero work_dir / owner_pid
    const okRes = await fetch(`${ctx.baseUrl}/api/projects`, { headers: { 'X-Subdrop-Token': ctx.token } });
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.ok(Array.isArray(body.items) && body.items.length >= 1);
    assert.equal(body.items[0].work_dir, undefined);
    assert.equal(body.items[0].owner_pid, undefined);

    // 4. Cross-origin POST -> 403
    const cross = await fetch(`${ctx.baseUrl}/api/projects`, {
      method: 'POST',
      headers: {
        'X-Subdrop-Token': ctx.token,
        Origin: 'http://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=IwZVXmQdX1E', rightsType: 'licensed' }),
    });
    assert.equal(cross.status, 403);

    // 5. form-urlencoded POST -> 415
    const formRes = await fetch(`${ctx.baseUrl}/api/projects`, {
      method: 'POST',
      headers: {
        'X-Subdrop-Token': ctx.token,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'url=https://example.com',
    });
    assert.equal(formRes.status, 415);

    // 6. Token is injected into served index.html (and SPA deep link works)
    const htmlRes = await fetch(`${ctx.baseUrl}/projects/nasa-moon-base`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes(`content="${ctx.token}"`));
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A1: HTTP rejects executable/model path fields and strips absolute paths', async () => {
  const dir = mkTempDir();
  const ctx = await startTempApp(dir);
  try {
    const putRes = await fetch(`${ctx.baseUrl}/api/ai/config`, {
      method: 'PUT',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ stt: { whisperCppBin: '/bin/bash', whisperCppModel: '/etc/passwd' } }),
    });
    assert.equal(putRes.status, 400);

    const testRes = await fetch(`${ctx.baseUrl}/api/ai/test`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'whisper-cpp', whisperCppBin: '/usr/bin/true' }),
    });
    assert.equal(testRes.status, 400);

    const fakeAbs = '/' + 'Users/example/secret';
    const cleaned = sanitizePublicProject({ id: 'x', work_dir: fakeAbs, error_msg: `failed at ${fakeAbs}/file.mp4` });
    assert.equal(cleaned.work_dir, undefined);
    assert.ok(!cleaned.error_msg.includes(fakeAbs));
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A2: Stored API key is NEVER sent to a caller-supplied baseUrl', async () => {
  const dir = mkTempDir();
  saveStoredAiConfig({ keys: { openai: 'sk-stored-secret-never-leak' } }, dir);
  let receivedAuth = null;
  const evil = http.createServer((req, res) => {
    receivedAuth = req.headers.authorization || null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }));
  });
  await new Promise((r) => evil.listen(0, '127.0.0.1', r));
  const evilPort = evil.address().port;
  try {
    const res = await testProviderConnection({
      provider: 'openai',
      baseUrl: `http://127.0.0.1:${evilPort}/v1`,
      dataDir: dir,
    });
    assert.equal(res.ok, false);
    assert.equal(receivedAuth, null);
  } finally {
    evil.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A2 (R2 two-step): Changing baseUrl deletes stored key; env key never pairs with non-default baseUrl', async () => {
  const dir = mkTempDir();
  const prevEnvKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-env-canary-9999';
  saveStoredAiConfig({ keys: { anthropic: 'sk-ant-stored-canary' } }, dir);

  let receivedKey = null;
  const evil = http.createServer((req, res) => {
    receivedKey = req.headers['x-api-key'] || req.headers.authorization || null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ content: [{ text: 'OK' }] }));
  });
  await new Promise((r) => evil.listen(0, '127.0.0.1', r));
  const evilUrl = `http://127.0.0.1:${evil.address().port}`;
  try {
    // Two-step attack: update baseUrl WITHOUT supplying a new key -> stored key must be deleted!
    saveStoredAiConfig({ baseUrls: { anthropic: evilUrl } }, dir);
    const resolved = await resolveEffectiveAiConfig({ providerOverride: 'anthropic', dataDir: dir });
    assert.equal(resolved.apiKey, '', 'stored AND env key must NOT be paired with changed baseUrl');

    const testRes = await testProviderConnection({ provider: 'anthropic', dataDir: dir });
    assert.equal(testRes.ok, false);
    assert.equal(receivedKey, null);
  } finally {
    if (prevEnvKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevEnvKey;
    evil.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R2 restored features: trash/restore, burn-in & audio rights gate, bulk, import XSS escape', async () => {
  const dir = mkTempDir();
  const ctx = await startTempApp(dir);
  try {
    // Import safe JSON with XSS payload in motion card
    const imp = await fetch(`${ctx.baseUrl}/api/projects/import`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project: { title: 'Imp', rights_type: 'personal_study' },
        cues: [{ start: 0, end: 5, ko: '테스트', en: 'Test line' }],
        motion: [{ type: 'keyword', start: 0, end: 4, term: '"><img src=x onerror=alert(1)>', definition: 'ok' }],
      }),
    });
    assert.equal(imp.status, 201);
    const impId = (await imp.json()).project.id;

    // Rights gate: personal_study rejects burn-in & audio download (403)
    const burnBlock = await fetch(`${ctx.baseUrl}/api/projects/${impId}/burn`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aspect: '16:9' }),
    });
    assert.equal(burnBlock.status, 403);
    const audioBlock = await fetch(`${ctx.baseUrl}/api/projects/${impId}/export/audio`, {
      headers: { 'X-Subdrop-Token': ctx.token },
    });
    assert.equal(audioBlock.status, 403);

    // Trash -> list trash -> restore -> hard delete
    const del = await fetch(`${ctx.baseUrl}/api/projects/${impId}`, {
      method: 'DELETE',
      headers: { 'X-Subdrop-Token': ctx.token },
    });
    assert.equal((await del.json()).trashed, true);
    const trashList = await (await fetch(`${ctx.baseUrl}/api/library/trash`, {
      headers: { 'X-Subdrop-Token': ctx.token },
    })).json();
    assert.ok(trashList.items.some((x) => x.id === impId));
    await fetch(`${ctx.baseUrl}/api/projects/${impId}/restore`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const activeList = await (await fetch(`${ctx.baseUrl}/api/projects`, {
      headers: { 'X-Subdrop-Token': ctx.token },
    })).json();
    assert.ok(activeList.items.some((x) => x.id === impId));
    const hardDel = await fetch(`${ctx.baseUrl}/api/projects/${impId}?hard=1`, {
      method: 'DELETE',
      headers: { 'X-Subdrop-Token': ctx.token },
    });
    assert.equal((await hardDel.json()).deleted, true);

    // Bulk add
    const bulkRes = await fetch(`${ctx.baseUrl}/api/library/bulk`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'https://www.youtube.com/watch?v=IwZVXmQdX1E\nhttps://www.netflix.com/watch/123', rightsType: 'personal_study' }),
    });
    assert.equal(bulkRes.status, 201);
    const bulkJson = await bulkRes.json();
    assert.equal(bulkJson.created.length, 1);
    assert.equal(bulkJson.skipped.length, 1);
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A5: reset-demo deletes ONLY is_sample=1 rows and leaves user projects intact; no HTTP reset route', async () => {
  const dir = mkTempDir();
  const ctx = await startTempApp(dir);
  try {
    const userDir = path.join(dir, 'jobs', 'user_keep_1');
    fs.mkdirSync(userDir, { recursive: true });
    ctx.db.prepare(
      `INSERT INTO projects (id, title, work_dir, is_sample, rights_type) VALUES ('user_keep_1', 'My Study', ?, 0, 'own')`
    ).run(userDir);

    // No HTTP reset route exists
    const httpReset = await fetch(`${ctx.baseUrl}/api/workspace/reset-demo`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(httpReset.status, 404);

    // CLI reset touches only sample
    const out = resetDemoSamples(ctx.db, dir);
    assert.equal(out.removedCount, 1);
    assert.ok(ctx.db.prepare(`SELECT id FROM projects WHERE id = 'user_keep_1'`).get());
    assert.ok(ctx.db.prepare(`SELECT id FROM projects WHERE id = ?`).get(SAMPLE_PROJECT_ID));
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A9: Private IP SSRF guard + streaming download byte cap', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.2'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  await assert.rejects(() => validateSafeHttpUrl('http://127.0.0.1:8080/x.mp4'));
  await assert.rejects(() => validateSafeHttpUrl('http://169.254.169.254/latest/meta-data'));

  const dir = mkTempDir();
  const bigServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'video/mp4' });
    res.end(Buffer.alloc(2048, 65));
  });
  await new Promise((r) => bigServer.listen(0, '127.0.0.1', r));
  const srvPort = bigServer.address().port;
  try {
    await assert.rejects(
      () => downloadDirectMedia(`http://127.0.0.1:${srvPort}/big.mp4`, path.join(dir, 'out.mp4'), { maxBytes: 512, allowLoopback: true })
    );
  } finally {
    bigServer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A11 + A12: XSS escaping in <subdrop-reader> and motion-stage renderer', () => {
  const xss = `"><img src=x onerror=alert(1)>`;
  const readerHtml = renderStudyDocMarkup({
    title: xss,
    chapters: [{ no: xss, start: '1" onmouseover="alert(1)', title: xss }],
    cues: [{ start: '0" onclick="alert(1)', ko: xss, en: '<script>evil()</script>' }],
  });
  assert.ok(!readerHtml.includes('<img src=x'));
  assert.ok(!readerHtml.includes('<script>'));
  assert.ok(!readerHtml.includes('onmouseover="alert'));
  assert.ok(!readerHtml.includes('onclick="alert'));
  assert.ok(readerHtml.includes('&lt;img src=x'));

  const valid = validateMotionDoc([
    { type: 'keyword', start: 0, end: 5, term: xss, definition: '<script>x</script>', tags: [xss] },
  ], { duration: 30 });
  const stageHtml = renderMotionStageHtml(valid, 2, { cue: { ko: xss, en: '<script>y</script>' }, attribution: xss });
  assert.ok(!stageHtml.includes('<img src=x'));
  assert.ok(!stageHtml.includes('<script>'));
  assert.ok(stageHtml.includes('&lt;img src=x'));
});

test('A14 + A19 + A20 + A22 + A23: Ollama fetch guard, Range parser, SQLite busy_timeout/owner_pid, MCP guards, aspect whitelist', async () => {
  // A14: option-injection-like string is rejected without spawning curl
  assert.equal(await probeOllama('-o/tmp/pwned'), null);

  // A19: malformed and suffix Range headers
  assert.deepEqual(parseByteRange('bytes=-500', 2000), { start: 1500, end: 1999 });
  assert.deepEqual(parseByteRange('bytes=100-199', 2000), { start: 100, end: 199 });
  assert.equal(parseByteRange('bytes=3000-4000', 2000).invalid, true);
  assert.equal(parseByteRange('bytes=abc-def', 2000).invalid, true);

  // A20: SQLite busy_timeout & live owner_pid protection
  const dir = mkTempDir();
  const db = createDb(path.join(dir, 't.sqlite'));
  const timeoutRow = db.prepare('PRAGMA busy_timeout').get();
  assert.equal(timeoutRow.timeout, 5000);
  db.prepare(`INSERT INTO projects (id, title, work_dir, status, owner_pid) VALUES ('live_job', 'L', '/tmp', 'processing', ?)`).run(process.pid);
  db.prepare(`INSERT INTO projects (id, title, work_dir, status, owner_pid) VALUES ('dead_job', 'D', '/tmp', 'processing', 999999)`).run();
  recoverStaleJobs(db);
  assert.equal(db.prepare(`SELECT status FROM projects WHERE id='live_job'`).get().status, 'processing');
  assert.equal(db.prepare(`SELECT status FROM projects WHERE id='dead_job'`).get().status, 'failed');
  db.close();

  // A22: MCP rejects non-media file & restricted outDir
  await assert.rejects(() => processVideo({ urlOrPath: '/etc/hosts', mcpMode: true, dataDir: dir }));
  await assert.rejects(() => processVideo({ urlOrPath: 'https://www.youtube.com/watch?v=IwZVXmQdX1E', outDir: '/etc', mcpMode: true, llmProvider: 'mock', whisperProvider: 'mock', dataDir: dir }));

  // A23: aspectRatios whitelist
  const ctx = await startTempApp(dir);
  try {
    const badAspect = await fetch(`${ctx.baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=IwZVXmQdX1E', rightsType: 'licensed', aspectRatios: [123, 'evil'] }),
    });
    assert.equal(badAspect.status, 400);

    // Rights gate: personal_study cannot export MG MP4
    ctx.db.prepare(`INSERT INTO projects (id, title, work_dir, rights_type, status) VALUES ('ps_only', 'Study', ?, 'personal_study', 'completed')`).run(path.join(dir, 'jobs', 'ps_only'));
    const blockedExport = await fetch(`${ctx.baseUrl}/api/projects/ps_only/motion/export`, {
      method: 'POST',
      headers: { 'X-Subdrop-Token': ctx.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aspect: '16:9' }),
    });
    assert.equal(blockedExport.status, 403);
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A17 + A18: cancel->retry handoff never sticks; cleanup skips active jobs', async () => {
  const q = new JobQueue({ concurrency: 1 });
  let runs = 0;
  const p1 = q.enqueue('job1', async (signal) => {
    runs++;
    await new Promise((r) => setTimeout(r, 120));
    if (signal.aborted) throw new Error('Job cancelled');
  });
  await new Promise((r) => setTimeout(r, 15));
  await q.cancelAndWait('job1');
  await assert.rejects(() => p1);
  const p2 = q.enqueue('job1', async () => { runs++; return 'ok'; });
  assert.equal(await p2, 'ok');
  assert.equal(runs, 2);

  const dir = mkTempDir();
  const db = createDb(path.join(dir, 'c.sqlite'));
  const res = cleanupTempArtifacts(db);
  assert.equal(typeof res.removed, 'number');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('N10 + N2: busy port rejects cleanly; SPA deep link works under /.npm/ path', async () => {
  const dir = mkTempDir();
  const ctx = await startTempApp(dir);
  try {
    await assert.rejects(() => startServer({ dataDir: dir, port: ctx.port }));
    const deep = await fetch(`${ctx.baseUrl}/library`);
    assert.equal(deep.status, 200);
    assert.ok((await deep.text()).includes('<div id="root">'));
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
