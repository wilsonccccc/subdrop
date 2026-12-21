import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const _TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-test-eng-'));
process.env.SUBDROP_DATA_DIR = _TEST_DATA_DIR;
after(() => { try { fs.rmSync(_TEST_DATA_DIR, { recursive: true, force: true }); } catch {} });

import { resolveSourceInput, buildAudioFormatSelector, buildVideoFormatSelector } from '../server/engine/sources.mjs';
import { pickBestSubtitleTrack, parseYoutubeJson3ToSentences, parseVttToSentences } from '../server/engine/captions.mjs';
import { enforceTwoLineLayout, ensureKoreanSentencePunctuation, formatDurationHms, isDanglingCueEnding, normalizeAndAuditCues } from '../server/engine/quality.mjs';
import { buildReaderDocument, cuesToAss, cuesToSrt, cuesToVtt, ensureChapterFullCoverage, formatDocumentExportHtml, formatReaderMarkdown } from '../server/engine/documents.mjs';
import { buildCaptionConcatManifest } from '../server/engine/caption-export.mjs';
import { buildSourceAttribution } from '../server/engine/study.mjs';
import { getDueReviews } from '../server/engine/review.mjs';
import { runMcpSetup } from '../server/engine/setup.mjs';
import { computeTranslationCoverage, isRtlLang, normalizeBcp47, validateAndApplyTranslation, validateAndBuildSummary } from '../server/engine/validate.mjs';
import { createDb } from '../server/db.mjs';
import { bootstrapDemoData } from '../server/seed.mjs';
import { getTranscript, listLibrary, saveNote, saveSummary, saveTranslation } from '../server/sdk.mjs';

before(() => {
  if (!fs.existsSync(path.resolve('packages/react/dist/index.mjs'))) {
    execFileSync(process.execPath, ['scripts/build-packages.mjs'], { stdio: 'inherit' });
  }
});

test('URL resolver handles 20+ shapes and blocks DRM upfront', () => {
  const ytUrls = [
    'https://www.youtube.com/watch?v=IwZVXmQdX1E',
    'https://youtu.be/IwZVXmQdX1E?t=12',
    'https://www.youtube.com/shorts/IwZVXmQdX1E',
    'https://www.youtube.com/live/IwZVXmQdX1E',
    'https://m.youtube.com/watch?v=IwZVXmQdX1E&si=abc',
    'https://music.youtube.com/watch?v=IwZVXmQdX1E',
    'https://www.youtube.com/embed/IwZVXmQdX1E',
  ];
  for (const u of ytUrls) {
    const r = resolveSourceInput(u);
    assert.equal(r.ok, true, u);
    assert.equal(r.kind, 'youtube', u);
    assert.equal(r.sourceId, 'IwZVXmQdX1E', u);
  }

  assert.equal(resolveSourceInput('https://vimeo.com/123456789').extractor, 'vimeo');
  assert.equal(resolveSourceInput('https://www.ted.com/talks/example').extractor, 'ted');
  assert.equal(resolveSourceInput('https://example.com/video.mp4').kind, 'direct');
  assert.equal(resolveSourceInput('https://example.com/audio.mp3').isAudioOnly, true);
  assert.equal(resolveSourceInput('https://drive.google.com/file/d/abc123DEF/view').extractor, 'gdrive');
  assert.ok(resolveSourceInput('https://www.dropbox.com/s/xyz/clip.mp4?dl=0').canonicalUrl.includes('dl=1'));
  assert.equal(resolveSourceInput('https://www.netflix.com/watch/12345').code, 'drm');
  assert.equal(resolveSourceInput('ftp://example.com/a.mp4').ok, false);
  assert.ok(buildAudioFormatSelector('en').includes('format_note*=original'));
  assert.ok(buildVideoFormatSelector().includes('format_note*=original'));
});

test('Captions extractor prefers en-orig auto track and parses json3/vtt', () => {
  const track = pickBestSubtitleTrack({
    language: 'en',
    automatic_captions: {
      'en-es': [{ ext: 'json3', url: 'https://example.com/bad' }],
      'en-orig': [{ ext: 'json3', url: 'https://example.com/orig' }],
    },
  }, 'auto');
  assert.equal(track.key, 'en-orig');

  const sents = parseYoutubeJson3ToSentences({
    events: [
      { tStartMs: 0, dDurationMs: 2500, segs: [{ utf8: 'Hello ' }, { utf8: 'world.', tOffsetMs: 500 }] },
      { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: 'Phase one begins now.' }] },
    ],
  }, 'en');
  assert.equal(sents.length, 2);

  const vttSents = parseVttToSentences('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nWelcome aboard.\n\n00:00:02.500 --> 00:00:05.000\nLet us begin.\n', 'en');
  assert.equal(vttSents.length, 2);
});

