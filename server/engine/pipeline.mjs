import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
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
import { validateMotionDoc } from '../../packages/core/src/motion-stage.mjs';
import { fetchYoutubeCaptionsFast } from './captions.mjs';
import {
  buildLayeredSummary,
  buildReaderDocument,
  cuesToSrt,
  cuesToVtt,
  generateFullOutline,
} from './documents.mjs';
import { exportBurnedSubtitlesMp4, exportMotionMixMp4 } from './motion-export.mjs';
import { generateMotionScenePlan } from './motion-plan.mjs';
import { getEffectiveSttConfig } from './providers/index.mjs';
import { normalizeAndAuditCues } from './quality.mjs';
import { defaultJobQueue } from './queue.mjs';
import {
  buildAudioFormatSelector,
  buildVideoFormatSelector,
  classifyDownloadError,
  resolveSourceInput,
} from './sources.mjs';
import { buildSourceAttribution } from './study.mjs';
import { buildIncrementalSubs, processTranscriptBatch } from './study_fast.mjs';

const eventSubscribers = new Map(); // projectId -> Set(res)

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
      if (!res.ok || !res.body) {
        throw new Error(`Direct media HTTP ${res.status}`);
      }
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
    // Remove leftover .part fragments before retrying with plain ba/b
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

    // Fast path: reuse YouTube manual or original auto-captions (skip audio download & Whisper!)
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

    // Fallback: download original audio track using resilient selector (never exact format_id!)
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

