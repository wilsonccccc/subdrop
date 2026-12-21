import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { getServerConfig } from '../config.mjs';
import {
  isProcessAlive,
  parseSqliteUtc,
  readJsonSafe,
  safeJoin,
  validateSafeHttpUrl,
} from '../security.mjs';
import { fetchYoutubeCaptionsFast } from './captions.mjs';
import { exportBurnedSubtitlesMp4 } from './caption-export.mjs';
import { buildReaderDocument, cuesToAss, cuesToSrt, cuesToVtt } from './documents.mjs';
import { normalizeAndAuditCues } from './quality.mjs';
import { defaultJobQueue } from './queue.mjs';
import {
  buildAudioFormatSelector,
  buildVideoFormatSelector,
  classifyDownloadError,
  resolveSourceInput,
} from './sources.mjs';
import { buildSourceAttribution } from './study.mjs';
import { normalizeCueIds } from './validate.mjs';

const eventSubscribers = new Map();

export function subscribeProjectEvents(projectId, handler) {
  let set = eventSubscribers.get(projectId);
  if (!set) {
    set = new Set();
    eventSubscribers.set(projectId, set);
  }
  set.add(handler);
  return () => {
    set.delete(handler);
    if (!set.size) eventSubscribers.delete(projectId);
  };
}

export function emitProjectEvent(projectId, payload) {
  const set = eventSubscribers.get(projectId);
  if (!set) return;
  for (const fn of set) {
    try { fn(payload); } catch {}
  }
}

export function execCmd(cmd, args, { cwd, env, signal, timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Job cancelled'));
    const child = spawn(cmd, args, { cwd, env: env || process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGTERM'); } catch {}
      cleanup();
      reject(new Error('Job cancelled'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGTERM'); } catch {}
      cleanup();
      reject(new Error(`${path.basename(cmd)} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Failed to execute ${path.basename(cmd)}: ${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(cmd)} exited ${code}: ${(stderr || stdout).slice(-500)}`));
    });
  });
}

function ytdlpBaseArgs(cfg) {
  const args = ['--no-warnings', '--no-playlist'];
  if (cfg.ytdlpCookiesFromBrowser) {
    args.push('--cookies-from-browser', cfg.ytdlpCookiesFromBrowser);
  }
  return args;
}

/**
 * Streams a direct media URL to disk with redirect SSRF validation, timeout, and hard byte cap (VERIFY A9).
 */
export async function downloadDirectMedia(rawUrl, outPath, {
  maxBytes,
  timeoutMs = 180000,
  signal,
  allowLoopback = false,
} = {}) {
  const cfg = getServerConfig();
  const limit = Number(maxBytes || cfg.maxDirectDownloadBytes);
  let curUrl = String(rawUrl);

  for (let hop = 0; hop <= 5; hop++) {
    const safeUrl = await validateSafeHttpUrl(curUrl, { allowLoopback, resolveDns: !allowLoopback });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error('Download timed out')), timeoutMs);
    const onAbort = () => ac.abort(signal?.reason || new Error('Job cancelled'));
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await fetch(safeUrl, { redirect: 'manual', signal: ac.signal });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error('Redirect without Location header');
        curUrl = new URL(loc, safeUrl).toString();
        continue;
      }
      if (!res.ok || !res.body) throw new Error(`Direct media HTTP ${res.status}`);
      const contentLen = Number(res.headers.get('content-length') || 0);
      if (contentLen > limit) {
        throw new Error(`File exceeds maximum allowed download size (${Math.round(limit / 1024 / 1024)} MB)`);
      }

      let bytes = 0;
      const tmpPath = `${outPath}.part`;
      const nodeReadable = Readable.fromWeb(res.body);
      nodeReadable.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > limit) {
          nodeReadable.destroy(new Error(`Download exceeded ${Math.round(limit / 1024 / 1024)} MB limit`));
        }
      });
      await streamPipeline(nodeReadable, fs.createWriteStream(tmpPath));
      fs.renameSync(tmpPath, outPath);
      return { bytes };
    } catch (err) {
      try { fs.rmSync(`${outPath}.part`, { force: true }); } catch {}
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error('Too many redirects');
}

