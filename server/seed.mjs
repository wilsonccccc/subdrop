import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT, ensureDataDirs, resolveDataDir } from './config.mjs';
import { readJsonSafe, safeJoin } from './security.mjs';
import { buildReaderDocument, cuesToAss, cuesToSrt, cuesToVtt } from './engine/documents.mjs';
import { upsertStudyNote } from './engine/study.mjs';
import { normalizeCueIds, validateAndBuildSummary } from './engine/validate.mjs';

export const SAMPLE_PROJECT_ID = 'nasa-moon-base';

export function bootstrapDemoData(db, customDataDir) {
  const existing = db.prepare('SELECT id FROM projects WHERE id = ?').get(SAMPLE_PROJECT_ID);
  if (existing) return false;

  const dataDir = resolveDataDir(customDataDir);
  const { jobsDir } = ensureDataDirs(dataDir);
  const seedDir = path.join(APP_ROOT, 'fixtures', 'seed_orbital');
  if (!fs.existsSync(seedDir)) return false;

  const workDir = safeJoin(jobsDir, SAMPLE_PROJECT_ID);
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

  const meta = readJsonSafe(path.join(seedDir, 'meta.json'), {
    title: 'NASA Moon Base: The First Six Months',
    duration: 66.8,
    channel: 'NASA (Public Domain)',
    sourceLang: 'en',
    targetLang: 'ko',
    attribution: 'Video: NASA (public domain) · https://www.youtube.com/watch?v=IwZVXmQdX1E',
  });
  const subs = readJsonSafe(path.join(seedDir, 'subs.json'), null)
    || readJsonSafe(path.join(seedDir, '자막.json'), { cues: [] });
  const cues = normalizeCueIds(Array.isArray(subs?.cues) ? subs.cues : []);

  const outlinePath = fs.existsSync(path.join(seedDir, 'outline.txt'))
    ? path.join(seedDir, 'outline.txt')
    : path.join(seedDir, '구성표.txt');
  const outlineText = fs.existsSync(outlinePath) ? fs.readFileSync(outlinePath, 'utf8') : '';

  fs.writeFileSync(path.join(workDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
  fs.writeFileSync(path.join(workDir, 'subs.json'), JSON.stringify({ id: SAMPLE_PROJECT_ID, meta, cues }, null, 1), 'utf8');
  fs.writeFileSync(path.join(workDir, 'outline.txt'), outlineText, 'utf8');
  fs.writeFileSync(path.join(workDir, 'subtitles.srt'), cuesToSrt(cues, 'koen'), 'utf8');
  fs.writeFileSync(path.join(workDir, 'subtitles.vtt'), cuesToVtt(cues, 'koen'), 'utf8');
  fs.writeFileSync(path.join(workDir, 'subtitles.ass'), cuesToAss(cues, { title: meta.title, style: 'koen' }), 'utf8');

  const thumbSrc = path.join(seedDir, 'thumb.jpg');
  if (fs.existsSync(thumbSrc)) fs.copyFileSync(thumbSrc, path.join(workDir, 'thumb.jpg'));

  const sampleVideoSrc = path.join(APP_ROOT, 'fixtures', 'sample_en.mp4');
  const hasLocalVideo = fs.existsSync(sampleVideoSrc);
  if (hasLocalVideo) fs.copyFileSync(sampleVideoSrc, path.join(workDir, 'source.mp4'));

  db.prepare(`
    INSERT INTO projects (
      id, title, channel, source_url, source_type, source_kind, source_extractor, source_id,
      duration, thumbnail_url, source_lang, target_lang, subtitle_style, rights_type, attribution,
      sub_source, status, stage, pct, done_count, total_count, eta_sec, stage_timings_json,
      work_dir, is_sample, has_local_video, study_progress_pct, last_opened_at
    ) VALUES (?, ?, ?, ?, 'youtube', 'video', 'youtube', 'IwZVXmQdX1E', ?, ?, 'en', 'ko', 'koen', 'licensed', ?, 'youtube', 'completed', 'done', 100, ?, ?, 0, ?, ?, 1, ?, 35, datetime('now'))
  `).run(
    SAMPLE_PROJECT_ID,
    meta.title,
    meta.channel || 'NASA (Public Domain)',
    'https://www.youtube.com/watch?v=IwZVXmQdX1E',
    Number(meta.duration || 66.8),
    `/api/projects/${SAMPLE_PROJECT_ID}/thumb`,
    meta.attribution || 'Video: NASA (public domain) · https://www.youtube.com/watch?v=IwZVXmQdX1E',
    cues.length,
    cues.length,
    JSON.stringify({ downloadSec: 0, transcribeSec: 0, translateSec: 0, totalSec: 0 }),
    workDir,
    hasLocalVideo ? 1 : 0
  );

  // Prebuild reader doc & static grounded NASA sample summaries (zero LLM calls!)
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(SAMPLE_PROJECT_ID);
  const docKo = buildReaderDocument({ project: row, meta, cues, outlineText, targetLang: 'ko' });
  const sumKo = validateAndBuildSummary({
    threeLines: [
      { text: '미국이 민간 파트너 6개 사(Blue Origin 등)와 달 기지 구축에 나섭니다.', start: 5.4, end: 13.3 },
      { text: '1단계는 지금부터 2028년까지 달 도달 안정화, 신기술 시험, 기반 시설 착수에 집중합니다.', start: 25.8, end: 36.4 },
      { text: '무인 착륙선과 로버를 먼저 보내 오래 머물 터전을 세우기 시작합니다.', start: 50.6, end: 61.5 },
    ],
    keyPoints: docKo.chapters.slice(0, 6).map((ch) => ({ text: `${ch.title}: ${ch.note || ''}`, start: ch.start, end: ch.end })),
    chapters: docKo.chapters.map((ch) => ({ title: ch.title, summary: ch.note || '', start: ch.start, end: ch.end })),
    quotes: [
      { text: '이번에는 머물기 위해 돌아가니까요.', start: 58.1, end: 61.5 },
      { text: '이 단계는 지금부터 2028년까지입니다.', start: 34.8, end: 36.4 },
    ],
    actionItems: [{ text: '내 노트에서 저장한 표현 2개를 SM-2 오늘 복습으로 연습해 보세요.', start: 53.5, end: 56.9 }],
  }, { cues, duration: meta.duration || 66.8, uiLang: 'ko' });
  if (sumKo.ok) fs.writeFileSync(path.join(workDir, 'summary_ko.json'), JSON.stringify(sumKo.summary, null, 1), 'utf8');
  const sumEn = validateAndBuildSummary({
    threeLines: [
      { text: 'NASA selects 6 commercial partners (Blue Origin, Astrolab, Lunar Outpost, Astrobotic, Firefly, Intuitive Machines) to build a moon base.', start: 5.4, end: 16.8 },
      { text: 'Phase 1 runs from now to 2028, focused on reliable access, new tech experiments, and starting infrastructure.', start: 25.8, end: 36.4 },
      { text: 'Robotic landers and rovers go first to establish an enduring presence — going back to stay.', start: 50.6, end: 61.5 },
    ],
    keyPoints: docKo.chapters.slice(0, 6).map((ch) => ({ text: ch.title, start: ch.start, end: ch.end })),
    chapters: docKo.chapters.map((ch) => ({ title: ch.title, summary: ch.note || '', start: ch.start, end: ch.end })),
    quotes: [
      { text: 'because this time we are going back to stay.', start: 58.1, end: 61.5 },
      { text: 'that goes from now to 2028.', start: 34.8, end: 36.4 },
    ],
    actionItems: [{ text: 'Review the 2 saved expressions under My videos → Daily review.', start: 53.5, end: 56.9 }],
  }, { cues, duration: meta.duration || 66.8, uiLang: 'en' });
  if (sumEn.ok) fs.writeFileSync(path.join(workDir, 'summary_en.json'), JSON.stringify(sumEn.summary, null, 1), 'utf8');

  // Seed two study notes demonstrating highlights, memos, and saved expressions
  upsertStudyNote(db, {
    projectId: SAMPLE_PROJECT_ID,
    cueIndex: 11,
    startSec: 25.78,
    endSec: 29.02,
    highlightColor: 'yellow',
    memo: 'Phase 1 goal = reliable access before scaling.',
    phraseSrc: 'getting to the moon reliably',
    phraseDst: '달에 안정적으로 도달하는 것',
    sourceText: 'Phase 1 is all about getting to the moon reliably.',
    targetText: '1단계의 핵심은 달에 안정적으로 가는 겁니다.',
  });
  upsertStudyNote(db, {
    projectId: SAMPLE_PROJECT_ID,
    cueIndex: 23,
    startSec: 53.5,
    endSec: 56.94,
    highlightColor: 'mint',
    memo: '',
    phraseSrc: 'enduring presence',
    phraseDst: '오래 머물 터전 / 지속적 상주',
    sourceText: 'and begin establishing that enduring presence on the lunar surface',
    targetText: '달 표면에 오래 머물 터전인 달 기지를 세우기 시작할 겁니다.',
  });

  return true;
}

/**
 * CLI-only destructive sample reset: touches strictly is_sample = 1 rows and never user data (VERIFY A5).
 */
export function resetDemoSamples(db, customDataDir) {
  const dataDir = resolveDataDir(customDataDir);
  const jobsDir = path.join(dataDir, 'jobs');
  const samples = db.prepare('SELECT id, work_dir FROM projects WHERE is_sample = 1').all();
  let removedCount = 0;

  for (const s of samples) {
    if (s.work_dir) {
      try {
        const safePath = safeJoin(jobsDir, path.basename(s.work_dir));
        if (path.resolve(s.work_dir) === safePath && fs.existsSync(safePath)) {
          fs.rmSync(safePath, { recursive: true, force: true });
        }
      } catch {
        // never delete outside jobsDir
      }
    }
    db.prepare('DELETE FROM projects WHERE id = ? AND is_sample = 1').run(s.id);
    removedCount++;
  }

  const reseeded = bootstrapDemoData(db, dataDir);
  return { removedCount, reseeded };
}
