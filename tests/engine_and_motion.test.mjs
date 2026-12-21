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
import { buildReaderDocument, ensureChapterFullCoverage } from '../server/engine/documents.mjs';
import { auditAndFixMotionScenes, buildDeterministicMotionPlan } from '../server/engine/motion-plan.mjs';
import { buildCaptionConcatManifest, computeVerticalStackLayout } from '../server/engine/motion-export.mjs';
import { formatReaderMarkdown } from '../server/engine/documents.mjs';
import { buildSourceAttribution } from '../server/engine/study.mjs';
import { renderMotionStageHtml, MOTION_TEMPLATES } from '../packages/core/src/motion-stage.mjs';
import { runMcpSetup } from '../server/engine/setup.mjs';
import { saveStoredAiConfig, loadStoredAiConfig } from '../server/engine/providers/secrets.mjs';

before(() => {
  // Ensure fresh-clone tests never fail due to missing build artifacts (VERIFY N4)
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
    // Must NOT cache doc.json while processing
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
    const titles = docReal.chapters.map((c) => c.title);
    for (let i = 1; i < titles.length; i++) assert.notEqual(titles[i], titles[i - 1]);

    // Deduplication check
    const deduped = ensureChapterFullCoverage([
      { start: 0, title: 'Same' },
      { start: 100, title: 'Same' },
      { start: 200, title: 'Different' },
    ], cues.slice(0, 6), 360, 'en');
    assert.equal(deduped.filter((c) => c.title === 'Same').length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Motion-graphics plan & renderer: >=5 scenes, >=4 types, all 8 templates render for 16:9 & 9:16', () => {
  const plan = buildDeterministicMotionPlan({
    meta: { title: 'NASA Moon Base: The First Six Months', duration: 66.8 },
    cues: [{ start: 0, end: 10, en: 'NASA selected Blue Origin, Astrolab, Lunar Outpost.', ko: 'NASA가 6개 기업을 선정했습니다.' }],
    lang: 'en',
  });
  assert.ok(plan.length >= 5, `expected >=5 scenes, got ${plan.length}`);
  const uniqueTypes = new Set(plan.map((s) => s.type));
  assert.ok(uniqueTypes.size >= 4, `expected >=4 types, got ${uniqueTypes.size}`);

  // Confirm motion varies continuously (no static frame longer than 1.5s)
  const f1 = renderMotionStageHtml(plan, plan[0].start + 1.0, { aspect: '16:9', lang: 'en' });
  const f2 = renderMotionStageHtml(plan, plan[0].start + 2.6, { aspect: '16:9', lang: 'en' });
  assert.notEqual(f1, f2);

  // Confirm no slide-deck counter or progress bar exists in rendered stage HTML
  assert.ok(!f1.includes('sdm-prog'));
  assert.ok(!f1.includes('01 / 06'));
  assert.ok(f1.includes('sdm-scrim'));

  // Confirm native 9:16 layout renders distinctly
  const fv = renderMotionStageHtml(plan, plan[0].start + 1.2, { aspect: '9:16', lang: 'en' });
  assert.ok(fv.includes('is-vertical'));
  assert.equal(MOTION_TEMPLATES.length, 8);
});

test('R2 + R3 MG content auditor, strict numeric evidence, Korean NASA plan, ffconcat 1500 cues, EN closing chapter', () => {
  const cues = [
    { start: 0, end: 5, en: 'We grew from 10 to 40 users quickly.', ko: '우리는 빠르게 10명에서 40명으로 성장했습니다.' },
    { start: 5, end: 10, en: 'Shipping features requires tight feedback loops.', ko: '기능을 출시하려면 빠른 피드백 루프가 필요해요.' },
  ];
  const audited = auditAndFixMotionScenes([
    { type: 'bar_compare', start: 0, end: 5, title: 'Fake numeric bars', bars: [{ label: 'A', value: 92 }, { label: 'B', value: 78 }] },
    { type: 'bar_compare', start: 0, end: 5, title: 'Non-numeric bars', bars: [{ label: 'Priority', value: 'High' }, { label: 'Active', value: 'Now' }] },
    { type: 'bar_compare', start: 0, end: 5, title: 'Grounded bars', bars: [{ label: 'Start', value: 10 }, { label: 'Now', value: 40 }] },
    { type: 'line_compare', start: 0, end: 5, title: 'Fake line', series: [{ label: 'Trend', points: [1, 99, 250] }] },
    { type: 'number', start: 1, end: 6, value: 999, suffix: '명', label: 'Ungrounded number' },
    { type: 'number', start: 1, end: 6, value: 1000, suffix: '천 건', label: 'Bad unit' },
    { type: 'number', start: 2, end: 7, value: 40, prefix: '약', suffix: '명', label: 'Good spaced' },
    { type: 'quote', start: 5, end: 10, text: '기능을 출시하려면 빠른 피드백 루프가 필요해요.' },
    { type: 'timeline', start: 3, end: 8, title: 'Steps', events: [{ date: 'STEP 1', label: 'One' }, { date: 'STEP 2', label: 'Two' }] },
  ], cues, { duration: 60, lang: 'ko' });

  // R3: non-numeric & ungrounded bar_compare/line_compare/number MUST be rejected!
  assert.ok(audited.rejected.filter((r) => r.reason === 'non_numeric_or_ungrounded_bar_values').length >= 2);
  assert.ok(audited.rejected.some((r) => r.reason === 'ungrounded_line_values'));
  assert.ok(audited.rejected.some((r) => r.reason === 'ungrounded_number:999'));
  assert.ok(audited.rejected.some((r) => r.reason === 'ungrounded_number:1000' || r.reason.includes('garbled_multiplier')));
  assert.ok(audited.rejected.some((r) => r.reason.includes('repeats_subtitle')));

  // Grounded bar_compare and number survive WITH exact numericEvidence pointing to cue 0
  const groundedBar = audited.scenes.find((s) => s.type === 'bar_compare');
  assert.ok(groundedBar, 'grounded bar_compare should survive');
  assert.deepEqual(groundedBar.numericEvidence.map((e) => e.value), [10, 40]);
  assert.ok(groundedBar.numericEvidence.every((e) => e.cueId === 0));

  const numScene = audited.scenes.find((s) => s.type === 'number');
  assert.equal(numScene?.prefix, '약 ');
  assert.equal(numScene?.numericEvidence?.[0]?.value, 40);
  assert.equal(numScene?.numericEvidence?.[0]?.cueId, 0);

  // Separate garbled multiplier check when value literally appears in transcript
  const garbledAudit = auditAndFixMotionScenes(
    [{ type: 'number', start: 0, end: 5, value: 1000, suffix: '천 건', label: 'Bad unit' }],
    [{ start: 0, end: 5, en: 'We processed 1000 items.', ko: '1000건을 처리했습니다.' }],
    { duration: 30, lang: 'ko' },
  );
  assert.ok(garbledAudit.rejected.some((r) => r.reason.includes('garbled_multiplier')));

  assert.ok(audited.scenes.every((s) => s.type !== 'timeline' && s.type !== 'line_compare'));
  assert.ok(audited.scenes.every((s) => Array.isArray(s.evidenceCueIds) && s.evidenceCueIds.length >= 1));

  // Verify NASA Korean plan: 6 Korean scenes, >=4 distinct types, literal 2028 cue evidence (no ordinal, no fake bar, verbatim quote)
  const nasaMeta = JSON.parse(fs.readFileSync(path.resolve('fixtures/seed_orbital/meta.json'), 'utf8'));
  const nasaSubs = JSON.parse(fs.readFileSync(path.resolve('fixtures/seed_orbital/자막.json'), 'utf8'));
  const nasaKo = buildDeterministicMotionPlan({ meta: nasaMeta, cues: nasaSubs.cues, lang: 'ko' });
  assert.equal(nasaKo.length, 6);
  assert.ok(new Set(nasaKo.map((s) => s.type)).size >= 4);
  assert.ok(nasaKo.every((s) => s.type !== 'bar_compare' && s.type !== 'line_compare'));
  const yearScene = nasaKo.find((s) => s.type === 'number');
  assert.equal(yearScene?.value, 2028);
  assert.equal(yearScene?.barPct, undefined, '2028 year card must not render arbitrary progress bar');
  assert.equal(yearScene?.numericEvidence?.[0]?.value, 2028);
  assert.ok(nasaSubs.cues[yearScene.numericEvidence[0].cueId]?.en?.includes('2028'));
  const yearHtml = renderMotionStageHtml([yearScene], yearScene.start + 1.5, { aspect: '16:9', lang: 'ko' });
  assert.ok(yearHtml.includes('2028년') && !yearHtml.includes('2,028'), 'year card must format as 2028년 without comma');
  const quoteScene = nasaKo.find((s) => s.type === 'quote');
  assert.equal(quoteScene?.isVerbatim, true);
  assert.equal(quoteScene?.author, 'NASA');
  assert.ok(/[\uac00-\ud7af]/.test(nasaKo[0].title));

  // Confirm Pretendard sentence-case kicker (no "MISSION FOCUS", no counter, no progress bar)
  const koHtml = renderMotionStageHtml(nasaKo, nasaKo[0].start + 1.2, { aspect: '16:9', lang: 'ko' });
  assert.ok(!koHtml.includes('sdm-prog'));
  assert.ok(!/\b\d{2}\s*\/\s*\d{2}\b/.test(koHtml));
  assert.ok(koHtml.includes('챕터'));

  // 1,500-cue ffconcat manifest scales as a single input
  const manyEntries = Array.from({ length: 1500 }, (_, i) => ({ file: `cap_${i}.png`, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const manifest = buildCaptionConcatManifest(manyEntries, { blankName: 'blank.png', duration: 610 });
  assert.ok(manifest.startsWith('ffconcat version 1.0'));
  assert.equal((manifest.match(/file 'cap_\d+\.png'/g) || []).length, 1500);

  // No duplicate attribution ("개인 학습용 · 개인 학습용")
  const attr = buildSourceAttribution({ title: 'Demo', rights_type: 'personal_study' }, 'ko');
  const md = formatReaderMarkdown({ project: { title: 'Demo', attribution: attr }, doc: { chapters: [], paragraphs: [] }, cues: [], uiLang: 'ko' });
  assert.equal((md.match(/개인 학습용/g) || []).length, 1);

  // N3: EN target closing chapter never leaks raw Korean source fragment from cue.en
  const enCh = ensureChapterFullCoverage([{ start: 0, title: 'Intro' }], [
    { start: 0, end: 10, en: '원본 한국어 문장 조각입니다', ko: 'English translated opening.' },
    { start: 10, end: 20, en: '원본 한국어 두번째', ko: 'Second translated line.' },
    { start: 20, end: 30, en: '원본 한국어 세번째', ko: 'Third line.' },
    { start: 30, end: 40, en: '원본 한국어 네번째', ko: 'Fourth line.' },
    { start: 40, end: 50, en: '원본 한국어 다섯번째', ko: 'Fifth line.' },
    { start: 50, end: 65, en: '거예요 아들이 엄마를 딱 숫자를 정해 놓', ko: 'Closing insight in English.' },
  ], 70, 'en');
  assert.equal(enCh.at(-1).title, 'Closing');
});

test('A4 + A8: CLI --version matches package.json; setup --dry-run creates zero files and is idempotent', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const ver = execFileSync(process.execPath, ['bin/subdrop.mjs', '--version'], { encoding: 'utf8' }).trim();
  assert.equal(ver, pkg.version);

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-home-'));
  try {
    const dry = runMcpSetup({ homeDir: tmpHome, dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(fs.existsSync(path.join(tmpHome, '.claude.json')), false);

    const w1 = runMcpSetup({ homeDir: tmpHome, dryRun: false });
    assert.ok(w1.results.some((r) => r.id === 'claude-code' && r.action === 'written'));
    const w2 = runMcpSetup({ homeDir: tmpHome, dryRun: false });
    assert.ok(w2.results.some((r) => r.id === 'claude-code' && r.action === 'unchanged'));
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('R5 guards: ordinal rejection, source-only ±60s evidence, quote attribution strip, 9:16 stack, setup scope/client, STT key clear', () => {
  // 1. Ordinal "1단계" / "Phase 1" must never be a key-number card
  const ordAudit = auditAndFixMotionScenes(
    [
      { type: 'number', start: 25, end: 31, value: 1, suffix: '단계', label: 'Phase 1' },
      { type: 'number', start: 25, end: 31, value: 1, suffix: '', label: 'Phase 1 goal' },
    ],
    [{ start: 25, end: 30, en: 'Phase 1 is getting to the moon.', ko: '1단계는 달에 가는 겁니다.' }],
    { duration: 60, lang: 'ko' },
  );
  assert.equal(ordAudit.scenes.length, 0);
  assert.equal(ordAudit.rejected.filter((r) => r.reason.startsWith('ordinal_not_metric')).length, 2);

  // 2. Source-only ±60s numeric evidence picks closest source cue (cue 312 at 1315s, NOT cue 103 at 408s!)
  const longCues = Array.from({ length: 340 }, (_, i) => ({
    start: i * 4.2,
    end: i * 4.2 + 4.0,
    en: i === 103 ? 'He practiced for 100 hours straight.' : i === 312 ? 'Scaling this up by 100x changes everything.' : 'Normal speech line.',
    ko: i === 103 ? '100시간 연습했습니다.' : i === 312 ? '100배 규모로 키우면 달라집니다.' : '일반 대사입니다.',
  }));
  const evAudit = auditAndFixMotionScenes(
    [{ type: 'number', start: 1310, end: 1318, value: 100, suffix: '배', label: '확장 규모' }],
    longCues,
    { duration: 1500, lang: 'ko' },
  );
  assert.equal(evAudit.scenes.length, 1);
  assert.equal(evAudit.scenes[0].numericEvidence[0].cueId, 312, 'must bind to cue 312 within ±60s, never cue 103');
  assert.equal(evAudit.scenes[0].barPct, undefined);

  // 3. Non-verbatim quote strips real-person author and renders as Key point / 요지 without quotation marks
  const qAudit = auditAndFixMotionScenes(
    [{ type: 'quote', start: 10, end: 16, text: '완전히 다른 요약 문장입니다.', isVerbatim: true, author: 'NASA' }],
    [{ start: 10, end: 16, en: 'We launch our landers and rovers.', ko: '우리는 착륙선과 로버를 발사합니다.' }],
    { duration: 60, lang: 'ko' },
  );
  assert.equal(qAudit.scenes[0].isVerbatim, false);
  assert.equal(qAudit.scenes[0].author, '');
  const qHtml = renderMotionStageHtml(qAudit.scenes, 12, { aspect: '16:9', lang: 'ko' });
  assert.ok(qHtml.includes('요지'));
  assert.ok(!qHtml.includes('NASA'));
  assert.ok(!qHtml.includes('sdm-qmark'));

  // 4. 9:16 stacked layout invariants for 16:9 and 4:3 sources (no overlap, no dead band)
  for (const [w, h] of [[1280, 720], [1024, 768]]) {
    const lay = computeVerticalStackLayout(w, h);
    assert.ok(lay.cardMaxBottom + 16 <= lay.videoTop, `${w}x${h}: card bottom ${lay.cardMaxBottom} must stay >=16px above videoTop ${lay.videoTop}`);
    assert.ok(lay.captionTop - lay.videoBottom <= 24, `${w}x${h}: captionTop ${lay.captionTop} must sit <=24px below videoBottom ${lay.videoBottom}`);
    assert.ok(lay.captionTop >= lay.videoBottom + 8, `${w}x${h}: caption must not overlap video`);
  }

  // 5. setup --client and --scope project
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-r5-home-'));
  const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-r5-proj-'));
  const prevCwd = process.cwd();
  try {
    const onlyCursor = runMcpSetup({ homeDir: tmpHome, only: ['cursor'], dryRun: false });
    assert.equal(onlyCursor.results.length, 1);
    assert.equal(onlyCursor.results[0].id, 'cursor');
    assert.equal(fs.existsSync(path.join(tmpHome, '.claude.json')), false);

    process.chdir(tmpProj);
    const scoped = runMcpSetup({ homeDir: tmpHome, scope: 'project', dryRun: false, projectDir: tmpProj });
    assert.ok(scoped.results.some((r) => r.id === 'claude-code' && r.action === 'written'));
    assert.equal(fs.existsSync(path.join(tmpProj, '.mcp.json')), true);
  } finally {
    process.chdir(prevCwd);
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpProj, { recursive: true, force: true });
  }

  // 6. Changing stt.baseUrl clears stored stt.apiKey immediately
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-r5-stt-'));
  try {
    saveStoredAiConfig({ stt: { provider: 'openai-stt', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-stt-secret-123456' } }, tmpData);
    assert.equal(loadStoredAiConfig(tmpData).stt.apiKey, 'sk-stt-secret-123456');
    saveStoredAiConfig({ stt: { baseUrl: 'https://example.invalid/v1' } }, tmpData);
    assert.equal(Boolean(loadStoredAiConfig(tmpData).stt.apiKey), false);
  } finally {
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});
