import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_ASPECT_RATIOS,
  ALLOWED_RIGHTS_TYPES,
  SUPPORTED_TARGET_LANGS,
  ensureDataDirs,
  getServerConfig,
} from '../config.mjs';
import {
  isValidProjectId,
  readJsonSafe,
  safeJoin,
  sanitizePublicProject,
  sendMediaFile,
} from '../security.mjs';
import { validateMotionDoc } from '../../packages/core/src/motion-stage.mjs';
import {
  answerProjectQuestion,
  buildLayeredSummary,
  buildReaderDocument,
  cuesToAss,
  cuesToSrt,
  cuesToVtt,
  formatDocumentExportHtml,
  formatReaderMarkdown,
  renderHtmlToPdf,
} from '../engine/documents.mjs';
import { generateMotionScenePlan, regenerateSingleMotionScene } from '../engine/motion-plan.mjs';
import { scoreShadowingAttempt } from '../engine/review.mjs';
import {
  enqueueBurnExport,
  enqueueMotionExport,
  enqueueProjectPipeline,
  execCmd,
  fetchSourceMetadata,
  retryProjectPipeline,
  subscribeProjectEvents,
} from '../engine/pipeline.mjs';
import { defaultJobQueue } from '../engine/queue.mjs';
import { resolveSourceInput } from '../engine/sources.mjs';
import {
  buildSourceAttribution,
  deleteStudyNote,
  formatAnkiCsv,
  formatStudyNotesHtml,
  formatStudyNotesMarkdown,
  listProjectNotes,
  lookupWordMeaning,
  upsertStudyNote,
} from '../engine/study.mjs';

const VALID_LANG_CODES = new Set(SUPPORTED_TARGET_LANGS.map((l) => l.code));