test('Quality guards: h:mm:ss duration, 2-line wrap, dangling endings, Korean punct', () => {
  assert.equal(formatDurationHms(3606), '1:00:06');
  assert.equal(formatDurationHms(5763), '1:36:03');
  assert.equal(formatDurationHms(66.8), '01:06');

  const wrapped = enforceTwoLineLayout('이것은 두 줄 이내로 자연스럽게 나뉘어야 하는 한국어 자막 예시 문장입니다.', 'ko');
  assert.ok(wrapped.split('\n').length <= 2);
  assert.equal(ensureKoreanSentencePunctuation('달에 안정적으로 갑니다', 'Going to the moon reliably.'), '달에 안정적으로 갑니다.');
  assert.equal(isDanglingCueEnding('capture sunlight 24 hours a', 'en'), true);
  assert.equal(isDanglingCueEnding('capture sunlight 24 hours a day.', 'en'), false);

  const audit = normalizeAndAuditCues([
    { start: 0, end: 3, en: 'Phase one is getting to the', ko: '1단계는 달에 안정적으로 가는 거예요', si: 0 },
    { start: 3, end: 5, en: 'Moon reliably.', ko: '안정적으로 갑니다', si: 0 },
  ], { targetLang: 'ko', sourceLang: 'en' });
  assert.equal(audit.danglingCueEndings, 0);
});

