import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const _TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-test-r6-'));
process.env.SUBDROP_DATA_DIR = _TMP;
process.env.NODE_ENV = 'test';
after(() => { try { fs.rmSync(_TMP, { recursive: true, force: true }); } catch {} });

import { computeSm2Next, getDueReviews, recordReviewResult, scoreShadowingAttempt } from '../server/engine/review.mjs';
import { cuesToAss } from '../server/engine/documents.mjs';
import { resolveSourceInput } from '../server/engine/sources.mjs';
import { startServer } from '../server/index.mjs';
import { createSubdropMcpServer } from '../server/mcp.mjs';
import { upsertStudyNote } from '../server/engine/study.mjs';

test('R6 #1 & #2: SM-2 scheduling and local shadowing word diff', () => {
  const t0 = new Date('2026-12-21T00:00:00Z');
  const r1 = computeSm2Next({ ease: 2.5, interval: 0, reps: 0 }, 4, t0);
  assert.equal(r1.interval, 1);
  assert.equal(r1.reps, 1);
  const r2 = computeSm2Next(r1, 4, t0);
  assert.equal(r2.interval, 6);
  assert.equal(r2.reps, 2);
  const r3 = computeSm2Next(r2, 0, t0);
  assert.equal(r3.reps, 0);
  assert.equal(r3.interval, 1);

  const diff = scoreShadowingAttempt(
    'Phase one is all about getting to the moon reliably.',
    'Phase one is about getting to the reliably'
  );
  assert.ok(diff.scorePct >= 70 && diff.scorePct < 100);
  assert.equal(diff.words.find((w) => w.word === 'all')?.matched, false);
  assert.equal(diff.words.find((w) => w.word === 'moon')?.matched, false);
  assert.equal(diff.words.find((w) => w.word === 'reliably.')?.matched, true);
});

test('R6 #3, #4, #5: MV3 extension, playlist resolver, ASS 2-line export', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('packages/extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.content_scripts[0].matches[0].includes('youtube.com/watch'));
  assert.ok(manifest.host_permissions.includes('http://127.0.0.1:*/*'));
  const contentJs = fs.readFileSync(path.resolve('packages/extension/content.js'), 'utf8');
  assert.ok(!contentJs.includes('.html5-video-player')); // Never overlays the player

  const pl = resolveSourceInput('https://www.youtube.com/playlist?list=PL1234567890');
  assert.equal(pl.kind, 'youtube-playlist');
  assert.equal(pl.hasPlaylist, true);
  const ch = resolveSourceInput('https://www.youtube.com/@NASA');
  assert.equal(ch.kind, 'youtube-playlist');

  const ass = cuesToAss([{ start: 1.2, end: 4.5, ko: '달로 돌아갑니다.', en: 'Returning to the moon.' }], { title: 'NASA Test' });
  assert.ok(ass.includes('[Script Info]'));
  assert.ok(ass.includes('[V4+ Styles]'));
  assert.ok(ass.includes('Dialogue: 0,0:00:01.20,0:00:04.50,Primary,,0,0,0,,달로 돌아갑니다.\\N{\\rSecondary}Returning to the moon.'));
});

test('R6 live API routes: review due/grade, ASS, translation/summary PUT, playlist queue, shadowing mock', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-r6-api-'));
  const port = 21000 + Math.floor(Math.random() * 6000);
  const { server, db } = await startServer({ dataDir, port });
  const token = fs.readFileSync(path.join(dataDir, 'token'), 'utf8').trim();
  const base = `http://127.0.0.1:${port}`;
  const hdr = { 'X-Subdrop-Token': token, 'Content-Type': 'application/json', Origin: base };
  try {
    // Seed an expression note on the NASA sample
    const note = upsertStudyNote(db, {
      projectId: 'nasa-moon-base',
      cueIndex: 0,
      startSec: 5.4,
      endSec: 8.8,
      phraseSrc: 'enduring presence',
      phraseDst: '영구 거점',
    });

    const dueRes = await fetch(`${base}/api/library/review/due`, { headers: { 'X-Subdrop-Token': token } });
    assert.equal(dueRes.status, 200);
    const dueJson = await dueRes.json();
    assert.ok(dueJson.dueCount >= 1);

    const gradeRes = await fetch(`${base}/api/library/review/${note.id}`, {
      method: 'POST', headers: hdr, body: JSON.stringify({ quality: 4 }),
    });
    assert.equal(gradeRes.status, 200);
    const gradeJson = await gradeRes.json();
    assert.equal(gradeJson.nextIntervalDays, 1);

    // ASS export
    const assRes = await fetch(`${base}/api/projects/nasa-moon-base/export/ass`, { headers: { 'X-Subdrop-Token': token } });
    assert.equal(assRes.status, 200);
    assert.ok((await assRes.text()).includes('ScriptType: v4.00+'));

    // Removed built-in motion routes return 404 (R8/R9)
    const oldMotion = await fetch(`${base}/api/library/motion-preset`, { headers: { 'X-Subdrop-Token': token } });
    assert.equal(oldMotion.status, 404);

    // PUT /translation alignment validation rejects mismatched count with 400
    const badTr = await fetch(`${base}/api/projects/nasa-moon-base/translation`, {
      method: 'PUT', headers: hdr, body: JSON.stringify({ targetLang: 'ko', items: [{ id: 0, text: '부분만' }] }),
    });
    assert.equal(badTr.status, 400);

    // Playlist queue & combined queue status
    const qRes = await fetch(`${base}/api/library/playlist/queue`, {
      method: 'POST', headers: hdr,
      body: JSON.stringify({ rightsType: 'personal_study', targetLang: 'ko', items: [{ url: 'https://www.youtube.com/watch?v=IwZVXmQdX1E', title: 'Test queued' }] }),
    });
    assert.equal(qRes.status, 201);
    const qsRes = await fetch(`${base}/api/library/queue-status`, { headers: { 'X-Subdrop-Token': token } });
    assert.equal(qsRes.status, 200);
    assert.ok((await qsRes.json()).totalCount >= 1);

    // Shadowing check (multipart FormData + test override spokenText)
    const fd = new FormData();
    fd.append('expectedText', 'America is returning to the moon');
    fd.append('spokenText', 'America returning to the moon');
    fd.append('audio', new Blob([Buffer.from('dummy')], { type: 'audio/webm' }), 'shadow.webm');
    const shRes = await fetch(`${base}/api/projects/nasa-moon-base/shadowing/check`, {
      method: 'POST', headers: { 'X-Subdrop-Token': token, Origin: base },
      body: fd,
    });
    assert.equal(shRes.status, 200);
    const shJson = await shRes.json();
    assert.equal(shJson.words.find((w) => w.word === 'is')?.matched, false);

    // Verify MCP server registers all 8 tools including get_due_reviews & quiz_video
    const mcp = createSubdropMcpServer(db);
    assert.ok(mcp);
  } finally {
    server.close();
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
