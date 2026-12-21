import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { APP_ROOT, getServerConfig } from '../config.mjs';
import {
  esc,
  getMotionStageCss,
  renderMotionStageHtml,
  validateMotionDoc,
} from '../../packages/core/src/motion-stage.mjs';

let _browserQueue = Promise.resolve();
function withExportBrowserLock(fn) {
  const next = _browserQueue.then(fn, fn);
  _browserQueue = next.catch(() => {});
  return next;
}

function resolveAssetsDir() {
  const candidates = [
    path.join(APP_ROOT, 'dist', 'assets'),
    path.join(APP_ROOT, 'public', 'assets'),
  ];
  return candidates.find((d) => fs.existsSync(path.join(d, 'pretendard-var.woff2'))) || candidates[0];
}

function buildRenderPageHtml({ aspect, width, height }) {
  const assetsDir = resolveAssetsDir();
  const pretUrl = pathToFileURL(path.join(assetsDir, 'pretendard-var.woff2')).href;
  const jbm700 = pathToFileURL(path.join(assetsDir, 'jbm-700.woff2')).href;
  const jbm800 = pathToFileURL(path.join(assetsDir, 'jbm-800.woff2')).href;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face{font-family:Pretendard;src:url("${pretUrl}") format("woff2");font-weight:45 920}
    @font-face{font-family:JBM;src:url("${jbm700}") format("woff2");font-weight:700}
    @font-face{font-family:JBM;src:url("${jbm800}") format("woff2");font-weight:800}
    html,body{margin:0;padding:0;width:${width}px;height:${height}px;background:transparent;overflow:hidden}
    #root{position:relative;width:${width}px;height:${height}px}
    ${getMotionStageCss()}
  </style></head><body><div id="root" data-aspect="${aspect}"></div>
  <script>
    window.READY = Promise.all([
      document.fonts.load('700 24px Pretendard'),
      document.fonts.load('800 24px Pretendard'),
      document.fonts.load('800 24px JBM'),
    ]).then(() => document.fonts.ready);
    window.SET_HTML = (html) => { document.getElementById('root').innerHTML = html; };
  </script></body></html>`;
}

function buildCaptionBandHtml({ aspect, width, bandHeight }) {
  const assetsDir = resolveAssetsDir();
  const pretUrl = pathToFileURL(path.join(assetsDir, 'pretendard-var.woff2')).href;
  const isV = aspect === '9:16';
  const wrapPos = isV ? 'top:0' : `bottom:${Math.round(bandHeight * 0.2)}px`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face{font-family:Pretendard;src:url("${pretUrl}") format("woff2");font-weight:45 920}
    html,body{margin:0;padding:0;width:${width}px;height:${bandHeight}px;background:transparent;overflow:hidden;font-family:Pretendard,-apple-system,sans-serif}
    #band{position:relative;width:${width}px;height:${bandHeight}px;container-type:inline-size}
    .cap-wrap{position:absolute;left:3.5%;right:3.5%;${wrapPos};text-align:center}
    .sdm-cap-box{display:inline-flex;flex-direction:column;align-items:center;gap:0.18em;background:rgba(12,11,16,0.86);border:1px solid rgba(255,255,255,0.14);border-radius:${isV ? '2.4cqw' : '1.05cqw'};padding:${isV ? '1.7cqw 2.8cqw' : '0.75cqw 1.8cqw'};max-width:97%;overflow:hidden}
    .sdm-cap-ko{font-weight:700;line-height:1.28;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:${isV ? '88cqw' : '90cqw'};font-size:${isV ? 'min(3.9cqw,calc(84cqw / max(10,var(--ko-len,18) * 0.92)))' : 'min(2.3cqw,calc(86cqw / max(10,var(--ko-len,18) * 0.85)))'}}
    .sdm-cap-en{font-weight:500;line-height:1.26;color:#E2DFDB;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:${isV ? '88cqw' : '90cqw'};font-size:${isV ? 'min(2.65cqw,calc(84cqw / max(14,var(--en-len,36) * 0.58)))' : 'min(1.55cqw,calc(86cqw / max(14,var(--en-len,36) * 0.52)))'}}
  </style></head><body><div id="band"></div>
  <script>
    window.READY = Promise.all([
      document.fonts.load('700 24px Pretendard'),
      document.fonts.load('500 20px Pretendard'),
    ]).then(() => document.fonts.ready);
    window.SET_HTML = (html) => { document.getElementById('band').innerHTML = html; };
  </script></body></html>`;
}