export async function downloadWithFormatFallback({
  url,
  workDir,
  selector,
  outTemplate,
  signal,
  execFn = execCmd,
  cfg = getServerConfig(),
}) {
  const base = ytdlpBaseArgs(cfg);
  try {
    await execFn(cfg.ytdlpBin, [...base, '-f', selector, '-o', outTemplate, '--', url], { cwd: workDir, signal });
    return { usedFallback: false, selector };
  } catch (firstErr) {
    if (signal?.aborted) throw firstErr;
    try {
      for (const f of fs.readdirSync(workDir)) {
        if (f.endsWith('.part') || f.endsWith('.ytdl')) fs.rmSync(path.join(workDir, f), { force: true });
      }
    } catch {}
    await execFn(cfg.ytdlpBin, [...base, '-f', 'ba/b', '-o', outTemplate, '--', url], { cwd: workDir, signal });
    return { usedFallback: true, selector: 'ba/b' };
  }
}

export async function fetchSourceMetadata(url, { cfg = getServerConfig(), signal, execFn = execCmd } = {}) {
  const res = resolveSourceInput(url);
  if (!res.ok) return null;
  if (res.kind === 'direct') {
    const baseName = path.basename(new URL(res.canonicalUrl).pathname) || 'Media';
    return {
      title: decodeURIComponent(baseName).replace(/\.[a-z0-9]+$/i, '') || res.label,
      channel: res.label,
      duration: 0,
      thumbnail: '',
      extractor: res.extractor,
    };
  }
  try {
    const { stdout } = await execFn(
      cfg.ytdlpBin,
      [...ytdlpBaseArgs(cfg), '--dump-single-json', '--skip-download', '--', res.canonicalUrl],
      { signal, timeoutMs: 30000 }
    );
    const info = JSON.parse(stdout);
    return {
      title: String(info.title || res.label),
      channel: String(info.channel || info.uploader || res.label),
      duration: Number(info.duration || 0),
      thumbnail: String(info.thumbnail || ''),
      language: String(info.language || ''),
      extractor: String(info.extractor_key || res.extractor),
      info,
    };
  } catch {
    return null;
  }
}