export function createProjectsRouter(db) {
  const router = express.Router();

  const loadProject = (req, res) => {
    const id = req.params.id;
    if (!isValidProjectId(id)) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return null;
    }
    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!row) {
      res.status(404).json({ error: 'Project not found.' });
      return null;
    }
    return row;
  };

  // List projects with real pagination (VERIFY LOW)
  router.get('/', (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.max(1, Math.min(100, Number(req.query.pageSize || 24)));
    const offset = (page - 1) * pageSize;
    const totalRow = db.prepare('SELECT COUNT(*) AS cnt FROM projects WHERE deleted_at IS NULL').get();
    const rows = db.prepare(
      `SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY CASE WHEN last_opened_at != '' THEN last_opened_at ELSE updated_at END DESC, created_at DESC LIMIT ? OFFSET ?`
    ).all(pageSize, offset);
    res.json({
      total: Number(totalRow?.cnt || 0),
      page,
      pageSize,
      items: rows.map(sanitizePublicProject),
    });
  });

  // Create new project from URL
  router.post('/', async (req, res) => {
    const body = req.body || {};
    const url = String(body.url || '').trim();
    const resolved = resolveSourceInput(url);
    if (!resolved.ok) {
      return res.status(400).json({ error: resolved.error, code: resolved.code });
    }

    const rightsType = String(body.rightsType || '').trim();
    if (!ALLOWED_RIGHTS_TYPES.includes(rightsType)) {
      return res.status(400).json({ error: 'Please select how you have rights to study this video.' });
    }

    // Validate aspectRatios whitelist strictly (VERIFY A23)
    const rawAspects = Array.isArray(body.aspectRatios) ? body.aspectRatios : ['16:9'];
    const aspectRatios = rawAspects.filter((a) => typeof a === 'string' && ALLOWED_ASPECT_RATIOS.includes(a));
    if (!aspectRatios.length) {
      return res.status(400).json({ error: 'aspectRatios must contain only 16:9, 9:16, or 1:1.' });
    }

    const targetLang = VALID_LANG_CODES.has(body.targetLang) ? body.targetLang : 'ko';
    const sourceLang = typeof body.sourceLang === 'string' && /^[a-z-]{2,10}$/i.test(body.sourceLang) ? body.sourceLang : 'auto';
    const subtitleStyle = body.subtitleStyle === 'ko' ? 'ko' : 'koen';
    const glossaryText = String(body.glossaryText || '').slice(0, 4000);

    const cfg = getServerConfig();
    const { jobsDir } = ensureDataDirs(cfg.dataDir);
    const projectId = `sd_${crypto.randomBytes(6).toString('hex')}`;
    const workDir = safeJoin(jobsDir, projectId);
    fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

    // Fetch real title/duration quickly before queuing when possible (avoid generic placeholder IDs)
    let title = String(body.title || '').trim() || `${resolved.label} (${resolved.sourceId})`;
    let channel = resolved.label;
    let duration = 0;
    let thumbnailUrl = '';
    if (body.skipMetaProbe !== true && process.env.NODE_ENV !== 'test') {
      const quickMeta = await fetchSourceMetadata(resolved.canonicalUrl);
      if (quickMeta?.title) {
        title = quickMeta.title;
        channel = quickMeta.channel || channel;
        duration = Number(quickMeta.duration || 0);
        thumbnailUrl = quickMeta.thumbnail || '';
      }
    }

    const attribution = buildSourceAttribution({
      title,
      channel,
      source_url: resolved.canonicalUrl,
      rights_type: rightsType,
    }, targetLang);

    db.prepare(`
      INSERT INTO projects (
        id, title, channel, source_url, source_type, source_kind, source_extractor, source_id,
        duration, thumbnail_url, source_lang, target_lang, subtitle_style, rights_type, attribution,
        glossary_text, status, stage, pct, work_dir, is_sample, owner_pid
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'queued', 2, ?, 0, ?)
    `).run(
      projectId, title, channel, resolved.canonicalUrl, resolved.kind,
      resolved.isAudioOnly ? 'audio' : 'video', resolved.extractor, resolved.sourceId,
      duration, thumbnailUrl, sourceLang, targetLang, subtitleStyle, rightsType, attribution,
      glossaryText, workDir, process.pid
    );

    void enqueueProjectPipeline(db, projectId).catch(() => {});
    const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    res.status(201).json({ project: sanitizePublicProject(created) });
  });

  // Import previously exported studydoc.json (with strict validation of motion.json — VERIFY A12)
  router.post('/import', (req, res) => {
    const body = req.body || {};
    const title = String(body.project?.title || body.title || 'Imported Study').trim().slice(0, 140);
    const cues = Array.isArray(body.cues) ? body.cues.slice(0, 10000).map((c) => ({
      start: Math.max(0, Number(c?.start || 0)),
      end: Math.max(0, Number(c?.end || c?.start || 0)),
      ko: String(c?.ko || '').slice(0, 500),
      en: String(c?.en || '').slice(0, 500),
    })) : [];
    if (!cues.length) {
      return res.status(400).json({ error: 'Import JSON must contain at least one cue.' });
    }
    const rightsType = ALLOWED_RIGHTS_TYPES.includes(body.project?.rights_type) ? body.project.rights_type : 'personal_study';
    const duration = Math.max(Number(body.project?.duration || 0), Number(cues.at(-1)?.end || 60));
    const targetLang = VALID_LANG_CODES.has(body.project?.target_lang) ? body.project.target_lang : 'ko';
    const motion = validateMotionDoc(body.motion || [], { duration, maxScenes: 24 });

    const cfg = getServerConfig();
    const { jobsDir } = ensureDataDirs(cfg.dataDir);
    const projectId = `sd_${crypto.randomBytes(6).toString('hex')}`;
    const workDir = safeJoin(jobsDir, projectId);
    fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

    const meta = { title, channel: String(body.project?.channel || 'Imported').slice(0, 80), duration, sourceLang: 'auto', targetLang };
    fs.writeFileSync(path.join(workDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subs.json'), JSON.stringify({ id: projectId, meta, cues }, null, 1), 'utf8');
    fs.writeFileSync(path.join(workDir, 'motion.json'), JSON.stringify(motion, null, 2), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subtitles.srt'), cuesToSrt(cues, 'koen'), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subtitles.vtt'), cuesToVtt(cues, 'koen'), 'utf8');
    const chapters = Array.isArray(body.doc?.chapters) ? body.doc.chapters : [];
    if (chapters.length) {
      const outlineLines = ['[Chapters]', ...chapters.map((ch) => `${Number(ch?.start || 0)}|${String(ch?.title || '').trim()}|${String(ch?.note || '').trim()}`)];
      fs.writeFileSync(path.join(workDir, 'outline.txt'), outlineLines.join('\n'), 'utf8');
    }

    const attribution = buildSourceAttribution({ title, channel: meta.channel, source_url: String(body.project?.source_url || ''), rights_type: rightsType }, targetLang);
    db.prepare(`
      INSERT INTO projects (
        id, title, channel, source_url, source_type, source_kind, source_extractor,
        duration, source_lang, target_lang, subtitle_style, rights_type, attribution,
        status, stage, pct, done_count, total_count, eta_sec, work_dir, is_sample, has_local_video
      ) VALUES (?, ?, ?, ?, 'import', 'video', 'import', ?, 'auto', ?, 'koen', ?, ?, 'completed', 'done', 100, ?, ?, 0, ?, 0, 0)
    `).run(projectId, title, meta.channel, String(body.project?.source_url || ''), duration, targetLang, rightsType, attribution, cues.length, cues.length, workDir);

    const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    res.status(201).json({ project: sanitizePublicProject(created) });
  });

  // Resolve URL preview without creating a job
  router.post('/resolve', (req, res) => {
    const resolved = resolveSourceInput(String(req.body?.url || ''));
    res.json(resolved);
  });

  // Full project bundle for the Study + Motion Mix screen
  router.get('/:id', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    db.prepare(`UPDATE projects SET last_opened_at = datetime('now') WHERE id = ?`).run(row.id);

    const uiLang = String(req.query.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    const meta = readJsonSafe(path.join(row.work_dir, 'meta.json'), {
      title: row.title,
      channel: row.channel,
      duration: row.duration,
      sourceLang: row.source_lang,
      targetLang: row.target_lang,
    });
    const subs = readJsonSafe(path.join(row.work_dir, 'subs.json'), { cues: [] });
    const cues = Array.isArray(subs?.cues) ? subs.cues : [];
    const outlinePath = path.join(row.work_dir, 'outline.txt');
    const outlineText = fs.existsSync(outlinePath) ? fs.readFileSync(outlinePath, 'utf8') : '';
    const readerDoc = buildReaderDocument({ project: row, meta, cues, outlineText, targetLang: row.target_lang || uiLang });
    const motionRaw = readJsonSafe(path.join(row.work_dir, 'motion.json'), []);
    const motion = validateMotionDoc(motionRaw, { duration: Math.max(20, Number(meta?.duration || row.duration || 60)) });
    const notes = listProjectNotes(db, row.id);
    const quality = readJsonSafe(path.join(row.work_dir, 'quality_report.json'), null);

    let stageTimings = {};
    try { stageTimings = JSON.parse(row.stage_timings_json || '{}'); } catch {}

    const hasExport16 = fs.existsSync(path.join(row.work_dir, 'motion_mix_16x9.mp4'));
    const hasExport9 = fs.existsSync(path.join(row.work_dir, 'motion_mix_9x16.mp4'));
    const hasBurnMp4 = fs.existsSync(path.join(row.work_dir, 'subtitled_burn.mp4'));

    res.json({
      project: { ...sanitizePublicProject(row), stageTimings, hasExport16, hasExport9, hasBurnMp4 },
      meta,
      cues,
      readerDoc,
      motion,
      notes,
      quality,
    });
  });

  // Soft-delete moves project to Trash; ?hard=1 permanently deletes files and row.
  router.delete('/:id', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    if (row.is_sample && req.query.hard !== '1') {
      return res.status(400).json({ error: 'Sample project cannot be deleted.' });
    }
    const hard = req.query.hard === '1' || Boolean(row.deleted_at);
    if (!hard) {
      await defaultJobQueue.cancelAndWait(row.id);
      db.prepare(`UPDATE projects SET deleted_at = datetime('now'), owner_pid = NULL, updated_at = datetime('now') WHERE id = ?`).run(row.id);
      return res.json({ ok: true, trashed: true });
    }
    await defaultJobQueue.cancelAndWait(row.id);
    const cfg = getServerConfig();
    try {
      const target = safeJoin(cfg.jobsDir, path.basename(row.work_dir));
      if (path.resolve(row.work_dir) === target && fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    } catch {}
    db.prepare('DELETE FROM projects WHERE id = ?').run(row.id);
    res.json({ ok: true, deleted: true });
  });

  router.post('/:id/restore', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    db.prepare(`UPDATE projects SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ?`).run(row.id);
    res.json({ ok: true });
  });

  router.post('/:id/cancel', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    await defaultJobQueue.cancelAndWait(row.id);
    db.prepare(`UPDATE projects SET status = 'cancelled', stage = 'cancelled', owner_pid = NULL, updated_at = datetime('now') WHERE id = ?`).run(row.id);
    res.json({ ok: true });
  });

  router.post('/:id/retry', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    void retryProjectPipeline(db, row.id).catch(() => {});
    res.json({ ok: true, status: 'queued' });
  });

  router.post('/:id/progress', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const pos = Math.max(0, Number(req.body?.playbackPos || 0));
    const pct = Math.max(0, Math.min(100, Number(req.body?.studyProgressPct || 0)));
    db.prepare(`UPDATE projects SET playback_pos = ?, study_progress_pct = MAX(study_progress_pct, ?), last_opened_at = datetime('now') WHERE id = ?`).run(pos, pct, row.id);
    res.json({ ok: true });
  });

  // SSE live progress events
  router.get('/:id/events', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (payload) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    let stageTimings = {};
    try { stageTimings = JSON.parse(row.stage_timings_json || '{}'); } catch {}
    send({
      id: row.id,
      status: row.status,
      stage: row.stage,
      pct: row.pct,
      done: row.done_count,
      total: row.total_count,
      etaSec: row.eta_sec,
      subSource: row.sub_source,
      stageTimings,
      error: row.error_msg,
      title: row.title,
      duration: row.duration,
    });

    const unsub = subscribeProjectEvents(row.id, send);
    const keepAlive = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 15000);
    req.on('close', () => {
      clearInterval(keepAlive);
      unsub();
    });
  });

  // Summary (read-only GET; refresh is POST per VERIFY A13)
  router.get('/:id/summary', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const uiLang = String(req.query.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    const meta = readJsonSafe(path.join(row.work_dir, 'meta.json'), { title: row.title, duration: row.duration });
    const subs = readJsonSafe(path.join(row.work_dir, 'subs.json'), { cues: [] });
    const outlinePath = path.join(row.work_dir, 'outline.txt');
    const outlineText = fs.existsSync(outlinePath) ? fs.readFileSync(outlinePath, 'utf8') : '';
    const summary = await buildLayeredSummary({
      project: row,
      meta,
      cues: subs?.cues || [],
      outlineText,
      glossary: row.glossary_text,
      refresh: false,
      uiLang,
    });
    res.json({ summary });
  });

  router.post('/:id/summary/refresh', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const uiLang = String(req.body?.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    const meta = readJsonSafe(path.join(row.work_dir, 'meta.json'), { title: row.title, duration: row.duration });
    const subs = readJsonSafe(path.join(row.work_dir, 'subs.json'), { cues: [] });
    const outlinePath = path.join(row.work_dir, 'outline.txt');
    const outlineText = fs.existsSync(outlinePath) ? fs.readFileSync(outlinePath, 'utf8') : '';
    const summary = await buildLayeredSummary({
      project: row,
      meta,
      cues: subs?.cues || [],
      outlineText,
      glossary: row.glossary_text,
      refresh: true,
      uiLang,
    });
    res.json({ summary });
  });

  router.post('/:id/ask', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const question = String(req.body?.question || '').trim();
    const uiLang = String(req.body?.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    const meta = readJsonSafe(path.join(row.work_dir, 'meta.json'), { title: row.title, duration: row.duration });
    const subs = readJsonSafe(path.join(row.work_dir, 'subs.json'), { cues: [] });
    try {
      const answer = await answerProjectQuestion({ question, meta, cues: subs?.cues || [], uiLang });
      res.json(answer);
    } catch (err) {
      res.status(502).json({ error: err?.message || 'Q&A failed.' });
    }
  });

  // Notes CRUD
  router.get('/:id/notes', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    res.json({ notes: listProjectNotes(db, row.id) });
  });

  router.post('/:id/notes', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const b = req.body || {};
    const note = upsertStudyNote(db, {
      id: b.id,
      projectId: row.id,
      cueIndex: Number(b.cueIndex || 0),
      startSec: Number(b.startSec || 0),
      endSec: Number(b.endSec || 0),
      highlightColor: String(b.highlightColor || ''),
      memo: String(b.memo || ''),
      phraseSrc: String(b.phraseSrc || ''),
      phraseDst: String(b.phraseDst || ''),
      sourceText: String(b.sourceText || ''),
      targetText: String(b.targetText || ''),
    });
    res.status(201).json({ note });
  });

  router.delete('/:id/notes/:noteId', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    deleteStudyNote(db, row.id, String(req.params.noteId));
    res.json({ ok: true });
  });

  router.post('/:id/lookup', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    try {
      const result = await lookupWordMeaning({
        term: String(req.body?.term || ''),
        contextSrc: String(req.body?.contextSrc || ''),
        contextDst: String(req.body?.contextDst || ''),
        workDir: row.work_dir,
        uiLang: String(req.body?.lang || row.target_lang || 'ko'),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err?.message || 'Lookup failed.' });
    }
  });

  // Update cue translation inline
  router.put('/:id/cues/:idx', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const idx = Number(req.params.idx);
    const subsPath = path.join(row.work_dir, 'subs.json');
    const subs = readJsonSafe(subsPath, null);
    if (!subs || !Array.isArray(subs.cues) || !Number.isInteger(idx) || idx < 0 || idx >= subs.cues.length) {
      return res.status(404).json({ error: 'Cue not found.' });
    }
    const newKo = String(req.body?.ko ?? subs.cues[idx].ko).slice(0, 400);
    subs.cues[idx] = { ...subs.cues[idx], ko: newKo };
    fs.writeFileSync(subsPath, JSON.stringify(subs, null, 1), 'utf8');
    fs.writeFileSync(path.join(row.work_dir, 'subtitles.srt'), cuesToSrt(subs.cues, row.subtitle_style), 'utf8');
    fs.writeFileSync(path.join(row.work_dir, 'subtitles.vtt'), cuesToVtt(subs.cues, row.subtitle_style), 'utf8');
    res.json({ ok: true, cue: subs.cues[idx] });
  });

  // Motion-Graphics Mix API
  router.get('/:id/motion', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const raw = readJsonSafe(path.join(row.work_dir, 'motion.json'), []);
    const scenes = validateMotionDoc(raw, { duration: Math.max(20, Number(row.duration || 60)) });
    res.json({ scenes, canExport: row.rights_type !== 'personal_study', rightsType: row.rights_type });
  });

  router.put('/:id/motion', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const scenes = validateMotionDoc(req.body?.scenes ?? req.body, {
      duration: Math.max(20, Number(row.duration || 60)),
      maxScenes: 24,
    });
    fs.writeFileSync(path.join(row.work_dir, 'motion.json'), JSON.stringify(scenes, null, 2), 'utf8');
    res.json({ ok: true, scenes });
  });

  router.post('/:id/motion/generate', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const meta = readJsonSafe(path.join(row.work_dir, 'meta.json'), { title: row.title, duration: row.duration });
    const subs = readJsonSafe(path.join(row.work_dir, 'subs.json'), { cues: [] });
    const lang = String(req.body?.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    const scenes = await generateMotionScenePlan({ meta, cues: subs?.cues || [], lang });
    fs.writeFileSync(path.join(row.work_dir, 'motion.json'), JSON.stringify(scenes, null, 2), 'utf8');
    res.json({ ok: true, scenes });
  });

  // R6 #5: Regenerate a single motion-graphics scene in place
  router.post('/:id/motion/remake/:sceneId', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const meta = readJsonSafe(path.join(row.work_dir, 'meta.json'), { title: row.title, duration: row.duration });
    const subs = readJsonSafe(path.join(row.work_dir, 'subs.json'), { cues: [] });
    const raw = readJsonSafe(path.join(row.work_dir, 'motion.json'), []);
    const scenes = validateMotionDoc(raw, { duration: Math.max(20, Number(meta?.duration || row.duration || 60)) });
    const idx = scenes.findIndex((s) => s.id === req.params.sceneId);
    if (idx < 0) return res.status(404).json({ error: 'Scene not found.' });
    const lang = String(req.body?.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    const nextScene = await regenerateSingleMotionScene({ meta, cues: subs?.cues || [], scene: scenes[idx], lang });
    scenes[idx] = nextScene;
    fs.writeFileSync(path.join(row.work_dir, 'motion.json'), JSON.stringify(scenes, null, 2), 'utf8');
    res.json({ ok: true, scene: nextScene, scenes });
  });

  // R6 #2: Local-only Shadowing mode check (Whisper compares recorded audio vs original line; temp files always deleted)
  const shadowCfg = getServerConfig();
  ensureDataDirs(shadowCfg.dataDir);
  const shadowUpload = multer({ dest: shadowCfg.uploadsDir, limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
  router.post('/:id/shadowing/check', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    shadowUpload.single('audio')(req, res, async (err) => {
      if (err) return res.status(400).json({ error: err.message || 'Audio upload failed.' });
      const expectedText = String(req.body?.expectedText || '').trim().slice(0, 400);
      if (!expectedText) {
        if (req.file?.path) try { fs.rmSync(req.file.path, { force: true }); } catch {}
        return res.status(400).json({ error: 'expectedText is required.' });
      }
      // Deterministic mock fallback for automated tests (when spokenOverride is provided in test mode)
      if (process.env.NODE_ENV === 'test' && typeof req.body?.spokenText === 'string') {
        if (req.file?.path) try { fs.rmSync(req.file.path, { force: true }); } catch {}
        return res.json(scoreShadowingAttempt(expectedText, req.body.spokenText));
      }
      if (!req.file?.path) return res.status(400).json({ error: 'No audio recording attached.' });
      const tmpWav = `${req.file.path}.wav`;
      const tmpJson = `${req.file.path}.json`;
      try {
        const cfg = getServerConfig();
        await execCmd(cfg.ffmpegBin, ['-y', '-i', req.file.path, '-vn', '-ar', '16000', '-ac', '1', tmpWav], { timeoutMs: 30000 });
        const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'engine', 'transcribe.py');
        const pyEnv = {
          ...process.env,
          WHISPER_PROVIDER: cfg.whisperProvider || 'auto',
          WHISPER_MODEL: cfg.whisperModel,
          SOURCE_LANG: row.source_lang || 'auto',
        };
        await execCmd(cfg.pythonBin, [scriptPath, tmpWav, tmpJson], { env: pyEnv, timeoutMs: 60000 });
        const segs = readJsonSafe(tmpJson, []) || [];
        const spoken = segs.map((s) => s?.text || s?.en || '').join(' ').trim();
        res.json(scoreShadowingAttempt(expectedText, spoken));
      } catch (e) {
        res.status(503).json({ error: `Local speech check unavailable: ${e?.message || 'Whisper not ready'}` });
      } finally {
        for (const f of [req.file.path, tmpWav, tmpJson]) {
          try { fs.rmSync(f, { force: true }); } catch {}
        }
      }
    });
  });

  router.post('/:id/motion/export', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    // Server-side rights gate (R6 LEGAL)
    if (row.rights_type === 'personal_study') {
      return res.status(403).json({
        error: 'Export is disabled for personal-study sources. Switch to in-app preview, or use a video you own or have a license for.',
      });
    }
    const aspect = String(req.body?.aspect || '16:9');
    if (!['16:9', '9:16'].includes(aspect)) {
      return res.status(400).json({ error: 'aspect must be 16:9 or 9:16.' });
    }
    const lang = String(req.body?.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    try {
      void enqueueMotionExport(db, row.id, { aspect, lang }).catch(() => {});
      res.status(202).json({ ok: true, aspect, status: 'queued' });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err?.message || 'Export failed.' });
    }
  });

  router.get('/:id/motion/download/:aspect', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    if (row.rights_type === 'personal_study') {
      return res.status(403).json({ error: 'Export is disabled for personal-study sources.' });
    }
    const aspect = req.params.aspect;
    if (aspect !== '16x9' && aspect !== '9x16') {
      return res.status(400).json({ error: 'Invalid export variant.' });
    }
    const filePath = safeJoin(row.work_dir, `motion_mix_${aspect}.mp4`);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Export file not ready.' });
    res.setHeader('Content-Disposition', `attachment; filename="${row.id}-${aspect}.mp4"`);
    sendMediaFile(req, res, filePath, 'video/mp4');
  });

  // Restored rights-gated subtitle burn-in MP4 export
  router.post('/:id/burn', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    if (row.rights_type === 'personal_study') {
      return res.status(403).json({ error: 'Subtitle burn-in is disabled for personal-study sources.' });
    }
    const aspect = String(req.body?.aspect || '16:9');
    if (!['16:9', '9:16'].includes(aspect)) {
      return res.status(400).json({ error: 'aspect must be 16:9 or 9:16.' });
    }
    const lang = String(req.body?.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    try {
      void enqueueBurnExport(db, row.id, { aspect, lang }).catch(() => {});
      res.status(202).json({ ok: true, status: 'queued' });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err?.message || 'Burn export failed.' });
    }
  });

  router.get('/:id/burn/download', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    if (row.rights_type === 'personal_study') {
      return res.status(403).json({ error: 'Subtitle burn-in is disabled for personal-study sources.' });
    }
    const filePath = safeJoin(row.work_dir, 'subtitled_burn.mp4');
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Burned MP4 not ready.' });
    res.setHeader('Content-Disposition', `attachment; filename="${row.id}-subtitled.mp4"`);
    sendMediaFile(req, res, filePath, 'video/mp4');
  });

  // Safe media & export downloads
  router.get('/:id/media', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const candidate = ['source.mp4', 'source.mov', 'source.webm', 'source.mkv', 'source.m4a', 'source.mp3', 'source.wav']
      .map((f) => safeJoin(row.work_dir, f))
      .find((p) => fs.existsSync(p));
    if (!candidate) return res.status(404).json({ error: 'No local media file.' });
    const ext = path.extname(candidate).toLowerCase();
    const mime =
      ext === '.mp4' ? 'video/mp4' :
      ext === '.webm' ? 'video/webm' :
      ext === '.mov' ? 'video/quicktime' :
      ext === '.mp3' ? 'audio/mpeg' :
      ext === '.m4a' ? 'audio/mp4' :
      ext === '.wav' ? 'audio/wav' : 'application/octet-stream';
    sendMediaFile(req, res, candidate, mime);
  });

  router.get('/:id/thumb', (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const p = safeJoin(row.work_dir, 'thumb.jpg');
    if (!fs.existsSync(p)) return res.status(404).end();
    sendMediaFile(req, res, p, 'image/jpeg');
  });

  router.get('/:id/export/:format', async (req, res) => {
    const row = loadProject(req, res);
    if (!row) return;
    const format = String(req.params.format || '').toLowerCase();
    const uiLang = String(req.query.lang || row.target_lang || 'ko').startsWith('en') ? 'en' : 'ko';
    const subs = readJsonSafe(path.join(row.work_dir, 'subs.json'), { cues: [], meta: {} });
    const cues = subs?.cues || [];
    const outlinePath = path.join(row.work_dir, 'outline.txt');
    const outlineText = fs.existsSync(outlinePath) ? fs.readFileSync(outlinePath, 'utf8') : '';
    const doc = buildReaderDocument({ project: row, meta: subs.meta, cues, outlineText, targetLang: row.target_lang || uiLang });
    const notes = listProjectNotes(db, row.id);

    if (format === 'srt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${row.id}.srt"`);
      return res.send(cuesToSrt(cues, row.subtitle_style));
    }
    if (format === 'vtt') {
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${row.id}.vtt"`);
      return res.send(cuesToVtt(cues, row.subtitle_style));
    }
    if (format === 'ass') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${row.id}.ass"`);
      return res.send(cuesToAss(cues, { title: row.title, style: row.subtitle_style }));
    }
    if (format === 'md') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${row.id}-transcript.md"`);
      return res.send(formatReaderMarkdown({ project: row, doc, cues, uiLang }));
    }
    if (format === 'notes-md') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${row.id}-notes.md"`);
      return res.send(formatStudyNotesMarkdown({ project: row, notes, uiLang }));
    }
    if (format === 'anki') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${row.id}-anki.csv"`);
      return res.send(formatAnkiCsv({ project: row, notes, uiLang }));
    }
    if (format === 'pdf' || format === 'notes-pdf') {
      try {
        const html = format === 'pdf'
          ? formatDocumentExportHtml({ project: row, doc, uiLang })
          : formatStudyNotesHtml({ project: row, notes, uiLang });
        const pdf = await renderHtmlToPdf(html);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${row.id}-${format}.pdf"`);
        return res.send(pdf);
      } catch (err) {
        return res.status(503).json({ error: `PDF export unavailable: ${err?.message || 'Chrome missing'}` });
      }
    }
    if (format === 'audio') {
      if (row.rights_type === 'personal_study') {
        return res.status(403).json({ error: 'Audio download is disabled for personal-study sources.' });
      }
      const existingAudio = ['audio.mp3', 'source.mp3', 'source.m4a', 'source.wav', 'audio.wav']
        .map((f) => safeJoin(row.work_dir, f))
        .find((p) => fs.existsSync(p));
      let outAudio = existingAudio && existingAudio.endsWith('.mp3') ? existingAudio : safeJoin(row.work_dir, 'audio.mp3');
      if (!fs.existsSync(outAudio)) {
        const localMedia = ['source.mp4', 'source.mov', 'source.webm', 'source.mkv', 'source.m4a', 'source.wav', 'audio.wav']
          .map((f) => safeJoin(row.work_dir, f))
          .find((p) => fs.existsSync(p));
        if (!localMedia) return res.status(404).json({ error: 'No local media file available to extract audio.' });
        const cfg = getServerConfig();
        try {
          await execCmd(cfg.ffmpegBin, ['-y', '-i', localMedia, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', outAudio], { cwd: row.work_dir, timeoutMs: 120000 });
        } catch (err) {
          return res.status(500).json({ error: err?.message || 'Audio extraction failed.' });
        }
      }
      res.setHeader('Content-Disposition', `attachment; filename="${row.id}.mp3"`);
      return sendMediaFile(req, res, outAudio, 'audio/mpeg');
    }
    return res.status(400).json({ error: 'Unsupported export format.' });
  });

  return router;
}