function renderCueOnlyMarkup(cue) {
  const koText = cue?.ko ? String(cue.ko).replace(/\s*\n\s*/g, ' ').trim() : '';
  const enText = cue?.en ? String(cue.en).replace(/\s*\n\s*/g, ' ').trim() : '';
  if (!koText && !enText) return '';
  return `<div class="cap-wrap"><div class="sdm-cap-box">
    ${koText ? `<div class="sdm-cap-ko" style="--ko-len:${Math.max(8, koText.length)}">${esc(koText)}</div>` : ''}
    ${enText ? `<div class="sdm-cap-en" style="--en-len:${Math.max(12, enText.length)}">${esc(enText)}</div>` : ''}
  </div></div>`;
}

function runFfmpeg(args, { signal, ffmpegBin = 'ffmpeg' } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Job cancelled'));
    const child = spawn(ffmpegBin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const onAbort = () => { try { child.kill('SIGTERM'); } catch {} };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`ffmpeg failed to start: ${e.message}`));
    });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(new Error('Job cancelled'));
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${err.slice(-800)}`));
    });
  });
}

function probeMediaInfo(ffprobeBin, videoPath) {
  return new Promise((resolve) => {
    const child = spawn(ffprobeBin, [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height',
      '-show_entries', 'format=duration',
      '-of', 'json', '--', videoPath,
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => {
      try {
        const parsed = JSON.parse(out || '{}');
        const st = parsed.streams?.[0] || {};
        const dur = Number(parsed.format?.duration);
        resolve({
          duration: Number.isFinite(dur) && dur > 0 ? dur : 60,
          width: Number(st.width) || 1280,
          height: Number(st.height) || 720,
        });
      } catch {
        resolve({ duration: 60, width: 1280, height: 720 });
      }
    });
    child.on('error', () => resolve({ duration: 60, width: 1280, height: 720 }));
  });
}

function probeDuration(ffprobeBin, videoPath) {
  return probeMediaInfo(ffprobeBin, videoPath).then((m) => m.duration);
}

/**
 * Pure R5 vertical 9:16 stack geometry (1080x1920):
 * - Card: top 160px (8.33%), max height 691px (36%) -> bottom <= 851px
 * - Video: top 875px (24px clear gap below card!)
 * - Caption band: directly below video at videoBottom + 16px (zero dead band!)
 * - Attribution: pinned at y=1872..1896
 */
export function computeVerticalStackLayout(srcWidth = 1280, srcHeight = 720) {
  const frameW = 1080;
  const frameH = 1920;
  const cardTop = 160;
  const cardMaxBottom = 851;
  const videoTop = 875;
  const safeRatio = Math.max(0.5, Math.min(3, Number(srcWidth || 16) / Math.max(1, Number(srcHeight || 9))));
  const maxVideoH = 810; // keep space for caption band + attribution inside 1920
  let videoW = frameW;
  let videoH = Math.round(videoW / safeRatio);
  if (videoH > maxVideoH) {
    videoH = maxVideoH;
    videoW = Math.round(videoH * safeRatio);
  }
  videoW = Math.max(2, videoW - (videoW % 2));
  videoH = Math.max(2, videoH - (videoH % 2));
  const videoBottom = videoTop + videoH;
  const captionTop = videoBottom + 16;
  return { frameW, frameH, cardTop, cardMaxBottom, videoTop, videoW, videoH, videoBottom, captionTop };
}

/**
 * Builds a single ffconcat file covering [0, duration] with blank.png for gaps.
 * Feeds ALL cues (even 1,500+ cues!) through ONE ffmpeg decoder input & ONE overlay!
 */
export function buildCaptionConcatManifest(entries = [], { blankName = 'blank.png', duration = 60 } = {}) {
  const sorted = [...entries]
    .filter((e) => e && e.file && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start)
    .sort((a, b) => a.start - b.start);

  const lines = ['ffconcat version 1.0'];
  let cur = 0;
  const pushItem = (file, dur) => {
    if (dur < 0.02) return;
    lines.push(`file '${file.replace(/'/g, "'\\''")}'`);
    lines.push(`duration ${dur.toFixed(3)}`);
  };

  for (const e of sorted) {
    const start = Math.max(cur, e.start);
    const end = Math.min(duration, Math.max(start + 0.04, e.end));
    if (start > cur + 0.03) {
      pushItem(blankName, start - cur);
    }
    pushItem(e.file, end - start);
    cur = end;
    if (cur >= duration) break;
  }

  if (cur < duration - 0.03) {
    pushItem(blankName, duration - cur);
  }
  // ffmpeg concat demuxer requires repeating the final file line so its duration applies
  lines.push(`file '${blankName}'`);
  return lines.join('\n') + '\n';
}