export async function runProjectPipeline(db, projectId, {
  providerOverride,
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
    pct: 5,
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

    // Stage 1: Fetch metadata & captions (or download audio)
    if (!sentences) {
      const tMeta = Date.now();
      if (localSourcePath) {
        let wavPath = path.join(workDir, 'audio.wav');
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
          pct: 16,
          duration: dur,
          sub_source: subSource,
          has_local_video: meta.hasLocalVideo ? 1 : 0,
          stage_timings_json: JSON.stringify(stageTimings),
        });

        // Stage 2: Whisper transcribe (respects stored STT settings safely; OPENAI_STT_* only when provider is openai-stt)
        const tTr = Date.now();
        const sttCfg = getEffectiveSttConfig();
        const effSttProv = whisperProviderOverride || sttCfg.provider || cfg.whisperProvider || 'auto';
        const pyEnv = {
          ...process.env,
          WHISPER_PROVIDER: effSttProv,
          WHISPER_MODEL: sttCfg.model || cfg.whisperModel,
          SOURCE_LANG: project.source_lang || 'auto',
          ...(effSttProv === 'openai-stt'
            ? { OPENAI_STT_BASE_URL: sttCfg.baseUrl, OPENAI_STT_API_KEY: sttCfg.apiKey }
            : {}),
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
          updateProjectProgress(db, projectId, { stage: 'transcribe', pct: 18 });
          const tTr = Date.now();
          const sttCfg = getEffectiveSttConfig();
          const effSttProv = whisperProviderOverride || sttCfg.provider || cfg.whisperProvider || 'auto';
          const pyEnv = {
            ...process.env,
            WHISPER_PROVIDER: effSttProv,
            WHISPER_MODEL: sttCfg.model || cfg.whisperModel,
            SOURCE_LANG: meta.sourceLang || project.source_lang || 'auto',
            ...(effSttProv === 'openai-stt'
              ? { OPENAI_STT_BASE_URL: sttCfg.baseUrl, OPENAI_STT_API_KEY: sttCfg.apiKey }
              : {}),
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

    // Write immediate source-only skeleton so Study page renders readable lines right away!
    const batchSize = cfg.studyBatchSize;
    const batchOffsets = [];
    for (let i = 0; i < sentences.length; i += batchSize) batchOffsets.push(i);
    const batchResults = new Map();

    // Load any cached batch results for resume
    for (const off of batchOffsets) {
      const bFile = path.join(workDir, `batch_${off}.json`);
      const cached = readJsonSafe(bFile, null);
      if (cached && Array.isArray(cached.cues) && cached.cues.length) {
        batchResults.set(off, cached);
      }
    }

    const writeIncremental = () => {
      const inc = buildIncrementalSubs({
        sentences,
        batchOffsets,
        batchResults,
        targetLang: project.target_lang || 'ko',
      });
      fs.writeFileSync(path.join(workDir, 'subs.json'), JSON.stringify({
        id: projectId,
        meta,
        cues: inc.cues,
        completedSentences: inc.completedSentences,
        totalSentences: inc.totalSentences,
      }), 'utf8');
      return inc;
    };

    const initialInc = writeIncremental();
    updateProjectProgress(db, projectId, {
      stage: 'translate',
      pct: 22,
      done_count: initialInc.completedSentences,
      total_count: sentences.length,
      stage_timings_json: JSON.stringify(stageTimings),
    });

    // Stage 3: Single-pass parallel source-fix + translate + split (LLM_CONCURRENCY workers)
    const tTrans = Date.now();
    let totalCorrected = 0;
    const pendingOffsets = batchOffsets.filter((off) => !batchResults.has(off));
    let cursor = 0;

    const runWorker = async () => {
      while (cursor < pendingOffsets.length) {
        if (signal?.aborted) throw new Error('Job cancelled');
        const off = pendingOffsets[cursor++];
        const slice = sentences.slice(off, off + batchSize);
        const prevSlice = off > 0 ? sentences.slice(Math.max(0, off - 3), off) : [];
        const prevContext = prevSlice.map((s) => s.text || s.en || '').join(' ');

        const res = await processTranscriptBatch({
          meta,
          prevContext,
          sentences: slice,
          batchOffset: off,
          glossary: project.glossary_text || '',
          targetLang: project.target_lang || 'ko',
          signal,
          providerOverride,
        });
        totalCorrected += Number(res.correctedCount || 0);
        batchResults.set(off, res);
        fs.writeFileSync(path.join(workDir, `batch_${off}.json`), JSON.stringify(res), 'utf8');

        const inc = writeIncremental();
        if (!stageTimings.firstReadableSec) {
          stageTimings.firstReadableSec = Number(((Date.now() - tAll) / 1000).toFixed(2));
        }
        const elapsedTrans = Math.max(0.5, (Date.now() - tTrans) / 1000);
        const rate = Math.max(0.1, inc.completedSentences / elapsedTrans);
        const remaining = Math.max(0, sentences.length - inc.completedSentences);
        const etaSec = remaining > 0 ? Math.max(1, Math.round(remaining / rate) + 12) : 8;
        const pct = Math.min(82, Math.round(22 + (inc.completedSentences / Math.max(1, sentences.length)) * 60));

        updateProjectProgress(db, projectId, {
          stage: 'translate',
          pct,
          done_count: inc.completedSentences,
          total_count: sentences.length,
          eta_sec: etaSec,
          stage_timings_json: JSON.stringify(stageTimings),
        });
      }
    };

    await Promise.all(Array.from({ length: Math.min(cfg.llmConcurrency, Math.max(1, pendingOffsets.length)) }, runWorker));
    stamp('translateSec', tTrans);

    // Final cue assembly + deterministic polish/audit
    const tPolish = Date.now();
    const allCues = [];
    for (const off of batchOffsets) {
      const b = batchResults.get(off);
      if (b?.cues) allCues.push(...b.cues);
    }
    const audit = normalizeAndAuditCues(allCues, {
      targetLang: project.target_lang || 'ko',
      sourceLang: meta.sourceLang || 'auto',
      customGlossary: project.glossary_text || '',
    });
    fs.writeFileSync(path.join(workDir, 'subs.json'), JSON.stringify({ id: projectId, meta, cues: allCues }, null, 1), 'utf8');
    fs.writeFileSync(path.join(workDir, 'quality_report.json'), JSON.stringify({ ...audit, correctedSentences: totalCorrected }, null, 1), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subtitles.srt'), cuesToSrt(allCues, project.subtitle_style || 'koen'), 'utf8');
    fs.writeFileSync(path.join(workDir, 'subtitles.vtt'), cuesToVtt(allCues, project.subtitle_style || 'koen'), 'utf8');
    stamp('polishSec', tPolish);

    // Stage 4: Outline, Summary, and Motion-Graphics scene plan ALL run in 3-way PARALLEL (R5 #7)!
    updateProjectProgress(db, projectId, {
      stage: 'summarize',
      pct: 84,
      done_count: sentences.length,
      total_count: sentences.length,
      eta_sec: 15,
      stage_timings_json: JSON.stringify(stageTimings),
    });

    const tPar = Date.now();
    const latestRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    const targetLang = project.target_lang || 'ko';
    const langKey = String(targetLang).toLowerCase().startsWith('en') ? 'en' : 'ko';

    const outlinePromise = (async () => {
      const t0 = Date.now();
      const text = await generateFullOutline({
        meta,
        cues: allCues,
        targetLang,
        providerOverride,
        signal,
      });
      stageTimings.outlineSec = Number(((Date.now() - t0) / 1000).toFixed(2));
      fs.writeFileSync(path.join(workDir, 'outline.txt'), text, 'utf8');
      const doc = buildReaderDocument({
        project: { ...latestRow, status: 'completed' },
        meta,
        cues: allCues,
        outlineText: text,
        targetLang,
      });
      return { outlineText: text, readerDoc: doc };
    })();

    const summaryPromise = (async () => {
      const tSum = Date.now();
      const res = await buildLayeredSummary({
        project: { ...latestRow, status: 'completed' },
        meta,
        cues: allCues,
        outlineText: '',
        glossary: project.glossary_text || '',
        refresh: true,
        providerOverride,
        uiLang: targetLang,
      });
      stageTimings.summarySec = Number(((Date.now() - tSum) / 1000).toFixed(2));
      return res;
    })();

    const motionPromise = (async () => {
      const t0 = Date.now();
      const scenes = await generateMotionScenePlan({
        meta,
        cues: allCues,
        lang: targetLang,
        providerOverride,
        signal,
      });
      stageTimings.motionPlanSec = Number(((Date.now() - t0) / 1000).toFixed(2));
      return scenes;
    })();

    const [{ outlineText: finalOutline, readerDoc }, _sumRes, motionScenes] = await Promise.all([outlinePromise, summaryPromise, motionPromise]);
    // Stamp final outline hash onto cached summary so N3 cache invalidation remains exact
    const sumPath = path.join(workDir, `summary_${langKey}.json`);
    if (fs.existsSync(sumPath)) {
      const savedSum = readJsonSafe(sumPath, null);
      if (savedSum) {
        const outlineHash = crypto.createHash('sha1').update(String(finalOutline || '')).digest('hex').slice(0, 8);
        savedSum.signature = `v2:${langKey}:${allCues.length}:${outlineHash}`;
        fs.writeFileSync(sumPath, JSON.stringify(savedSum, null, 1), 'utf8');
      }
    }
    fs.writeFileSync(path.join(workDir, 'motion.json'), JSON.stringify(validateMotionDoc(motionScenes, { duration: meta.duration || 60 }), null, 2), 'utf8');
    stamp('chaptersAndMotionSec', tPar);
    stageTimings.totalSec = Number(((Date.now() - tAll) / 1000).toFixed(2));

    updateProjectProgress(db, projectId, {
      status: 'completed',
      stage: 'done',
      pct: 100,
      done_count: sentences.length,
      total_count: sentences.length,
      eta_sec: 0,
      owner_pid: null,
      stage_timings_json: JSON.stringify(stageTimings),
      error_msg: '',
    });

    return { projectId, cuesCount: allCues.length, chaptersCount: readerDoc.chapters.length, motionScenes: motionScenes.length, stageTimings };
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
 * Exports motion-graphics mixed MP4 through the shared JobQueue lock (VERIFY A16).
 * Enforces rights gate strictly: personal_study sources are rejected.
 */
export function enqueueMotionExport(db, projectId, { aspect = '16:9', lang = 'ko', fps = 24 } = {}) {
  if (!['16:9', '9:16'].includes(aspect)) {
    throw new Error('Aspect ratio must be 16:9 or 9:16.');
  }
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw new Error('Project not found.');
  if (project.rights_type === 'personal_study') {
    const err = new Error('Export is disabled for personal-study sources. In-app preview only.');
    err.status = 403;
    throw err;
  }
  const statusCol = aspect === '9:16' ? 'export_9x16_status' : 'export_16x9_status';
  db.prepare(`UPDATE projects SET ${statusCol} = 'queued', export_error = '', updated_at = datetime('now') WHERE id = ?`).run(projectId);

  return defaultJobQueue.withProjectLock(projectId, async (signal) => {
    try {
      db.prepare(`UPDATE projects SET ${statusCol} = 'processing', owner_pid = ?, updated_at = datetime('now') WHERE id = ?`).run(process.pid, projectId);
      const latest = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
      const workDir = latest.work_dir;
      let sourceVideoPath = ['source.mp4', 'source.mov', 'source.webm', 'source.mkv']
        .map((f) => path.join(workDir, f))
        .find((p) => fs.existsSync(p));

      if (!sourceVideoPath && latest.source_url && !latest.source_url.startsWith('upload://')) {
        const cfg = getServerConfig();
        await downloadWithFormatFallback({
          url: latest.source_url,
          workDir,
          selector: buildVideoFormatSelector(),
          outTemplate: 'source.%(ext)s',
          signal,
          cfg,
        });
        sourceVideoPath = ['source.mp4', 'source.mov', 'source.webm', 'source.mkv']
          .map((f) => path.join(workDir, f))
          .find((p) => fs.existsSync(p));
      }
      if (!sourceVideoPath) throw new Error('No local video file available to export.');

      const subs = readJsonSafe(path.join(workDir, 'subs.json'), { cues: [] });
      const scenes = readJsonSafe(path.join(workDir, 'motion.json'), []);
      const outName = aspect === '9:16' ? 'motion_mix_9x16.mp4' : 'motion_mix_16x9.mp4';
      const outMp4Path = safeJoin(workDir, outName);
      const attribution = latest.attribution || buildSourceAttribution(latest, lang);

      const res = await exportMotionMixMp4({
        sourceVideoPath,
        outMp4Path,
        scenes,
        cues: subs?.cues || [],
        aspect,
        lang,
        attribution,
        fps,
        signal,
        onProgress: (ev) => emitProjectEvent(projectId, { type: 'export', aspect, ...ev }),
      });

      db.prepare(`UPDATE projects SET ${statusCol} = 'done', has_local_video = 1, owner_pid = NULL, updated_at = datetime('now') WHERE id = ?`).run(projectId);
      return res;
    } catch (err) {
      db.prepare(`UPDATE projects SET ${statusCol} = 'failed', export_error = ?, owner_pid = NULL, updated_at = datetime('now') WHERE id = ?`).run(String(err?.message || err).slice(0, 300), projectId);
      throw err;
    }
  });
}

/**
 * Restored subtitle burn-in MP4 export through the shared JobQueue lock (rights-gated!).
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
        lang,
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

/**
 * Cleans up leftover temporary fragments while skipping active jobs and parsing UTC safely (VERIFY A18).
 */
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
      if (f.startsWith('.mg_export_') || f.startsWith('.burn_export_') || f === '.chunks' || f.endsWith('.part') || f.startsWith('src_audio.')) {
        try {
          fs.rmSync(safeJoin(row.work_dir, f), { recursive: true, force: true });
          removed++;
        } catch {}
      }
    }
  }
  return { removed };
}