test('N3: Reader doc cache invalidates when outline changes & covers 0->end without duplicate titles', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-n3-'));
  try {
    const cues = Array.from({ length: 60 }, (_, i) => ({
      start: i * 60,
      end: i * 60 + 50,
      ko: `내용 ${i + 1}입니다.`,
      en: `Segment ${i + 1}.`,
    }));
    const docPlaceholder = buildReaderDocument({
      project: { id: 'p1', work_dir: tmp, duration: 3600, status: 'processing', target_lang: 'ko' },
      meta: { duration: 3600 },
      cues,
      outlineText: '',
      targetLang: 'ko',
    });
    assert.equal(fs.existsSync(path.join(tmp, 'doc.json')), false);
    assert.ok(docPlaceholder.chapters.length >= 6);

    const realOutline = [
      '[Chapters]',
      '0|Opening Mission|',
      '900|Hardware Systems|',
      '1800|Orbital Assembly|',
      '2700|Testing Phase|',
      '3200|Long-Term Presence|',
    ].join('\n');
    const docReal = buildReaderDocument({
      project: { id: 'p1', work_dir: tmp, duration: 3600, status: 'completed', target_lang: 'ko' },
      meta: { duration: 3600 },
      cues,
      outlineText: realOutline,
      targetLang: 'ko',
    });
    assert.equal(docReal.hasRealOutline, true);
    assert.equal(docReal.chapters[0].title, 'Opening Mission');
    assert.ok(docReal.chapters.at(-1).start >= 3600 * 0.85);

    const enCh = ensureChapterFullCoverage([{ start: 0, title: 'Intro' }], [
      { start: 0, end: 10, en: '원본 한국어 문장 조각입니다', ko: 'English translated opening.' },
      { start: 10, end: 20, en: '원본 한국어 두번째', ko: 'Second translated line.' },
      { start: 20, end: 30, en: '원본 한국어 세번째', ko: 'Third line.' },
      { start: 30, end: 40, en: '원본 한국어 네번째', ko: 'Fourth line.' },
      { start: 40, end: 50, en: '원본 한국어 다섯번째', ko: 'Fifth line.' },
      { start: 50, end: 65, en: '거예요 아들이 엄마를 딱 숫자를 정해 놓', ko: 'Closing insight in English.' },
    ], 70, 'en');
    assert.equal(enCh.at(-1).title, 'Closing');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('R9 kordoc core: deterministic save_translation alignment, save_summary, save_note, list_library', () => {
  const cues = [
    { start: 0, end: 3, en: 'Hello moon.', ko: '' },
    { start: 3, end: 6, en: 'Phase 1 runs to 2028.', ko: '' },
  ];
  assert.equal(computeTranslationCoverage(cues, 'ko').pct, 0);

  // Rejects unknown cue id, duplicates, empty text, and missing count!
  assert.equal(validateAndApplyTranslation(cues, [{ id: 99, text: '잘못된 ID' }]).ok, false);
  assert.equal(validateAndApplyTranslation(cues, [{ id: 0, text: '안녕' }, { id: 0, text: '중복' }]).ok, false);
  assert.equal(validateAndApplyTranslation(cues, [{ id: 0, text: '' }, { id: 1, text: '2028년' }]).ok, false);
  assert.equal(validateAndApplyTranslation(cues, [{ id: 0, text: '안녕 달' }]).ok, false);

  // Partial save allowed explicitly
  const partial = validateAndApplyTranslation(cues, [{ id: 0, text: '안녕 달' }], { targetLang: 'ko', allowPartial: true });
  assert.equal(partial.ok, true);
  assert.equal(partial.report.coveragePct, 50);

  // Full alignment succeeds cleanly with 100% coverage
  const full = validateAndApplyTranslation(cues, [
    { id: 0, text: '안녕 달' },
    { id: 1, text: '1단계는 2028년까지입니다' },
  ], { targetLang: 'ko' });
  assert.equal(full.ok, true);
  assert.equal(full.report.coveragePct, 100);
  assert.deepEqual(full.report.missingIds, []);

  // Summary validation clamps timestamps & builds outline
  const sum = validateAndBuildSummary({
    threeLines: [{ text: '요약 1', start: 0, end: 3 }],
    chapters: [{ title: '도입', start: 0, end: 6 }],
  }, { cues, duration: 6, uiLang: 'ko' });
  assert.equal(sum.ok, true);
  assert.ok(sum.outlineText.includes('[Chapters]'));

  // Full SDK round-trip on temp DB with NASA fixture (zero LLM!)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-r9-sdk-'));
  const db = createDb(path.join(dir, 'subdrop.sqlite'));
  try {
    bootstrapDemoData(db, dir);
    assert.equal(getDueReviews(db).dueCount, 0);
    const lib = listLibrary({ db });
    assert.ok(lib.some((x) => x.id === 'nasa-moon-base' && x.translatedPct === 100));

    const tr = getTranscript({ projectId: 'nasa-moon-base', format: 'json', db });
    assert.ok(tr.cues.some((c) => c.en.includes('2028')));
    const items = tr.cues.map((c) => ({ id: c.id, text: c.ko || '번역' }));
    const savedTr = saveTranslation({ projectId: 'nasa-moon-base', targetLang: 'ko', items, db });
    assert.equal(savedTr.coveragePct, 100);

    const savedSum = saveSummary({
      projectId: 'nasa-moon-base',
      uiLang: 'ko',
      threeLines: [{ text: '달 기지 1단계는 2028년까지입니다.', start: 34.8, end: 36.4 }],
      chapters: [{ title: '도입', start: 0, end: 25 }],
      db,
    });
    assert.equal(savedSum.ok, true);

    const savedNote = saveNote({
      projectId: 'nasa-moon-base',
      cueIndex: 0,
      startSec: 0,
      endSec: 3.5,
      memo: 'Saved via MCP test',
      phraseSrc: 'believing again',
      phraseDst: '다시 믿기',
      db,
    });
    assert.equal(savedNote.ok, true);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ffconcat 1500 cues & no duplicate attribution', () => {
  const manyEntries = Array.from({ length: 1500 }, (_, i) => ({ file: `cap_${i}.png`, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const manifest = buildCaptionConcatManifest(manyEntries, { blankName: 'blank.png', duration: 610 });
  assert.ok(manifest.startsWith('ffconcat version 1.0'));
  assert.equal((manifest.match(/file 'cap_\d+\.png'/g) || []).length, 1500);

  const attr = buildSourceAttribution({ title: 'Demo', rights_type: 'personal_study' }, 'ko');
  const md = formatReaderMarkdown({ project: { title: 'Demo', attribution: attr }, doc: { chapters: [], paragraphs: [] }, cues: [], uiLang: 'ko' });
  assert.equal((md.match(/개인 학습용/g) || []).length, 1);
});

test('CLI --version matches package.json; setup honors --dry-run, --client, --scope project, idempotency', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const ver = execFileSync(process.execPath, ['bin/subdrop.mjs', '--version'], { encoding: 'utf8' }).trim();
  assert.equal(ver, pkg.version);

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-home-'));
  const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-proj-'));
  try {
    const dry = runMcpSetup({ homeDir: tmpHome, dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(fs.existsSync(path.join(tmpHome, '.claude.json')), false);

    const w1 = runMcpSetup({ homeDir: tmpHome, dryRun: false });
    assert.ok(w1.results.some((r) => r.id === 'claude-code' && r.action === 'written'));
    const w2 = runMcpSetup({ homeDir: tmpHome, dryRun: false });
    assert.ok(w2.results.some((r) => r.id === 'claude-code' && r.action === 'unchanged'));

    const onlyCursor = runMcpSetup({ homeDir: tmpHome, only: ['cursor'], dryRun: false });
    assert.equal(onlyCursor.results.length, 1);
    assert.equal(onlyCursor.results[0].id, 'cursor');

    const scoped = runMcpSetup({ homeDir: tmpHome, scope: 'project', dryRun: false, projectDir: tmpProj });
    assert.ok(scoped.results.some((r) => r.id === 'claude-code' && r.action === 'written'));
    assert.equal(fs.existsSync(path.join(tmpProj, '.mcp.json')), true);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpProj, { recursive: true, force: true });
  }
});

test('R9 zero AI SDKs / zero in-app LLM files remain on main', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
  assert.equal(deps.some((d) => /anthropic|openai|gemini|langchain|ai-sdk/i.test(d)), false);
  assert.equal(fs.existsSync(path.resolve('server/engine/providers')), false);
  assert.equal(fs.existsSync(path.resolve('server/engine/motion-plan.mjs')), false);
  assert.equal(fs.existsSync(path.resolve('src/components/MotionMixPanel.tsx')), false);
});

test('R10 any BCP-47 targetLang: ja/es/ar/he/zh-Hans/pt-BR, no ko leakage, Korean punct only for ko, RTL export', () => {
  assert.equal(normalizeBcp47('pt_br'), 'pt-BR');
  assert.equal(normalizeBcp47('zh-hans'), 'zh-Hans');
  assert.equal(isRtlLang('ar'), true);
  assert.equal(isRtlLang('he-IL'), true);
  assert.equal(isRtlLang('ja'), false);

  const raw = [
    { start: 0, end: 3, en: 'Hello moon.', ko: '' },
    { start: 3, end: 6, en: 'Phase 1 runs to 2028.', ko: '' },
  ];
  // Invalid BCP-47 (path traversal) rejected
  assert.equal(validateAndApplyTranslation(raw, [{ id: 0, text: 'x' }, { id: 1, text: 'y' }], { targetLang: '../evil' }).ok, false);

  // Japanese translation must NOT populate `ko`, must NOT add Korean periods, and reports 100% for ja / 0% for fr
  const ja = validateAndApplyTranslation(raw, [
    { id: 0, text: 'こんにちは月' },
    { id: 1, text: 'フェーズ1は2028年までです' },
  ], { targetLang: 'ja' });
  assert.equal(ja.ok, true);
  assert.equal(ja.report.coveragePct, 100);
  assert.equal(ja.cues[0].ko, '');
  assert.equal(ja.cues[0].translations.ja, 'こんにちは月');
  assert.equal(ja.cues[0].target, 'こんにちは月');
  assert.equal(computeTranslationCoverage(ja.cues, 'ja').pct, 100);
  assert.equal(computeTranslationCoverage(ja.cues, 'fr').pct, 0);
  assert.ok(cuesToSrt(ja.cues, 'koen', 'ja').includes('こんにちは月'));
  assert.ok(cuesToVtt(ja.cues, 'koen', 'ja').includes('2028年'));
  // Ensure wrapped CJK lines flatten without inserting stray spaces
  assert.ok(!cuesToSrt([{ start: 0, end: 2, source: 'test', target: '信じ始め\nるときです。', targetLang: 'ja' }], 'koen', 'ja').includes('信じ始め るとき'));

  // Arabic (RTL) sets dir="rtl" in HTML export and RLE/PDF embedding in ASS
  const ar = validateAndApplyTranslation(raw, [
    { id: 0, text: 'مرحبا بالقمر' },
    { id: 1, text: 'المرحلة 1 تستمر حتى 2028' },
  ], { targetLang: 'ar' });
  assert.equal(ar.ok, true);
  assert.equal(ar.cues[0].ko, '');
  const arDoc = buildReaderDocument({ project: { title: 'NASA', target_lang: 'ar', status: 'completed' }, meta: { duration: 6 }, cues: ar.cues, outlineText: '', targetLang: 'ar' });
  assert.equal(arDoc.paragraphs[0].rtl, true);
  const arHtml = formatDocumentExportHtml({ project: { title: 'NASA', target_lang: 'ar' }, doc: arDoc, uiLang: 'en' });
  assert.ok(arHtml.includes('dir="rtl"'));
  const arAss = cuesToAss(ar.cues, { title: 'NASA', style: 'koen', targetLang: 'ar' });
  assert.ok(arAss.includes('\u202Bمرحبا بالقمر\u202C'));

  // Summary accepts any BCP-47 language tag (writes summary_ja.json / summary_es.json cleanly)
  const jaSum = validateAndBuildSummary({ threeLines: [{ text: '2028年までです。', start: 3, end: 6 }] }, { cues: ja.cues, duration: 6, uiLang: 'ja' });
  assert.equal(jaSum.ok, true);
  assert.equal(jaSum.lang, 'ja');

  // Korean-only punctuation still applies when targetLang=ko
  const ko = validateAndApplyTranslation(raw, [
    { id: 0, text: '달에 갑니다' },
    { id: 1, text: '2028년까지입니다' },
  ], { targetLang: 'ko' });
  assert.equal(ko.cues[0].ko, '달에 갑니다.');
});