async function renderCaptionConcatSequence({
  browser,
  workDir,
  cues,
  aspect,
  width,
  bandHeight,
  duration,
  signal,
  onProgress,
}) {
  const capHtmlPath = path.join(workDir, 'cap_band.html');
  fs.writeFileSync(capHtmlPath, buildCaptionBandHtml({ aspect, width, bandHeight }), 'utf8');

  const page = await browser.newPage({ viewport: { width, height: bandHeight }, deviceScaleFactor: 1 });
  try {
    await page.goto(pathToFileURL(capHtmlPath).href, { waitUntil: 'load' });
    await page.evaluate(() => window.READY);

    // 1. Blank transparent PNG used for every silence/gap interval
    await page.evaluate(() => window.SET_HTML(''));
    const blankName = 'cap_blank.png';
    await page.screenshot({ path: path.join(workDir, blankName), type: 'png', omitBackground: true });

    // 2. Render cropped bottom-band PNG per cue
    const usableCues = (cues || [])
      .filter((c) => c && (c.ko || c.en) && Number(c.end) > Number(c.start))
      .sort((a, b) => Number(a.start) - Number(b.start));

    const entries = [];
    for (let k = 0; k < usableCues.length; k++) {
      if (signal?.aborted) throw new Error('Job cancelled');
      const c = usableCues[k];
      const html = renderCueOnlyMarkup(c);
      if (!html) continue;
      await page.evaluate((h) => window.SET_HTML(h), html);
      const file = `cap_${String(k).padStart(4, '0')}.png`;
      await page.screenshot({ path: path.join(workDir, file), type: 'png', omitBackground: true });
      entries.push({ file, start: Number(c.start), end: Number(c.end) });
      if (usableCues.length >= 200 && k % 100 === 0) {
        onProgress?.({ stage: 'mg_captions', pct: Math.min(70, 58 + Math.round((k / usableCues.length) * 12)), detail: `Captions ${k}/${usableCues.length}` });
      }
    }

    const concatPath = path.join(workDir, 'caps.ffconcat');
    fs.writeFileSync(concatPath, buildCaptionConcatManifest(entries, { blankName, duration }), 'utf8');
    return { concatPath, cueCount: entries.length };
  } finally {
    await page.close();
  }
}

/**
 * Exports a composited MP4 (16:9 1920x1080 or native 9:16 1080x1920) with:
 * - Compact editorial top-center MG scenes rendered as VP9-alpha WebM (localized fading scrim — zero brightness pop!)
 * - ALL captions (10 to 2,000+ cues!) fed via ONE ffconcat PNG input overlaid ONCE (never resource-exhausted!)
 * - Automatic source attribution line (zero subdrop watermark)
 */
