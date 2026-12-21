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
import { getSetting, setSetting } from '../db.mjs';
import { safeJoin, sanitizePublicProject } from '../security.mjs';
import { enqueueProjectPipeline, execCmd, fetchSourceMetadata } from '../engine/pipeline.mjs';
import { getDueReviews, recordReviewResult } from '../engine/review.mjs';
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

  // R6 #1: SM-2 spaced-repetition daily review loop
  router.get('/review/due', (req, res) => {
    res.json(getDueReviews(db, { limit: Number(req.query.limit || 50) }));
  });

  router.post('/review/:noteId', (req, res) => {
    const q = Number(req.body?.quality);
    if (![0, 3, 4, 5].includes(q)) {
      return res.status(400).json({ error: 'quality must be 0 (Again), 3 (Hard), 4 (Good), or 5 (Easy).' });
    }
    const result = recordReviewResult(db, String(req.params.noteId), q);
    if (!result) return res.status(404).json({ error: 'Expression note not found.' });
    res.json(result);
  });

  // R6 #5: Local Motion-Graphics brand preset (font, accent, cardStyle)
  router.get('/motion-preset', (_req, res) => {
    let preset = { font: 'pretendard', accent: '#FF5A36', cardStyle: 'glass' };
    try {
      const raw = getSetting(db, 'motion_brand_preset', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') preset = { ...preset, ...parsed };
      }
    } catch {}
    res.json({ preset });
  });

  router.put('/motion-preset', (req, res) => {
    const b = req.body || {};
    const font = ['pretendard', 'system', 'serif'].includes(b.font) ? b.font : 'pretendard';
    const cardStyle = ['glass', 'paper', 'minimal'].includes(b.cardStyle) ? b.cardStyle : 'glass';
    const accent = /^#[0-9a-fA-F]{6}$/.test(String(b.accent || '')) ? String(b.accent) : '#FF5A36';
    const preset = { font, accent, cardStyle };
    setSetting(db, 'motion_brand_preset', JSON.stringify(preset));
    res.json({ ok: true, preset });
  });

  // R6 #4: Playlists & channels — inspect entries without downloading
  router.post('/playlist/inspect', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    const resolved = resolveSourceInput(rawUrl);
    if (!resolved.ok || (resolved.kind !== 'youtube-playlist' && !resolved.hasPlaylist)) {
      return res.status(400).json({ error: 'Please paste a valid YouTube playlist or channel URL.' });
    }
    try {
      const { stdout } = await execCmd(
        cfg.ytdlpBin,
        ['--no-warnings', '--flat-playlist', '--dump-single-json', '--playlist-end', '30', '--', resolved.originalUrl || resolved.canonicalUrl],
        { timeoutMs: 45000 },
      );
      const data = JSON.parse(stdout);
      const rawEntries = Array.isArray(data?.entries) ? data.entries : [];
      const entries = rawEntries
        .filter((e) => e && (e.id || e.url))
        .slice(0, 30)
        .map((e) => {
          const vidId = /^[a-zA-Z0-9_-]{11}$/.test(String(e.id || '')) ? String(e.id) : '';
          return {
            id: vidId || String(e.id || '').slice(0, 32),
            title: String(e.title || 'Untitled').slice(0, 140),
            channel: String(e.channel || e.uploader || data?.channel || data?.uploader || 'YouTube').slice(0, 80),
            duration: Number(e.duration || 0),
            url: vidId ? `https://www.youtube.com/watch?v=${vidId}` : String(e.url || ''),
          };
        })
        .filter((e) => /^https?:\/\//.test(e.url));
      res.json({ playlistTitle: String(data?.title || 'Playlist').slice(0, 120), entries });
    } catch (err) {
      res.status(502).json({ error: `Could not load playlist: ${err?.message || 'yt-dlp failed'}` });
    }
  });

  router.post('/playlist/queue', (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 20) : [];
    if (!items.length) return res.status(400).json({ error: 'Select at least one video to queue.' });
    const rightsType = String(req.body?.rightsType || '').trim();
    if (!ALLOWED_RIGHTS_TYPES.includes(rightsType)) {
      return res.status(400).json({ error: 'Please select a rights option before queuing.' });
    }
    const targetLang = VALID_LANG_CODES.has(req.body?.targetLang) ? req.body.targetLang : 'ko';
    const sourceLang = typeof req.body?.sourceLang === 'string' && /^[a-z-]{2,10}$/i.test(req.body.sourceLang) ? req.body.sourceLang : 'auto';
    const subtitleStyle = req.body?.subtitleStyle === 'ko' ? 'ko' : 'koen';
    const batchId = `batch_${crypto.randomBytes(4).toString('hex')}`;
    const created = [];
    for (const item of items) {
      const resolved = resolveSourceInput(String(item?.url || ''));
      if (!resolved.ok) continue;
      const projectId = `sd_${crypto.randomBytes(6).toString('hex')}`;
      const workDir = safeJoin(cfg.jobsDir, projectId);
      fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });
      const title = String(item?.title || `${resolved.label} (${resolved.sourceId})`).slice(0, 140);
      const channel = String(item?.channel || resolved.label).slice(0, 80);
      const duration = Math.max(0, Number(item?.duration || 0));
      const attribution = buildSourceAttribution({ title, channel, source_url: resolved.canonicalUrl, rights_type: rightsType }, targetLang);
      db.prepare(`
        INSERT INTO projects (
          id, title, channel, source_url, source_type, source_kind, source_extractor, source_id,
          duration, source_lang, target_lang, subtitle_style, rights_type, attribution,
          batch_id, status, stage, pct, work_dir, is_sample, owner_pid
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'queued', 2, ?, 0, ?)
      `).run(
        projectId, title, channel, resolved.canonicalUrl, resolved.kind,
        resolved.isAudioOnly ? 'audio' : 'video', resolved.extractor, resolved.sourceId,
        duration, sourceLang, targetLang, subtitleStyle, rightsType, attribution,
        batchId, workDir, process.pid
      );
      void enqueueProjectPipeline(db, projectId).catch(() => {});
      created.push(sanitizePublicProject(db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)));
    }
    res.status(201).json({ batchId, created });
  });

  router.get('/queue-status', (_req, res) => {
    const active = db.prepare(`
      SELECT * FROM projects
      WHERE deleted_at IS NULL AND (status IN ('queued', 'processing') OR (batch_id != '' AND updated_at >= datetime('now', '-30 minutes')))
      ORDER BY created_at DESC
      LIMIT 30
    `).all();
    const totalCount = active.length;
    const doneCount = active.filter((p) => p.status === 'completed').length;
    const failedCount = active.filter((p) => p.status === 'failed').length;
    const activeCount = active.filter((p) => p.status === 'queued' || p.status === 'processing').length;
    const overallPct = totalCount ? Math.round(active.reduce((s, p) => s + (p.status === 'completed' ? 100 : Number(p.pct || 0)), 0) / totalCount) : 0;
    res.json({ totalCount, doneCount, activeCount, failedCount, overallPct, items: active.map(sanitizePublicProject) });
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
