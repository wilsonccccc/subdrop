import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { APP_ROOT, getServerConfig } from '../config.mjs';
import { esc } from '../../packages/core/index.mjs';
import { flattenCueLines, getCueSourceText, getCueTargetText, isRtlLang } from './validate.mjs';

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

function buildCaptionBandHtml({ aspect, width, bandHeight }) {
  const assetsDir = resolveAssetsDir();
  const pretUrl = pathToFileURL(path.join(assetsDir, 'pretendard-var.woff2')).href;
  const isV = aspect === '9:16';
  const wrapPos = isV ? 'top:0;bottom:48px;display:flex;align-items:center;justify-content:center' : `bottom:${Math.round(bandHeight * 0.2)}px`;
  const bodyBg = isV
    ? 'background:linear-gradient(180deg,rgba(12,11,16,0.72) 0%,rgba(12,11,16,0.92) 48%,rgba(10,9,14,0.97) 100%);border-top:1px solid rgba(251,250,247,0.12)'
    : 'background:transparent';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face{font-family:Pretendard;src:url("${pretUrl}") format("woff2");font-weight:45 920}
    html,body{margin:0;padding:0;width:${width}px;height:${bandHeight}px;background:transparent;overflow:hidden;font-family:Pretendard,-apple-system,sans-serif}
    #band{position:relative;width:${width}px;height:${bandHeight}px;container-type:inline-size;${bodyBg}}
    .cap-wrap{position:absolute;left:3.5%;right:3.5%;${wrapPos};text-align:center}
    .sdm-cap-box{display:inline-flex;flex-direction:column;align-items:center;gap:0.2em;background:${isV ? 'transparent' : 'rgba(12,11,16,0.86)'};border:${isV ? 'none' : '1px solid rgba(255,255,255,0.14)'};border-radius:${isV ? '0' : '1.05cqw'};padding:${isV ? '1.2cqw 2.4cqw' : '0.75cqw 1.8cqw'};max-width:97%;overflow:hidden}
    .sdm-cap-ko{font-weight:700;line-height:1.28;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:90cqw;font-size:${isV ? 'min(4.4cqw,calc(88cqw / max(10,var(--ko-len,18) * 0.92)))' : 'min(2.3cqw,calc(86cqw / max(10,var(--ko-len,18) * 0.85)))'}}
    .sdm-cap-en{font-weight:500;line-height:1.28;color:#E2DFDB;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:90cqw;font-size:${isV ? 'min(2.9cqw,calc(88cqw / max(14,var(--en-len,36) * 0.56)))' : 'min(1.55cqw,calc(86cqw / max(14,var(--en-len,36) * 0.52)))'}}
  </style></head><body><div id="band"></div>
  <script>
    window.READY = Promise.all([
      document.fonts.load('700 24px Pretendard'),
      document.fonts.load('500 20px Pretendard'),
    ]).then(() => document.fonts.ready);
    window.SET_HTML = (html) => { document.getElementById('band').innerHTML = html; };
  </script></body></html>`;
}

function buildAttribHtml({ aspect, width, height, attribution }) {
  const assetsDir = resolveAssetsDir();
  const pretUrl = pathToFileURL(path.join(assetsDir, 'pretendard-var.woff2')).href;
  const isV = aspect === '9:16';
  const style = isV
    ? 'left:4%;right:4%;bottom:1.8%;text-align:center;font-size:22px'
    : 'right:2.5%;bottom:1%;max-width:68%;text-align:right;font-size:14px';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face{font-family:Pretendard;src:url("${pretUrl}") format("woff2");font-weight:45 920}
    html,body{margin:0;padding:0;width:${width}px;height:${height}px;background:transparent;overflow:hidden;font-family:Pretendard,-apple-system,sans-serif}
    .attr{position:absolute;${style};color:rgba(255,255,255,0.68);text-shadow:0 1px 4px rgba(0,0,0,0.85);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  </style></head><body><div class="attr">${esc(attribution)}</div>
  <script>window.READY = document.fonts.load('500 18px Pretendard').then(() => document.fonts.ready);</script>
  </body></html>`;
}

function renderCueOnlyMarkup(cue, targetLang = '') {
  const effLang = targetLang || cue?.targetLang || 'ko';
  const dstText = flattenCueLines(getCueTargetText(cue, effLang));
  const srcText = flattenCueLines(getCueSourceText(cue));
  if (!dstText && !srcText) return '';
  const rtlAttr = isRtlLang(effLang) ? ' dir="rtl"' : '';
  return `<div class="cap-wrap"><div class="sdm-cap-box">
    ${dstText ? `<div class="sdm-cap-ko"${rtlAttr} style="--ko-len:${Math.max(8, dstText.length)}">${esc(dstText)}</div>` : ''}
    ${srcText ? `<div class="sdm-cap-en" style="--en-len:${Math.max(12, srcText.length)}">${esc(srcText)}</div>` : ''}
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

function probeDuration(ffprobeBin, videoPath) {
  return new Promise((resolve) => {
    const child = spawn(ffprobeBin, [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', '--', videoPath,
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => {
      const dur = Number(out.trim());
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 60);
    });
    child.on('error', () => resolve(60));
  });
}

/**
 * Builds a single ffconcat file covering [0, duration] with blank.png for gaps.
 * Feeds ALL cues (even 1,500+ cues!) through ONE ffmpeg decoder input & ONE overlay.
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
    if (start > cur + 0.03) pushItem(blankName, start - cur);
    pushItem(e.file, end - start);
    cur = end;
    if (cur >= duration) break;
  }

  if (cur < duration - 0.03) pushItem(blankName, duration - cur);
  lines.push(`file '${blankName}'`);
  return lines.join('\n') + '\n';
}

/**
 * Subtitle burn-in MP4 export (single ffconcat 2-line caption overlay, zero watermark, rights-gated by caller).
 * Motion-graphics authoring has moved to the user's own Claude via docs/motion-guideline.md (R8).
 */
export async function exportBurnedSubtitlesMp4({
  sourceVideoPath,
  outMp4Path,
  cues = [],
  aspect = '16:9',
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
  const capBandH = aspect === '9:16' ? 420 : 170;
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
      const capHtmlPath = path.join(workDir, 'cap_band.html');
      fs.writeFileSync(capHtmlPath, buildCaptionBandHtml({ aspect, width, bandHeight: capBandH }), 'utf8');
      const page = await browser.newPage({ viewport: { width, height: capBandH }, deviceScaleFactor: 1 });
      await page.goto(pathToFileURL(capHtmlPath).href, { waitUntil: 'load' });
      await page.evaluate(() => window.READY);

      await page.evaluate(() => window.SET_HTML(''));
      const blankName = 'cap_blank.png';
      await page.screenshot({ path: path.join(workDir, blankName), type: 'png', omitBackground: true });

      const usableCues = (cues || [])
        .filter((c) => c && (c.ko || c.en) && Number(c.end) > Number(c.start))
        .sort((a, b) => Number(a.start) - Number(b.start));

      const entries = [];
      for (let k = 0; k < usableCues.length; k++) {
        if (signal?.aborted) throw new Error('Job cancelled');
        const c = usableCues[k];
        const html = renderCueOnlyMarkup(c, lang);
        if (!html) continue;
        await page.evaluate((h) => window.SET_HTML(h), html);
        const file = `cap_${String(k).padStart(4, '0')}.png`;
        await page.screenshot({ path: path.join(workDir, file), type: 'png', omitBackground: true });
        entries.push({ file, start: Number(c.start), end: Number(c.end) });
        if (usableCues.length >= 200 && k % 100 === 0) {
          onProgress?.({ stage: 'burn_captions', pct: Math.min(80, 15 + Math.round((k / usableCues.length) * 65)), detail: `Captions ${k}/${usableCues.length}` });
        }
      }
      concatPath = path.join(workDir, 'caps.ffconcat');
      fs.writeFileSync(concatPath, buildCaptionConcatManifest(entries, { blankName, duration }), 'utf8');
      await page.close();

      if (attribution) {
        const attrHtmlPath = path.join(workDir, 'attr.html');
        fs.writeFileSync(attrHtmlPath, buildAttribHtml({ aspect, width, height, attribution }), 'utf8');
        const ap = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
        await ap.goto(pathToFileURL(attrHtmlPath).href, { waitUntil: 'load' });
        await ap.evaluate(() => window.READY);
        attribPng = path.join(workDir, 'attrib.png');
        await ap.screenshot({ path: attribPng, type: 'png', omitBackground: true });
        await ap.close();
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
    chains.push(`[bgf][fgf]overlay=(W-w)/2:(H-h)*0.44[v0]`);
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
