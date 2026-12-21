import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALLOWED_MEDIA_EXTS, ensureDataDirs, resolveDataDir } from './config.mjs';
import { createDb } from './db.mjs';
import { readJsonSafe, safeJoin } from './security.mjs';
import { buildReaderDocument, cuesToAss, cuesToSrt, cuesToVtt, formatReaderMarkdown } from './engine/documents.mjs';
import { runProjectPipeline } from './engine/pipeline.mjs';
import { resolveSourceInput } from './engine/sources.mjs';
import { buildSourceAttribution, listProjectNotes, searchLibrary as searchStudyLib, upsertStudyNote } from './engine/study.mjs';
import { computeTranslationCoverage, getCueSourceText, getCueTargetText, normalizeBcp47, normalizeCueIds, validateAndApplyTranslation, validateAndBuildSummary } from './engine/validate.mjs';
import { bootstrapDemoData } from './seed.mjs';

function isWithinAllowedOutputRoot(targetDir) {
  const resolved = path.resolve(targetDir);
  const home = path.resolve(os.homedir());
  const cwd = path.resolve(process.cwd());
  const tmp = path.resolve(os.tmpdir());
  return [home, cwd, tmp].some((root) => resolved === root || resolved.startsWith(root + path.sep));
}

function validateLocalMediaFile(filePath) {
  const abs = path.resolve(filePath);
  const ext = path.extname(abs).toLowerCase();
  if (!ALLOWED_MEDIA_EXTS.has(ext)) throw new Error(`Unsupported media file extension: ${ext || '(none)'}`);
  const real = fs.realpathSync(abs);
  const stat = fs.statSync(real);
  if (!stat.isFile()) throw new Error('Input path is not a regular file.');
  const realExt = path.extname(real).toLowerCase();
  if (!ALLOWED_MEDIA_EXTS.has(realExt)) throw new Error(`Resolved symlink target has unsupported extension: ${realExt}`);
  return { real, ext: realExt };
}

/**
 * Deterministic video/audio ingest (R9 kordoc model: download/captions/Whisper ONLY, zero LLM calls).
 */