export async function prepareAudioAndMeta({
  url,
  workDir,
  sourceLang = 'auto',
  signal,
  execFn = execCmd,
  cfg = getServerConfig(),
  preferCaptions = true,
  fetchFn = globalThis.fetch,
}) {
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });
  const resolved = resolveSourceInput(url);
  let info = null;
  let meta = { title: '', channel: '', duration: 0, thumbnail: '', sourceLang };

  if (resolved.ok && (resolved.kind === 'youtube' || resolved.kind === 'ytdlp')) {
    const { stdout } = await execFn(
      cfg.ytdlpBin,
      [...ytdlpBaseArgs(cfg), '--dump-single-json', '--skip-download', '--', resolved.canonicalUrl],
      { cwd: workDir, signal, timeoutMs: 45000 }
    );
    info = JSON.parse(stdout);
    meta = {
      title: String(info.title || ''),
      channel: String(info.channel || info.uploader || resolved.label),
      duration: Number(info.duration || 0),
      thumbnail: String(info.thumbnail || ''),
      sourceLang: sourceLang === 'auto' ? (String(info.language || '').split(/[-_]/)[0] || 'auto') : sourceLang,
      extractor: String(info.extractor_key || resolved.extractor),
      isAudioOnly: Boolean(resolved.isAudioOnly),
    };

    if (preferCaptions && resolved.kind === 'youtube' && info) {
      const cap = await fetchYoutubeCaptionsFast({
        url: resolved.canonicalUrl,
        info,
        workDir,
        sourceLang,
        signal,
        execCmd: execFn,
        ytdlpBin: cfg.ytdlpBin,
        ytdlpArgsFn: (a) => [...ytdlpBaseArgs(cfg).filter((x) => x !== '--no-playlist'), ...a],
        fetchFn,
      });
      if (cap && cap.sentences.length >= 2) {
        return { meta: { ...meta, sourceLang: cap.lang || meta.sourceLang }, sentences: cap.sentences, subSource: 'youtube', trackKey: cap.trackKey };
      }
    }

    const audioSelector = buildAudioFormatSelector(meta.sourceLang);
    await downloadWithFormatFallback({
      url: resolved.canonicalUrl,
      workDir,
      selector: audioSelector,
      outTemplate: 'src_audio.%(ext)s',
      signal,
      execFn,
      cfg,
    });
    const audioFile = fs.readdirSync(workDir).find((f) => f.startsWith('src_audio.') && !f.endsWith('.part'));
    if (!audioFile) throw new Error('Audio download completed without producing a media file.');
    const wavPath = path.join(workDir, 'audio.wav');
    await execFn(cfg.ffmpegBin, ['-y', '-i', path.join(workDir, audioFile), '-vn', '-ar', '16000', '-ac', '1', wavPath], { cwd: workDir, signal });
    return { meta, wavPath, subSource: 'whisper' };
  }

  if (resolved.ok && resolved.kind === 'direct') {
    const ext = path.extname(new URL(resolved.canonicalUrl).pathname) || '.mp4';
    const mediaPath = path.join(workDir, `source${ext}`);
    await downloadDirectMedia(resolved.canonicalUrl, mediaPath, { signal });
    const wavPath = path.join(workDir, 'audio.wav');
    await execFn(cfg.ffmpegBin, ['-y', '-i', mediaPath, '-vn', '-ar', '16000', '-ac', '1', wavPath], { cwd: workDir, signal });
    let duration = 0;
    try {
      const pr = await execFn(cfg.ffprobeBin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', '--', mediaPath], { signal });
      duration = Number(pr.stdout.trim()) || 0;
    } catch {}
    meta = {
      title: decodeURIComponent(path.basename(new URL(resolved.canonicalUrl).pathname)).replace(/\.[a-z0-9]+$/i, '') || resolved.label,
      channel: resolved.label,
      duration,
      thumbnail: '',
      sourceLang,
      localVideoPath: resolved.isAudioOnly ? '' : mediaPath,
      isAudioOnly: Boolean(resolved.isAudioOnly),
    };
    return { meta, wavPath, subSource: 'whisper' };
  }

  throw new Error(resolved.error || 'Unsupported media source.');
}

function updateProjectProgress(db, id, patch) {
  const fields = [];
  const vals = [];
  for (const [k, v] of Object.entries(patch)) {
    fields.push(`${k} = ?`);
    vals.push(v);
  }
  fields.push(`updated_at = datetime('now')`);
  vals.push(id);
  db.prepare(`UPDATE projects SET ${fields.join(', ')} WHERE id = ?`).run(...vals);

  const row = db.prepare(`SELECT id, status, stage, pct, done_count, total_count, eta_sec, sub_source, stage_timings_json, error_msg, title, duration, thumbnail_url FROM projects WHERE id = ?`).get(id);
  if (row) {
    let stageTimings = {};
    try { stageTimings = JSON.parse(row.stage_timings_json || '{}'); } catch {}
    emitProjectEvent(id, {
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
      thumbnail: row.thumbnail_url,
    });
  }
}

/**
 * Pure deterministic ingest pipeline (R9 kordoc model — ZERO AI/LLM calls inside subdrop!):
 * download -> YouTube captions or local Whisper -> timed cues JSON with stable integer IDs -> SRT/VTT/ASS.
 * The user's own Claude then translates/summarizes via MCP tools (`save_translation`, `save_summary`).
 */
