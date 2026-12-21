import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {
  ALLOWED_MEDIA_EXTS,
  ALLOWED_RIGHTS_TYPES,
  SUPPORTED_TARGET_LANGS,
  ensureDataDirs,
  getServerConfig,
} from '../config.mjs';
import { safeJoin, sanitizePublicProject } from '../security.mjs';
import { enqueueProjectPipeline, fetchSourceMetadata } from '../engine/pipeline.mjs';
import { resolveSourceInput } from '../engine/sources.mjs';
import { buildSourceAttribution, listAllExpressions, searchLibrary } from '../engine/study.mjs';

const VALID_LANG_CODES = new Set(SUPPORTED_TARGET_LANGS.map((l) => l.code));

export function createLibraryRouter(db) {
  const router = express.Router();
  const cfg = getServerConfig();
  ensureDataDirs(cfg.dataDir);

  const upload = multer({
    dest: cfg.uploadsDir,
    limits: { fileSize: cfg.maxUploadBytes, files: 1 },
    fileFilter(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (!ALLOWED_MEDIA_EXTS.has(ext)) {
        return cb(new Error('Unsupported media extension. Upload MP4, MOV, WebM, M4A, MP3, or WAV.'));
      }
      cb(null, true);
    },
  });

  router.get('/search', (req, res) => {
    const out = searchLibrary(db, {
      q: String(req.query.q || ''),
      page: Number(req.query.page || 1),
      pageSize: Number(req.query.pageSize || 30),
    });
    res.json(out);
  });

  router.get('/expressions', (req, res) => {
    const rows = listAllExpressions(db, { q: String(req.query.q || '') });
    res.json({ items: rows });
  });

  // Trash listing (soft-deleted items awaiting restore or permanent delete)
  router.get('/trash', (_req, res) => {
    const rows = db.prepare(`SELECT * FROM projects WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`).all();
    res.json({ items: rows.map(sanitizePublicProject) });
  });

  // Bulk add up to 20 URLs with explicit rights choice
  router.post('/bulk', async (req, res) => {
    const rawUrls = Array.isArray(req.body?.urls)
      ? req.body.urls
      : String(req.body?.text || '').split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
    const urls = [...new Set(rawUrls.map((u) => String(u || '').trim()).filter(Boolean))].slice(0, 20);
    if (!urls.length) return res.status(400).json({ error: 'Provide at least one URL.' });

    const rightsType = String(req.body?.rightsType || '').trim();
    if (!ALLOWED_RIGHTS_TYPES.includes(rightsType)) {
      return res.status(400).json({ error: 'Please select a rights option for bulk import.' });
    }
    const targetLang = VALID_LANG_CODES.has(req.body?.targetLang) ? req.body.targetLang : 'ko';
    const sourceLang = typeof req.body?.sourceLang === 'string' && /^[a-z-]{2,10}$/i.test(req.body.sourceLang) ? req.body.sourceLang : 'auto';
    const subtitleStyle = req.body?.subtitleStyle === 'ko' ? 'ko' : 'koen';

    const created = [];
    const skipped = [];
    for (const url of urls) {
      const resolved = resolveSourceInput(url);
      if (!resolved.ok) {
        skipped.push({ url, error: resolved.error });
        continue;
      }
      const projectId = `sd_${crypto.randomBytes(6).toString('hex')}`;
      const workDir = safeJoin(cfg.jobsDir, projectId);
      fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });
      let title = `${resolved.label} (${resolved.sourceId})`;
      let channel = resolved.label;
      let duration = 0;
      let thumbnailUrl = '';
      if (process.env.NODE_ENV !== 'test') {
        const quick = await fetchSourceMetadata(resolved.canonicalUrl).catch(() => null);
        if (quick?.title) {
          title = quick.title;
          channel = quick.channel || channel;
          duration = Number(quick.duration || 0);
          thumbnailUrl = quick.thumbnail || '';
        }
      }
      const attribution = buildSourceAttribution({ title, channel, source_url: resolved.canonicalUrl, rights_type: rightsType }, targetLang);
      db.prepare(`
        INSERT INTO projects (
          id, title, channel, source_url, source_type, source_kind, source_extractor, source_id,
          duration, thumbnail_url, source_lang, target_lang, subtitle_style, rights_type, attribution,
          status, stage, pct, work_dir, is_sample, owner_pid
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'queued', 2, ?, 0, ?)
      `).run(
        projectId, title, channel, resolved.canonicalUrl, resolved.kind,
        resolved.isAudioOnly ? 'audio' : 'video', resolved.extractor, resolved.sourceId,
        duration, thumbnailUrl, sourceLang, targetLang, subtitleStyle, rightsType, attribution,
        workDir, process.pid
      );
      void enqueueProjectPipeline(db, projectId).catch(() => {});
      created.push(sanitizePublicProject(db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)));
    }
    res.status(201).json({ created, skipped });
  });

  // Upload a local video/audio file (extension checked, never executed, random filename)
  router.post('/upload', (req, res) => {
    upload.single('file')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || 'Upload failed.' });
      const file = req.file;
      if (!file) return res.status(400).json({ error: 'No media file attached.' });

      const rightsType = String(req.body?.rightsType || '').trim();
      if (!ALLOWED_RIGHTS_TYPES.includes(rightsType)) {
        try { fs.rmSync(file.path, { force: true }); } catch {}
        return res.status(400).json({ error: 'Please select a rights option before uploading.' });
      }

      const targetLang = VALID_LANG_CODES.has(req.body?.targetLang) ? req.body.targetLang : 'ko';
      const sourceLang = typeof req.body?.sourceLang === 'string' && /^[a-z-]{2,10}$/i.test(req.body.sourceLang)
        ? req.body.sourceLang
        : 'auto';
      const ext = path.extname(file.originalname || '').toLowerCase();
      const projectId = `sd_${crypto.randomBytes(6).toString('hex')}`;
      const workDir = safeJoin(cfg.jobsDir, projectId);
      fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

      const destPath = safeJoin(workDir, `source${ext}`);
      try {
        fs.renameSync(file.path, destPath);
      } catch {
        fs.copyFileSync(file.path, destPath);
        try { fs.rmSync(file.path, { force: true }); } catch {}
      }

      const isAudio = /\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i.test(ext);
      const rawTitle = String(req.body?.title || path.basename(file.originalname, ext) || 'Uploaded media').trim().slice(0, 140);
      const channelCredit = String(req.body?.channel || req.body?.sourceCredit || '').trim().slice(0, 100) || 'Local file';
      const attribution = buildSourceAttribution({
        title: rawTitle,
        channel: channelCredit,
        source_url: '',
        rights_type: rightsType,
      }, targetLang);

      db.prepare(`
        INSERT INTO projects (
          id, title, channel, source_url, source_type, source_kind, source_extractor,
          source_lang, target_lang, subtitle_style, rights_type, attribution, glossary_text,
          status, stage, pct, work_dir, is_sample, has_local_video, owner_pid
        ) VALUES (?, ?, ?, ?, 'upload', ?, 'upload', ?, ?, 'koen', ?, ?, ?, 'queued', 'queued', 2, ?, 0, ?, ?)
      `).run(
        projectId, rawTitle, channelCredit, `upload://${path.basename(destPath)}`, isAudio ? 'audio' : 'video',
        sourceLang, targetLang, rightsType, attribution, String(req.body?.glossaryText || '').slice(0, 4000),
        workDir, isAudio ? 0 : 1, process.pid
      );

      void enqueueProjectPipeline(db, projectId).catch(() => {});
      const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
      res.status(201).json({ project: sanitizePublicProject(created) });
    });
  });

  return router;
}