export async function processVideo({
  urlOrPath,
  outDir,
  targetLang = 'ko',
  sourceLang = 'auto',
  subtitleStyle = 'koen',
  rightsType = 'personal_study',
  glossaryText = '',
  whisperProvider,
  mcpMode = false,
  db: customDb,
  dataDir,
} = {}) {
  const db = customDb || createDb();
  if (!customDb) bootstrapDemoData(db, dataDir);
  const dir = resolveDataDir(dataDir);
  const { jobsDir } = ensureDataDirs(dir);

  const isUrl = /^https?:\/\//i.test(String(urlOrPath || '').trim());
  const projectId = `sd_${crypto.randomBytes(6).toString('hex')}`;
  const workDir = safeJoin(jobsDir, projectId);
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

  let title = 'Video Study';
  let sourceUrl = '';
  let sourceExtractor = 'upload';
  let sourceKind = 'video';

  if (isUrl) {
    const resolved = resolveSourceInput(urlOrPath);
    if (!resolved.ok) throw new Error(resolved.error);
    sourceUrl = resolved.canonicalUrl;
    sourceExtractor = resolved.extractor;
    sourceKind = resolved.isAudioOnly ? 'audio' : 'video';
    title = `${resolved.label} (${resolved.sourceId})`;
  } else {
    const { real, ext } = validateLocalMediaFile(String(urlOrPath));
    const dst = safeJoin(workDir, `source${ext}`);
    fs.copyFileSync(real, dst);
    sourceUrl = `upload://${path.basename(real)}`;
    title = path.basename(real, ext);
    sourceKind = /\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i.test(ext) ? 'audio' : 'video';
  }

  const safeTargetLang = normalizeBcp47(targetLang, 'ko');
  const safeRights = ['own', 'licensed', 'personal_study'].includes(rightsType) ? rightsType : 'personal_study';
  const attr = buildSourceAttribution({ title, channel: sourceExtractor, source_url: isUrl ? sourceUrl : '', rights_type: safeRights }, safeTargetLang);

  db.prepare(`
    INSERT INTO projects (
      id, title, channel, source_url, source_type, source_kind, source_extractor,
      source_lang, target_lang, subtitle_style, rights_type, attribution, glossary_text,
      status, stage, pct, work_dir, is_sample, owner_pid
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'queued', 0, ?, 0, ?)
  `).run(
    projectId, title, sourceExtractor, sourceUrl, isUrl ? sourceExtractor : 'upload', sourceKind, sourceExtractor,
    sourceLang, safeTargetLang, subtitleStyle === 'ko' ? 'ko' : 'koen', safeRights, attr, String(glossaryText || ''),
    workDir, process.pid
  );

  const runRes = await runProjectPipeline(db, projectId, { whisperProviderOverride: whisperProvider });

  const subs = readJsonSafe(path.join(workDir, 'subs.json'), { cues: [], meta: {} });
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  const doc = buildReaderDocument({ project, meta: subs.meta, cues: subs.cues, outlineText: '', targetLang: safeTargetLang });

  const writtenFiles = [];
  if (outDir) {
    if (mcpMode && !isWithinAllowedOutputRoot(outDir)) {
      throw new Error('Output directory must reside inside your home directory, workspace, or temp directory.');
    }
    const resolvedOut = path.resolve(outDir);
    fs.mkdirSync(resolvedOut, { recursive: true });
    const safeWrite = (name, content) => {
      const target = safeJoin(resolvedOut, name);
      if (mcpMode && fs.existsSync(target) && !/\.(srt|vtt|ass|md|json|txt)$/i.test(name)) return;
      fs.writeFileSync(target, content, 'utf8');
      writtenFiles.push(target);
    };
    safeWrite('subtitles.srt', cuesToSrt(subs.cues, subtitleStyle, safeTargetLang));
    safeWrite('subtitles.vtt', cuesToVtt(subs.cues, subtitleStyle, safeTargetLang));
    safeWrite('subtitles.ass', cuesToAss(subs.cues, { title: project.title, style: subtitleStyle, targetLang: safeTargetLang }));
    safeWrite('study.md', formatReaderMarkdown({ project, doc, cues: subs.cues, uiLang: safeTargetLang }));
    safeWrite('transcript.json', JSON.stringify({ id: project.id, title: project.title, targetLang: safeTargetLang, meta: subs.meta, cues: normalizeCueIds(subs.cues, { targetLang: safeTargetLang }) }, null, 2));
  }

  return {
    projectId,
    title: project.title,
    subSource: runRes.subSource,
    cuesCount: runRes.cuesCount,
    chaptersCount: runRes.chaptersCount,
    stageTimings: runRes.stageTimings,
    writtenFiles,
  };
}

export function getTranscript({ projectId, format = 'json', targetLang, db: customDb } = {}) {
  const db = customDb || createDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const effLang = normalizeBcp47(targetLang || project.target_lang || 'ko', 'ko');
  const subs = readJsonSafe(path.join(project.work_dir, 'subs.json'), { cues: [], meta: {} });
  const cues = normalizeCueIds(subs?.cues || [], { targetLang: effLang });
  if (format === 'srt') return cuesToSrt(cues, project.subtitle_style, effLang);
  if (format === 'vtt') return cuesToVtt(cues, project.subtitle_style, effLang);
  if (format === 'ass') return cuesToAss(cues, { title: project.title, style: project.subtitle_style, targetLang: effLang });
  if (format === 'txt') return cues.map((c) => {
    const src = getCueSourceText(c);
    const dst = getCueTargetText(c, effLang).replace(/\n/g, ' ');
    return `[#${c.id} ${c.start.toFixed(1)}s] ${src}${dst ? `\n  ${dst}` : ''}`;
  }).join('\n');
  return {
    id: project.id,
    title: project.title,
    sourceLang: project.source_lang,
    targetLang: effLang,
    rightsType: project.rights_type,
    attribution: project.attribution,
    coverage: computeTranslationCoverage(cues, effLang),
    cues,
  };
}