export async function runProjectPipeline(db, projectId, {
  whisperProviderOverride,
  preferCaptions = true,
  signal,
  execFn = execCmd,
} = {}) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const cfg = getServerConfig();
  const workDir = project.work_dir;
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

  const stageTimings = {};
  const tAll = Date.now();
  const stamp = (key, t0) => { stageTimings[key] = Number(((Date.now() - t0) / 1000).toFixed(2)); };

  updateProjectProgress(db, projectId, {
    status: 'processing',
    stage: 'meta',
    pct: 10,
    error_msg: '',
    owner_pid: process.pid,
  });

  try {
    let meta = readJsonSafe(path.join(workDir, 'meta.json'), null) || {
      title: project.title,
      channel: project.channel,
      duration: project.duration,
      sourceLang: project.source_lang || 'auto',
      targetLang: project.target_lang || 'ko',
    };
    let sentences = readJsonSafe(path.join(workDir, 'sentences.json'), null);
    let subSource = project.sub_source || '';

    const localSourcePath = ['source.mp4', 'source.mov', 'source.webm', 'source.m4a', 'source.mp3', 'source.wav', 'source.mkv']
      .map((f) => path.join(workDir, f))
      .find((p) => fs.existsSync(p));

    if (!sentences) {
      const tMeta = Date.now();
      if (localSourcePath) {
        const wavPath = path.join(workDir, 'audio.wav');
        if (!fs.existsSync(wavPath)) {
          await execFn(cfg.ffmpegBin, ['-y', '-i', localSourcePath, '-vn', '-ar', '16000', '-ac', '1', wavPath], { cwd: workDir, signal });
        }
        let dur = Number(meta.duration || 0);
        if (!dur) {
          try {
            const pr = await execFn(cfg.ffprobeBin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', '--', localSourcePath], { signal });
            dur = Number(pr.stdout.trim()) || 0;
          } catch {}
        }
        meta = { ...meta, duration: dur, hasLocalVideo: !/\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i.test(localSourcePath) };
        subSource = 'whisper';
        stamp('downloadSec', tMeta);
        updateProjectProgress(db, projectId, {
          stage: 'transcribe',
          pct: 30,
          duration: dur,
          sub_source: subSource,
          has_local_video: meta.hasLocalVideo ? 1 : 0,
          stage_timings_json: JSON.stringify(stageTimings),
        });

        const tTr = Date.now();
        const pyEnv = {
          ...process.env,
          WHISPER_PROVIDER: whisperProviderOverride || cfg.whisperProvider || 'auto',
          WHISPER_MODEL: cfg.whisperModel,
          SOURCE_LANG: project.source_lang || 'auto',
        };
        const outJson = path.join(workDir, 'sentences.json');
        await execFn(cfg.pythonBin, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'transcribe.py'), wavPath, outJson], { cwd: workDir, env: pyEnv, signal });
        sentences = readJsonSafe(outJson, []) || [];
        const wm = readJsonSafe(path.join(workDir, 'whisper_meta.json'), {});
        if (wm?.language && (!meta.sourceLang || meta.sourceLang === 'auto')) meta.sourceLang = wm.language;
        stamp('transcribeSec', tTr);
      } else {
        const prep = await prepareAudioAndMeta({
          url: project.source_url,
          workDir,
          sourceLang: project.source_lang || 'auto',
          signal,
          execFn,
          cfg,
          preferCaptions,
        });
        meta = {
          ...meta,
          ...prep.meta,
          title: prep.meta.title || meta.title,
          channel: prep.meta.channel || meta.channel,
          duration: prep.meta.duration || meta.duration,
          thumbnail: prep.meta.thumbnail || meta.thumbnail || '',
          targetLang: project.target_lang || 'ko',
        };
        subSource = prep.subSource;
        stamp('downloadSec', tMeta);
        updateProjectProgress(db, projectId, {
          title: meta.title || project.title,
          channel: meta.channel || project.channel,
          duration: Number(meta.duration || 0),
          thumbnail_url: meta.thumbnail || project.thumbnail_url,
          source_lang: meta.sourceLang || project.source_lang,
          sub_source: subSource,
          has_local_video: prep.meta.localVideoPath ? 1 : 0,
          attribution: buildSourceAttribution({ ...project, ...meta }, project.target_lang),
          stage_timings_json: JSON.stringify(stageTimings),
        });

        if (prep.sentences) {
          sentences = prep.sentences;
          stageTimings.transcribeSec = 0;
          fs.writeFileSync(path.join(workDir, 'sentences.json'), JSON.stringify(sentences), 'utf8');
        } else {
          updateProjectProgress(db, projectId, { stage: 'transcribe', pct: 35 });
          const tTr = Date.now();
          const pyEnv = {
            ...process.env,
            WHISPER_PROVIDER: whisperProviderOverride || cfg.whisperProvider || 'auto',
            WHISPER_MODEL: cfg.whisperModel,
            SOURCE_LANG: meta.sourceLang || project.source_lang || 'auto',
          };
          const outJson = path.join(workDir, 'sentences.json');
          await execFn(cfg.pythonBin, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'transcribe.py'), prep.wavPath, outJson], { cwd: workDir, env: pyEnv, signal });
          sentences = readJsonSafe(outJson, []) || [];
          const wm = readJsonSafe(path.join(workDir, 'whisper_meta.json'), {});
          if (wm?.language && (!meta.sourceLang || meta.sourceLang === 'auto')) meta.sourceLang = wm.language;
          stamp('transcribeSec', tTr);
        }
      }
      fs.writeFileSync(path.join(workDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
    }

    if (!Array.isArray(sentences) || !sentences.length) {
      throw new Error('No speech or captions could be extracted from this source.');
    }

    // Build deterministic timed cues (source lines ready for the user's Claude to translate via save_translation)
    const srcLang = String(meta.sourceLang || project.source_lang || 'en').toLowerCase();
    const isSourceKo = srcLang.startsWith('ko');
    const projTargetLang = project.target_lang || 'ko';
    const rawCues = sentences.map((s, idx) => {
      const txt = String(s.text || s.en || s.ko || '').replace(/\s+/g, ' ').trim();
      return {
        id: idx,
        start: Number(s.start || 0),
        end: Number(s.end || Number(s.start || 0) + 2),
        source: txt,
        target: '',
        targetLang: projTargetLang,
        en: isSourceKo ? '' : txt,
        ko: isSourceKo ? txt : '',
        si: s.si ?? idx,
      };
    });
    const audit = normalizeAndAuditCues(rawCues, {
      targetLang: projTargetLang,
      sourceLang: meta.sourceLang || 'auto',
      customGlossary: project.glossary_text || '',
    });
    const cues = normalizeCueIds(rawCues, { targetLang: projTargetLang });

    fs.writeFileSync(path.join(workDir, 'subs.json'), JSON.stringify({ id: projectId, meta, cues }, null, 1), 'utf8');
    fs.writeFileSync(path.join(workDir, 'quality_report.json'), JSON.stringify(audit, null, 1), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subtitles.srt'), cuesToSrt(cues, project.subtitle_style || 'koen', projTargetLang), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subtitles.vtt'), cuesToVtt(cues, project.subtitle_style || 'koen', projTargetLang), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subtitles.ass'), cuesToAss(cues, { title: meta.title || project.title, style: project.subtitle_style || 'koen', targetLang: projTargetLang }), 'utf8');

    const latestRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    const readerDoc = buildReaderDocument({
      project: { ...latestRow, status: 'completed' },
      meta,
      cues,
      outlineText: '',
      targetLang: projTargetLang,
    });

    stageTimings.totalSec = Number(((Date.now() - tAll) / 1000).toFixed(2));
    updateProjectProgress(db, projectId, {
      status: 'completed',
      stage: 'done',
      pct: 100,
      done_count: cues.length,
      total_count: cues.length,
      eta_sec: 0,
      owner_pid: null,
      stage_timings_json: JSON.stringify(stageTimings),
      error_msg: '',
    });

    return { projectId, cuesCount: cues.length, chaptersCount: readerDoc.chapters.length, subSource, stageTimings };
  } catch (err) {
    const cancelled = signal?.aborted || /Job cancelled/i.test(err?.message || '');
    const classified = classifyDownloadError(err?.message || '', 'en');
    updateProjectProgress(db, projectId, {
      status: cancelled ? 'cancelled' : 'failed',
      stage: cancelled ? 'cancelled' : 'failed',
      error_msg: cancelled ? 'Cancelled by user.' : (classified || err?.message || 'Processing failed.'),
      eta_sec: null,
      owner_pid: null,
      stage_timings_json: JSON.stringify(stageTimings),
    });
    throw err;
  }
}

