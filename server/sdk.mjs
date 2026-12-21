import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALLOWED_MEDIA_EXTS, ensureDataDirs, resolveDataDir } from './config.mjs';
import { createDb } from './db.mjs';
import { readJsonSafe, safeJoin } from './security.mjs';
import { answerProjectQuestion, buildLayeredSummary, buildReaderDocument, cuesToSrt, cuesToVtt, formatReaderMarkdown } from './engine/documents.mjs';
import { runProjectPipeline } from './engine/pipeline.mjs';
import { resolveSourceInput } from './engine/sources.mjs';
import { buildSourceAttribution, listProjectNotes, searchLibrary as searchStudyLib } from './engine/study.mjs';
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
  if (!ALLOWED_MEDIA_EXTS.has(ext)) {
    throw new Error(`Unsupported media file extension: ${ext || '(none)'}`);
  }
  const real = fs.realpathSync(abs);
  const stat = fs.statSync(real);
  if (!stat.isFile()) throw new Error('Input path is not a regular file.');
  const realExt = path.extname(real).toLowerCase();
  if (!ALLOWED_MEDIA_EXTS.has(realExt)) {
    throw new Error(`Resolved symlink target has unsupported extension: ${realExt}`);
  }
  return { real, ext: realExt };
}

export async function processVideo({
  urlOrPath,
  outDir,
  targetLang = 'ko',
  sourceLang = 'auto',
  subtitleStyle = 'koen',
  rightsType = 'personal_study',
  glossaryText = '',
  llmProvider,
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
    // Hardened file check (VERIFY A22)
    const { real, ext } = validateLocalMediaFile(String(urlOrPath));
    const dst = safeJoin(workDir, `source${ext}`);
    fs.copyFileSync(real, dst);
    sourceUrl = `upload://${path.basename(real)}`;
    title = path.basename(real, ext);
    sourceKind = /\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i.test(ext) ? 'audio' : 'video';
  }

  const safeRights = ['own', 'licensed', 'personal_study'].includes(rightsType) ? rightsType : 'personal_study';
  const attr = buildSourceAttribution({ title, channel: sourceExtractor, source_url: isUrl ? sourceUrl : '', rights_type: safeRights }, targetLang);

  db.prepare(`
    INSERT INTO projects (
      id, title, channel, source_url, source_type, source_kind, source_extractor,
      source_lang, target_lang, subtitle_style, rights_type, attribution, glossary_text,
      status, stage, pct, work_dir, is_sample, owner_pid
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'queued', 0, ?, 0, ?)
  `).run(
    projectId, title, sourceExtractor, sourceUrl, isUrl ? sourceExtractor : 'upload', sourceKind, sourceExtractor,
    sourceLang, targetLang, subtitleStyle === 'ko' ? 'ko' : 'koen', safeRights, attr, String(glossaryText || ''),
    workDir, process.pid
  );

  const runRes = await runProjectPipeline(db, projectId, {
    providerOverride: llmProvider,
    whisperProviderOverride: whisperProvider,
  });

  const subs = readJsonSafe(path.join(workDir, 'subs.json'), { cues: [], meta: {} });
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  const outlineText = fs.existsSync(path.join(workDir, 'outline.txt')) ? fs.readFileSync(path.join(workDir, 'outline.txt'), 'utf8') : '';
  const doc = buildReaderDocument({ project, meta: subs.meta, cues: subs.cues, outlineText, targetLang });

  const writtenFiles = [];
  if (outDir) {
    if (mcpMode && !isWithinAllowedOutputRoot(outDir)) {
      throw new Error('Output directory must reside inside your home directory, workspace, or temp directory.');
    }
    const resolvedOut = path.resolve(outDir);
    fs.mkdirSync(resolvedOut, { recursive: true });
    const safeWrite = (name, content) => {
      const target = safeJoin(resolvedOut, name);
      if (mcpMode && fs.existsSync(target) && !/\.(srt|vtt|md|json|txt)$/i.test(name)) return;
      fs.writeFileSync(target, content, 'utf8');
      writtenFiles.push(target);
    };
    safeWrite('subtitles.srt', cuesToSrt(subs.cues, subtitleStyle));
    safeWrite('subtitles.vtt', cuesToVtt(subs.cues, subtitleStyle));
    safeWrite('study.md', formatReaderMarkdown({ project, doc, cues: subs.cues, uiLang: targetLang }));
    safeWrite('studydoc.json', JSON.stringify({ project: { id: project.id, title: project.title, attribution: project.attribution }, doc, cues: subs.cues }, null, 2));
  }

  return {
    projectId,
    title: project.title,
    cuesCount: runRes.cuesCount,
    chaptersCount: runRes.chaptersCount,
    motionScenes: runRes.motionScenes,
    stageTimings: runRes.stageTimings,
    writtenFiles,
  };
}

export function getTranscript({ projectId, format = 'json', db: customDb } = {}) {
  const db = customDb || createDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const subs = readJsonSafe(path.join(project.work_dir, 'subs.json'), { cues: [], meta: {} });
  const cues = subs?.cues || [];
  if (format === 'srt') return cuesToSrt(cues, project.subtitle_style);
  if (format === 'vtt') return cuesToVtt(cues, project.subtitle_style);
  if (format === 'txt') return cues.map((c) => `${String(c.ko || '').replace(/\n/g, ' ')}\n${c.en || ''}`).join('\n\n');
  return { id: project.id, title: project.title, attribution: project.attribution, cues };
}

export async function summarizeVideo({ projectId, uiLang, db: customDb } = {}) {
  const db = customDb || createDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const subs = readJsonSafe(path.join(project.work_dir, 'subs.json'), { cues: [], meta: {} });
  const outlineText = fs.existsSync(path.join(project.work_dir, 'outline.txt')) ? fs.readFileSync(path.join(project.work_dir, 'outline.txt'), 'utf8') : '';
  return buildLayeredSummary({
    project,
    meta: subs.meta,
    cues: subs.cues || [],
    outlineText,
    glossary: project.glossary_text,
    uiLang: uiLang || project.target_lang || 'ko',
  });
}

export async function askVideoQuestion({ projectId, question, uiLang, db: customDb } = {}) {
  const db = customDb || createDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const subs = readJsonSafe(path.join(project.work_dir, 'subs.json'), { cues: [], meta: {} });
  return answerProjectQuestion({
    question: String(question || ''),
    meta: subs.meta || { title: project.title, duration: project.duration },
    cues: subs.cues || [],
    uiLang: uiLang || project.target_lang || 'ko',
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