export function saveTranslation({ projectId, targetLang = 'ko', items = [], allowPartial = false, db: customDb } = {}) {
  const db = customDb || createDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const subsPath = path.join(project.work_dir, 'subs.json');
  const subs = readJsonSafe(subsPath, { id: projectId, meta: {}, cues: [] });
  const res = validateAndApplyTranslation(subs.cues || [], items, { targetLang, allowPartial });
  if (!res.ok) throw new Error(res.error);
  const normLang = res.targetLang || normalizeBcp47(targetLang, 'ko');

  fs.writeFileSync(subsPath, JSON.stringify({ ...subs, id: projectId, targetLang: normLang, cues: res.cues }, null, 1), 'utf8');
  fs.writeFileSync(path.join(project.work_dir, 'subtitles.srt'), cuesToSrt(res.cues, project.subtitle_style || 'koen', normLang), 'utf8');
  fs.writeFileSync(path.join(project.work_dir, 'subtitles.vtt'), cuesToVtt(res.cues, project.subtitle_style || 'koen', normLang), 'utf8');
  fs.writeFileSync(path.join(project.work_dir, 'subtitles.ass'), cuesToAss(res.cues, { title: project.title, style: project.subtitle_style || 'koen', targetLang: normLang }), 'utf8');
  db.prepare(`UPDATE projects SET target_lang = ?, updated_at = datetime('now') WHERE id = ?`).run(normLang, projectId);
  return { ok: true, projectId, targetLang: normLang, ...res.report };
}

export function saveSummary({ projectId, uiLang = 'ko', threeLines = [], keyPoints = [], chapters = [], quotes = [], actionItems = [], glossary = [], db: customDb } = {}) {
  const db = customDb || createDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const subs = readJsonSafe(path.join(project.work_dir, 'subs.json'), { cues: [], meta: {} });
  const built = validateAndBuildSummary(
    { threeLines, keyPoints, chapters, quotes, actionItems, glossary },
    { cues: subs?.cues || [], duration: subs?.meta?.duration || project.duration || 60, uiLang },
  );
  if (!built.ok) throw new Error(built.error);

  const sumPath = path.join(project.work_dir, `summary_${built.lang}.json`);
  fs.writeFileSync(sumPath, JSON.stringify(built.summary, null, 1), 'utf8');
  if (built.outlineText) {
    fs.writeFileSync(path.join(project.work_dir, 'outline.txt'), built.outlineText, 'utf8');
  }
  db.prepare(`UPDATE projects SET updated_at = datetime('now') WHERE id = ?`).run(projectId);
  return { ok: true, projectId, lang: built.lang, chaptersCount: built.summary.chapters.length, threeLinesCount: built.summary.threeLines.length };
}

export function saveNote({ projectId, cueIndex = 0, startSec = 0, endSec = 0, highlightColor = '', memo = '', phraseSrc = '', phraseDst = '', sourceText = '', targetText = '', db: customDb } = {}) {
  const db = customDb || createDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const note = upsertStudyNote(db, { projectId, cueIndex, startSec, endSec, highlightColor, memo, phraseSrc, phraseDst, sourceText, targetText });
  return { ok: true, note };
}

export function listLibrary({ db: customDb } = {}) {
  const db = customDb || createDb();
  const out = searchStudyLib(db, { q: '', page: 1, pageSize: 100 });
  return out.items.map((item) => {
    const project = db.prepare('SELECT work_dir, target_lang FROM projects WHERE id = ?').get(item.id);
    const subs = project?.work_dir ? readJsonSafe(path.join(project.work_dir, 'subs.json'), { cues: [] }) : { cues: [] };
    const cov = computeTranslationCoverage(subs?.cues || [], project?.target_lang || 'ko');
    return {
      id: item.id,
      title: item.title,
      channel: item.channel,
      duration: item.duration,
      rightsType: item.rights_type,
      status: item.status,
      cueCount: cov.total,
      targetLang: cov.targetLang,
      translatedPct: cov.pct,
      expressionCount: item.expressionCount,
    };
  });
}

export function getStudyNotes({ projectId, db: customDb } = {}) {
  const db = customDb || createDb();
  if (projectId) return listProjectNotes(db, projectId);
  return db.prepare('SELECT * FROM study_notes ORDER BY updated_at DESC LIMIT 200').all();
}

export function searchLibrary({ query = '', db: customDb } = {}) {
  const db = customDb || createDb();
  return searchStudyLib(db, { q: query });
}