export function enqueueProjectPipeline(db, projectId, opts = {}) {
  return defaultJobQueue.enqueue(projectId, (signal) =>
    runProjectPipeline(db, projectId, { ...opts, signal })
  );
}

export async function retryProjectPipeline(db, projectId, opts = {}) {
  await defaultJobQueue.cancelAndWait(projectId);
  updateProjectProgress(db, projectId, { status: 'queued', stage: 'queued', error_msg: '', owner_pid: process.pid });
  return enqueueProjectPipeline(db, projectId, opts);
}

/**
 * Subtitle burn-in MP4 export (caption-only, rights-gated).
 */
export function enqueueBurnExport(db, projectId, { aspect = '16:9', lang = 'ko' } = {}) {
  if (!['16:9', '9:16'].includes(aspect)) throw new Error('Aspect ratio must be 16:9 or 9:16.');
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error('Project not found.');
  if (project.rights_type === 'personal_study') {
    const err = new Error('Subtitle burn-in is disabled for personal-study sources.');
    err.status = 403;
    throw err;
  }
  db.prepare(`UPDATE projects SET burn_status = 'queued', burn_error = '', updated_at = datetime('now') WHERE id = ?`).run(projectId);
  return defaultJobQueue.withProjectLock(projectId, async (signal) => {
    try {
      db.prepare(`UPDATE projects SET burn_status = 'processing', owner_pid = ?, updated_at = datetime('now') WHERE id = ?`).run(process.pid, projectId);
      const latest = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
      const workDir = latest.work_dir;
      let sourceVideoPath = ['source.mp4', 'source.mov', 'source.webm', 'source.mkv']
        .map((f) => path.join(workDir, f))
        .find((p) => fs.existsSync(p));
      if (!sourceVideoPath && latest.source_url && !latest.source_url.startsWith('upload://')) {
        await downloadWithFormatFallback({
          url: latest.source_url,
          workDir,
          selector: buildVideoFormatSelector(),
          outTemplate: 'source.%(ext)s',
          signal,
          cfg: getServerConfig(),
        });
        sourceVideoPath = ['source.mp4', 'source.mov', 'source.webm', 'source.mkv']
          .map((f) => path.join(workDir, f))
          .find((p) => fs.existsSync(p));
      }
      if (!sourceVideoPath) throw new Error('No local video file available to burn subtitles.');
      const subs = readJsonSafe(path.join(workDir, 'subs.json'), { cues: [] });
      const outMp4Path = safeJoin(workDir, 'subtitled_burn.mp4');
      const attribution = latest.attribution || buildSourceAttribution(latest, lang);
      const res = await exportBurnedSubtitlesMp4({
        sourceVideoPath,
        outMp4Path,
        cues: subs?.cues || [],
        aspect,
        attribution,
        signal,
        onProgress: (ev) => emitProjectEvent(projectId, { type: 'burn', ...ev }),
      });
      db.prepare(`UPDATE projects SET burn_status = 'done', has_local_video = 1, owner_pid = NULL, updated_at = datetime('now') WHERE id = ?`).run(projectId);
      return res;
    } catch (err) {
      db.prepare(`UPDATE projects SET burn_status = 'failed', burn_error = ?, owner_pid = NULL, updated_at = datetime('now') WHERE id = ?`).run(String(err?.message || err).slice(0, 300), projectId);
      throw err;
    }
  });
}

export function cleanupTempArtifacts(db, { maxAgeMs = 60 * 60 * 1000 } = {}) {
  const active = defaultJobQueue.activeIds();
  const rows = db.prepare('SELECT id, work_dir, owner_pid, updated_at FROM projects').all();
  let removed = 0;
  const now = Date.now();
  for (const row of rows) {
    if (active.has(row.id)) continue;
    if (row.owner_pid && isProcessAlive(row.owner_pid)) continue;
    if (now - parseSqliteUtc(row.updated_at) < maxAgeMs) continue;
    if (!row.work_dir || !fs.existsSync(row.work_dir)) continue;
    for (const f of fs.readdirSync(row.work_dir)) {
      if (f.startsWith('.burn_export_') || f === '.chunks' || f.endsWith('.part') || f.startsWith('src_audio.')) {
        try {
          fs.rmSync(safeJoin(row.work_dir, f), { recursive: true, force: true });
          removed++;
        } catch {}
      }
    }
  }
  return { removed };
}
