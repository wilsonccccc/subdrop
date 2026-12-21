import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDb } from '../server/db.mjs';
import { bootstrapDemoData, SAMPLE_PROJECT_ID } from '../server/seed.mjs';
import { exportMotionMixMp4 } from '../server/engine/motion-export.mjs';
import { buildDeterministicMotionPlan } from '../server/engine/motion-plan.mjs';
import { startServer } from '../server/index.mjs';
import { getServerConfig } from '../server/config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROOF_DIR = path.resolve(ROOT, '..', 'proof');
const FRAMES_DIR = path.join(PROOF_DIR, 'frames');
const SHOTS_DIR = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(FRAMES_DIR, { recursive: true });
fs.mkdirSync(path.join(SHOTS_DIR, 'en'), { recursive: true });
fs.mkdirSync(path.join(SHOTS_DIR, 'ko'), { recursive: true });

const mode = process.argv[2] || 'all';
const cfg = getServerConfig();

function runFf(args) {
  const r = spawnSync(cfg.ffmpegBin, args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}`);
}

async function runMgExports() {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-mg-proof-'));
  try {
    const db = createDb(path.join(tmpData, 'subdrop.sqlite'));
    bootstrapDemoData(db, tmpData);
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(SAMPLE_PROJECT_ID);
    const sourceVideoPath = path.join(project.work_dir, 'source.mp4');
    const subs = JSON.parse(fs.readFileSync(path.join(project.work_dir, 'subs.json'), 'utf8'));
    const meta = JSON.parse(fs.readFileSync(path.join(project.work_dir, 'meta.json'), 'utf8'));
    const scenes = buildDeterministicMotionPlan({ meta, cues: subs.cues, lang: 'en' });
    const attr = 'Video: NASA (public domain) · https://www.youtube.com/watch?v=IwZVXmQdX1E';

    const out16 = path.join(PROOF_DIR, 'nasa_motion_16x9.mp4');
    const out9 = path.join(PROOF_DIR, 'nasa_motion_9x16.mp4');

    const t0 = Date.now();
    await exportMotionMixMp4({
      sourceVideoPath,
      outMp4Path: out16,
      scenes,
      cues: subs.cues,
      aspect: '16:9',
      lang: 'en',
      attribution: attr,
      fps: 24,
      onProgress: (ev) => console.log('[MG 16:9]', ev.pct + '%', ev.detail || ev.stage),
    });
    const t16 = ((Date.now() - t0) / 1000).toFixed(1);

    const t1 = Date.now();
    await exportMotionMixMp4({
      sourceVideoPath,
      outMp4Path: out9,
      scenes,
      cues: subs.cues,
      aspect: '9:16',
      lang: 'en',
      attribution: attr,
      fps: 24,
      onProgress: (ev) => console.log('[MG 9:16]', ev.pct + '%', ev.detail || ev.stage),
    });
    const t9 = ((Date.now() - t1) / 1000).toFixed(1);

    // Grab 3 frames per scene (enter, mid, near-exit) for 16:9 and 1 mid frame per scene for 9:16
    const grabs = [];
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const dur = sc.end - sc.start;
      const pts = [
        ['a', sc.start + 0.45],
        ['b', sc.start + dur * 0.5],
        ['c', sc.end - 0.55],
      ];
      for (const [label, ts] of pts) {
        const fname = `scene_${String(i + 1).padStart(2, '0')}_${sc.type}_${label}.jpg`;
        const fpath = path.join(FRAMES_DIR, fname);
        runFf(['-y', '-loglevel', 'error', '-ss', ts.toFixed(2), '-i', out16, '-frames:v', '1', '-q:v', '3', fpath]);
        grabs.push(fname);
      }
      const vname = `scene_${String(i + 1).padStart(2, '0')}_${sc.type}_9x16.jpg`;
      runFf(['-y', '-loglevel', 'error', '-ss', (sc.start + dur * 0.5).toFixed(2), '-i', out9, '-frames:v', '1', '-q:v', '3', path.join(FRAMES_DIR, vname)]);
    }

    // Build crisp README hero GIF from real NASA 16:9 MG-mix output (12s window covering chapter + number scenes, <5MB)
    const gifPath = path.join(ROOT, 'docs', 'readme-hero.gif');
    runFf([
      '-y', '-loglevel', 'error',
      '-ss', '7.5', '-t', '10',
      '-i', out16,
      '-vf', 'fps=8,scale=720:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=96[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3',
      gifPath,
    ]);

    const summary = {
      scenesCount: scenes.length,
      templateTypes: [...new Set(scenes.map((s) => s.type))],
      export16x9Sec: Number(t16),
      export9x16Sec: Number(t9),
      out16SizeMb: Number((fs.statSync(out16).size / 1e6).toFixed(2)),
      out9SizeMb: Number((fs.statSync(out9).size / 1e6).toFixed(2)),
      heroGifSizeMb: Number((fs.statSync(gifPath).size / 1e6).toFixed(2)),
      frameGrabsCount: grabs.length,
    };
    fs.writeFileSync(path.join(PROOF_DIR, 'mg_export_summary.json'), JSON.stringify(summary, null, 2));
    console.log('[MG SUMMARY]', JSON.stringify(summary, null, 2));
    db.close();
  } finally {
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
}

async function runScreenshots() {
  const { chromium } = await import('playwright-core');
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-shots-'));
  const port = 19100 + Math.floor(Math.random() * 500);
  const { server, db } = await startServer({ dataDir: tmpData, port });
  const browser = await chromium.launch({
    headless: true,
    ...(cfg.chromePath ? { executablePath: cfg.chromePath } : {}),
  });
  const consoleErrors = [];
  const overflows = [];

  try {
    const routes = [
      { key: 'study', path: '/' },
      { key: 'new', path: '/new' },
      { key: 'library', path: '/library' },
      { key: 'settings', path: '/settings' },
    ];

    for (const lang of ['en', 'ko']) {
      for (const vp of [{ width: 1440, height: 900, tag: '1440' }, { width: 390, height: 844, tag: '390' }]) {
        const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
        const page = await ctx.newPage();
        page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${lang}/${vp.tag}: ${m.text()}`); });
        for (const r of routes) {
          await page.goto(`http://127.0.0.1:${port}${r.path}?lang=${lang}`, { waitUntil: 'networkidle' });
          await page.waitForTimeout(350);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          if (overflow) overflows.push(`${lang}/${r.key}_${vp.tag}`);
          await page.screenshot({ path: path.join(SHOTS_DIR, lang, `${r.key}_${vp.tag}.png`), fullPage: false });

          if (r.key === 'study') {
            await page.getByTestId('tab-motion').click();
            await page.waitForTimeout(450);
            const ovM = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
            if (ovM) overflows.push(`${lang}/motion_${vp.tag}`);
            await page.screenshot({ path: path.join(SHOTS_DIR, lang, `motion_${vp.tag}.png`), fullPage: false });
          }
        }
        await ctx.close();
      }
    }

    // Generate clean 1280x640 social preview card (light theme, duo mark, plain lowercase subdrop)
    const scCtx = await browser.newContext({ viewport: { width: 1280, height: 640 } });
    const scPage = await scCtx.newPage();
    await scPage.goto(`http://127.0.0.1:${port}/?lang=en`, { waitUntil: 'networkidle' });
    await scPage.waitForTimeout(400);
    await scPage.screenshot({ path: path.join(ROOT, 'docs', 'social-preview.png'), fullPage: false });
    await scCtx.close();

    const report = { consoleErrors, overflows };
    fs.writeFileSync(path.join(PROOF_DIR, 'screenshots_report.json'), JSON.stringify(report, null, 2));
    console.log('[SCREENSHOTS]', JSON.stringify(report));
  } finally {
    await browser.close();
    server.close();
    db.close();
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
}

if (mode === 'mg' || mode === 'all') await runMgExports();
if (mode === 'shots' || mode === 'all') await runScreenshots();