export async function exportMotionMixMp4({
  sourceVideoPath,
  outMp4Path,
  scenes = [],
  cues = [],
  aspect = '16:9',
  lang = 'ko',
  attribution = '',
  fps = 24,
  signal,
  onProgress,
} = {}) {
  if (!['16:9', '9:16'].includes(aspect)) throw new Error('Aspect must be 16:9 or 9:16');
  if (!sourceVideoPath || !fs.existsSync(sourceVideoPath)) {
    throw new Error('Local source video file is required to export motion-mix MP4.');
  }

  const cfg = getServerConfig();
  const mInfo = await probeMediaInfo(cfg.ffprobeBin, sourceVideoPath);
  const duration = mInfo.duration;
  const validScenes = validateMotionDoc(scenes, { duration });
  if (!validScenes.length) throw new Error('No valid motion-graphics scenes to export.');

  const width = aspect === '9:16' ? 1080 : 1920;
  const height = aspect === '9:16' ? 1920 : 1080;
  const vStack = aspect === '9:16' ? computeVerticalStackLayout(mInfo.width, mInfo.height) : null;
  const capBandH = vStack ? Math.min(320, Math.max(140, height - vStack.captionTop - 48)) : 210;
  const workDir = path.join(path.dirname(outMp4Path), `.mg_export_${aspect.replace(':', 'x')}_${Date.now()}`);
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  const renderHtmlPath = path.join(workDir, 'render.html');
  fs.writeFileSync(renderHtmlPath, buildRenderPageHtml({ aspect, width, height }), 'utf8');

  onProgress?.({ stage: 'mg_capture', pct: 5, detail: 'Launching headless renderer' });

  const { chromium } = await import('playwright-core');
  const launchOpts = {
    headless: true,
    ...(cfg.chromePath ? { executablePath: cfg.chromePath } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu-sandbox'],
  };

  const sceneClips = [];
  let concatPath = '';
  let attribPng = '';

  await withExportBrowserLock(async () => {
    const browser = await chromium.launch(launchOpts);
    try {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      await page.goto(pathToFileURL(renderHtmlPath).href, { waitUntil: 'load' });
      await page.evaluate(() => window.READY);

      // 1. Capture VP9-alpha WebM per motion scene interval (includes smooth localized scrim!)
      for (let i = 0; i < validScenes.length; i++) {
        if (signal?.aborted) throw new Error('Job cancelled');
        const sc = validScenes[i];
        const segDur = Math.max(0.5, sc.end - sc.start);
        const totalFrames = Math.max(12, Math.round(segDur * fps));
        const clipPath = path.join(workDir, `scene_${String(i).padStart(2, '0')}.webm`);

        const ff = spawn(cfg.ffmpegBin, [
          '-y', '-loglevel', 'error',
          '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
          '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p',
          '-b:v', '0', '-crf', '30', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1',
          clipPath,
        ], { stdio: ['pipe', 'ignore', 'pipe'] });

        let ffErr = '';
        ff.stderr.on('data', (d) => { ffErr += d; });
        const ffDone = new Promise((res, rej) => {
          ff.on('error', rej);
          ff.on('close', (code) => code === 0 ? res() : rej(new Error(`vp9 encode failed: ${ffErr.slice(-300)}`)));
        });

        for (let f = 0; f < totalFrames; f++) {
          if (signal?.aborted) {
            try { ff.stdin.end(); ff.kill('SIGTERM'); } catch {}
            throw new Error('Job cancelled');
          }
          const localT = f / fps;
          const html = renderMotionStageHtml(validScenes, sc.start + localT, {
            aspect,
            lang,
            cue: null,
            attribution: '',
            forceSceneIndex: i,
            forceLocalTime: localT,
          });
          await page.evaluate((h) => window.SET_HTML(h), html);
          const png = await page.screenshot({ type: 'png', omitBackground: true });
          if (!ff.stdin.write(png)) {
            await new Promise((r) => ff.stdin.once('drain', r));
          }
        }
        ff.stdin.end();
        await ffDone;
        sceneClips.push({ path: clipPath, start: sc.start, end: sc.end });
        onProgress?.({
          stage: 'mg_capture',
          pct: Math.round(10 + ((i + 1) / validScenes.length) * 46),
          detail: `Rendered scene ${i + 1}/${validScenes.length}`,
        });
      }

      // 2. Automatic source attribution bar (zero subdrop watermark)
      if (attribution) {
        const html = renderMotionStageHtml([], 0, { aspect, lang, cue: null, attribution });
        await page.evaluate((h) => window.SET_HTML(h), html);
        attribPng = path.join(workDir, 'attrib.png');
        await page.screenshot({ path: attribPng, type: 'png', omitBackground: true });
      }
      await page.close();

      // 3. Render ALL caption cues into ONE ffconcat PNG sequence (scales cleanly to 1,500+ cues!)
      const capRes = await renderCaptionConcatSequence({
        browser,
        workDir,
        cues,
        aspect,
        width,
        bandHeight: capBandH,
        duration,
        signal,
        onProgress,
      });
      concatPath = capRes.concatPath;
    } finally {
      await browser.close();
    }
  });

  onProgress?.({ stage: 'mg_composite', pct: 74, detail: 'Compositing MP4 with ffmpeg' });

  // Single clean ffmpeg filter graph: 1 source + K scene clips + 1 ffconcat caption input + optional 1 attrib PNG
  const inputs = ['-i', sourceVideoPath];
  let inputCursor = 1;
  const sceneInputIdx = [];
  for (const clip of sceneClips) {
    inputs.push('-c:v', 'libvpx-vp9', '-i', clip.path);
    sceneInputIdx.push({ idx: inputCursor++, start: clip.start, end: clip.end });
  }
  inputs.push('-f', 'concat', '-safe', '0', '-i', concatPath);
  const capIdx = inputCursor++;

  let attribIdx = -1;
  if (attribPng) {
    inputs.push('-i', attribPng);
    attribIdx = inputCursor++;
  }

  const chains = [];
  let capY = height - capBandH;
  if (vStack) {
    capY = vStack.captionTop;
    chains.push(`[0:v]split=2[bg][fg]`);
    chains.push(`[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=24:4,eq=brightness=-0.22[bgf]`);
    chains.push(`[fg]scale=${vStack.videoW}:${vStack.videoH}:force_original_aspect_ratio=decrease[fgf]`);
    chains.push(`[bgf][fgf]overlay=(W-w)/2:${vStack.videoTop}[v0]`);
  } else {
    chains.push(`[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black[v0]`);
  }

  // NO full-frame eq=brightness pop! Localized soft scrim is rendered inside each scene's VP9-alpha layer.
  let cur = 'v0';
  sceneInputIdx.forEach((s, k) => {
    const shifted = `sc${k}`;
    const out = `vs${k}`;
    chains.push(`[${s.idx}:v]setpts=PTS+${s.start.toFixed(3)}/TB[${shifted}]`);
    chains.push(`[${cur}][${shifted}]overlay=0:0:eof_action=pass:enable='between(t,${s.start.toFixed(2)},${s.end.toFixed(2)})'[${out}]`);
    cur = out;
  });

  // Single overlay for ALL cues (even 1,500+ cues!)
  chains.push(`[${cur}][${capIdx}:v]overlay=0:${capY}:eof_action=pass[vcaps]`);
  cur = 'vcaps';

  if (attribIdx >= 0) {
    chains.push(`[${cur}][${attribIdx}:v]overlay=0:0[vout]`);
    cur = 'vout';
  }

  const metaComment = attribution || 'Created with subdrop';
  const ffArgs = [
    '-y',
    '-loglevel', 'error',
    ...inputs,
    '-filter_complex', chains.join(';'),
    '-map', `[${cur}]`,
    '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-movflags', '+faststart',
    '-metadata', `comment=${metaComment}`,
    '-t', duration.toFixed(2),
    outMp4Path,
  ];

  try {
    await runFfmpeg(ffArgs, { signal, ffmpegBin: cfg.ffmpegBin });
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }

  onProgress?.({ stage: 'done', pct: 100, detail: 'Export complete' });
  return { outMp4Path, aspect, width, height, sceneCount: validScenes.length, cueCount: cues.length, duration };
}

/**
 * Restored subtitle burn-in MP4 export (single ffconcat caption overlay, zero watermark, rights-gated by caller).
 */
export async function exportBurnedSubtitlesMp4({
  sourceVideoPath,
  outMp4Path,
  cues = [],
  aspect = '16:9',
  lang = 'ko',
  attribution = '',
  signal,
  onProgress,
} = {}) {
  if (!sourceVideoPath || !fs.existsSync(sourceVideoPath)) {
    throw new Error('Local source video file is required to burn subtitles.');
  }
  const cfg = getServerConfig();
  const duration = await probeDuration(cfg.ffprobeBin, sourceVideoPath);
  const width = aspect === '9:16' ? 1080 : 1280;
  const height = aspect === '9:16' ? 1920 : 720;
  const capBandH = aspect === '9:16' ? 320 : 170;
  const workDir = path.join(path.dirname(outMp4Path), `.burn_export_${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });

  const { chromium } = await import('playwright-core');
  const launchOpts = {
    headless: true,
    ...(cfg.chromePath ? { executablePath: cfg.chromePath } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu-sandbox'],
  };

  let concatPath = '';
  let attribPng = '';
  await withExportBrowserLock(async () => {
    const browser = await chromium.launch(launchOpts);
    try {
      const capRes = await renderCaptionConcatSequence({
        browser,
        workDir,
        cues,
        aspect,
        width,
        bandHeight: capBandH,
        duration,
        signal,
        onProgress,
      });
      concatPath = capRes.concatPath;

      if (attribution) {
        const renderHtmlPath = path.join(workDir, 'attr.html');
        fs.writeFileSync(renderHtmlPath, buildRenderPageHtml({ aspect, width, height }), 'utf8');
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
        await page.goto(pathToFileURL(renderHtmlPath).href, { waitUntil: 'load' });
        await page.evaluate(() => window.READY);
        const html = renderMotionStageHtml([], 0, { aspect, lang, cue: null, attribution });
        await page.evaluate((h) => window.SET_HTML(h), html);
        attribPng = path.join(workDir, 'attrib.png');
        await page.screenshot({ path: attribPng, type: 'png', omitBackground: true });
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });

  const inputs = ['-i', sourceVideoPath, '-f', 'concat', '-safe', '0', '-i', concatPath];
  const chains = [];
  if (aspect === '9:16') {
    chains.push(`[0:v]split=2[bg][fg]`);
    chains.push(`[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=24:4,eq=brightness=-0.2[bgf]`);
    chains.push(`[fg]scale=${width}:-2:force_original_aspect_ratio=decrease[fgf]`);
    chains.push(`[bgf][fgf]overlay=(W-w)/2:(H-h)*0.55[v0]`);
  } else {
    chains.push(`[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black[v0]`);
  }
  chains.push(`[v0][1:v]overlay=0:${height - capBandH}:eof_action=pass[vcaps]`);
  let cur = 'vcaps';
  if (attribPng) {
    inputs.push('-i', attribPng);
    chains.push(`[${cur}][2:v]overlay=0:0[vout]`);
    cur = 'vout';
  }

  try {
    await runFfmpeg([
      '-y', '-loglevel', 'error',
      ...inputs,
      '-filter_complex', chains.join(';'),
      '-map', `[${cur}]`, '-map', '0:a?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      '-metadata', `comment=${attribution || 'Created with subdrop'}`,
      '-t', duration.toFixed(2),
      outMp4Path,
    ], { signal, ffmpegBin: cfg.ffmpegBin });
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }

  onProgress?.({ stage: 'done', pct: 100, detail: 'Subtitle burn complete' });
  return { outMp4Path, aspect, width, height, duration };
}
