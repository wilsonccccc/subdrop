import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { getChromeExecutablePath, APP_ROOT } from '../server/config.mjs';
import {
  MOTION_TEMPLATES,
  getMotionStageCss,
  renderMotionStageHtml,
  validateMotionDoc,
} from '../packages/core/src/motion-stage.mjs';

function resolveAssetsDir() {
  const candidates = [
    path.join(APP_ROOT, 'dist', 'assets'),
    path.join(APP_ROOT, 'public', 'assets'),
  ];
  return candidates.find((d) => fs.existsSync(path.join(d, 'pretendard-var.woff2'))) || candidates[0];
}

function buildMaxLengthScenes() {
  // Exceed validator limits intentionally so validateMotionDoc enforces the real production caps!
  const overTitle = '최대 허용 제목 길이 경계 검증 테스트 문구 가나다라마바사아자차카타파하 ABCDEFGH 1234567890';
  const overSub = '최대 허용 부제목 길이 경계 검증 문구입니다. 줄바꿈과 카드 안 모든 텍스트 요소가 절대 잘리지 않고 경계 안에 들어오는지 엄격히 점검합니다 1234567890.';
  const overQuote = '최대 허용 인용문 길이 검증 문장입니다. 실제 영상 상단 중앙 밴드에 채워져도 잘리거나 겹치지 않고 선명하게 읽혀야 합니다 가나다라마바사아자차카타파하 1234567890!';
  const overSrc = '출처 표시 최대 길이 검증 · NASA 공공저작물 · Public domain verification string';

  const raw = [
    {
      id: 'max_number',
      type: 'number',
      start: 0,
      end: 8,
      value: 999999,
      decimals: 0,
      prefix: '약',
      suffix: '%',
      label: '최대 허용 핵심 수치 라벨 테스트 가나다라마바사아자차카타',
      subtitle: overSub,
      sourceNote: overSrc,
      total: 1000000,
    },
    {
      id: 'max_bar',
      type: 'bar_compare',
      start: 10,
      end: 18,
      title: overTitle,
      subtitle: overSub,
      unit: '단위: 억 달러',
      sourceNote: overSrc,
      bars: Array.from({ length: 4 }, (_, i) => ({
        label: `긴비교항목_${i + 1}_테스트라벨`,
        value: (4 - i) * 100,
        display: `${(4 - i) * 100}억`,
        highlight: i === 0,
      })),
    },
    {
      id: 'max_line',
      type: 'line_compare',
      start: 20,
      end: 28,
      title: overTitle,
      subtitle: overSub,
      unit: '단위: 퍼센트(%)',
      sourceNote: overSrc,
      xLabels: ['2020', '2021', '2022', '2023', '2024', '2025'],
      series: [
        { label: '첫번째시리즈매우긴라벨', points: [10, 22, 35, 55, 74, 95] },
        { label: '두번째시리즈매우긴라벨', points: [8, 12, 20, 31, 44, 60] },
      ],
      marks: [
        { index: 2, label: '전환점' },
        { index: 5, label: '최고치' },
      ],
    },
    {
      id: 'max_steps',
      type: 'steps',
      start: 30,
      end: 38,
      title: overTitle,
      subtitle: overSub,
      sourceNote: overSrc,
      steps: Array.from({ length: 4 }, (_, i) => ({
        icon: 'Layers',
        label: `단계 ${i + 1} 긴 공정 제목 문자열`,
        note: `단계 ${i + 1} 최대 길이 설명 문구 테스트입니다`,
      })),
    },
    {
      id: 'max_keyword',
      type: 'keyword',
      start: 40,
      end: 48,
      term: '최대 허용 핵심 개념 제목 테스트 가나다라마바사아자차카타파하',
      definition: '최대 허용 길이 핵심 개념 설명문입니다. 세 개 태그와 함께 렌더링해도 모든 텍스트 요소가 카드 경계 안에 잘림 없이 들어오는지 엄격히 검증합니다 가나다라마바사!',
      icon: 'Building',
      tags: ['긴태그일번테스트라벨', '긴태그이번테스트라벨', '긴태그삼번테스트라벨'],
      sourceNote: overSrc,
    },
    {
      id: 'max_quote',
      type: 'quote',
      start: 50,
      end: 58,
      text: overQuote,
      highlight: '인용문 길이 검증',
      isVerbatim: true,
      author: '최대길이작성자명테스트문자열_NASA_공공저작물',
      sourceNote: overSrc,
    },
    {
      id: 'max_chapter',
      type: 'chapter',
      start: 60,
      end: 68,
      chapterNo: 99,
      title: overTitle,
      subtitle: overSub,
      sourceNote: overSrc,
    },
    {
      id: 'max_timeline',
      type: 'timeline',
      start: 70,
      end: 78,
      title: overTitle,
      sourceNote: overSrc,
      events: Array.from({ length: 4 }, (_, i) => ({
        date: `202${i}-12-31`,
        label: `이벤트 ${i + 1} 긴 제목 테스트 문자열`,
        note: `이벤트 ${i + 1} 최대 길이 설명 문구 검증입니다`,
      })),
    },
  ];
  return validateMotionDoc(raw, { duration: 120, maxScenes: 24 });
}

test('R5 honest bbox invariant: all 8 templates in BOTH 16:9 and 9:16 keep EVERY text element inside .sdm-card with zero clipping', async (t) => {
  const chromePath = getChromeExecutablePath();
  if (!chromePath) {
    t.skip('Chrome/Chromium binary not available in this environment');
    return;
  }

  const scenes = buildMaxLengthScenes();
  assert.equal(scenes.length, MOTION_TEMPLATES.length);

  const assetsDir = resolveAssetsDir();
  const pretUrl = pathToFileURL(path.join(assetsDir, 'pretendard-var.woff2')).href;
  const jbm700 = pathToFileURL(path.join(assetsDir, 'jbm-700.woff2')).href;
  const jbm800 = pathToFileURL(path.join(assetsDir, 'jbm-800.woff2')).href;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-bbox-'));
  const browser = await chromium.launch({
    headless: true,
    executablePath: chromePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const viewports = [
    { aspect: '16:9', width: 1920, height: 1080, maxCardW: 1240.5, maxCardH: 432.5, maxBottom: 500, minTop: 0 },
    { aspect: '9:16', width: 1080, height: 1920, maxCardW: 1080, maxCardH: 692, maxBottom: 852, minTop: 155 },
  ];
  const report = {};

  try {
    for (const vp of viewports) {
      const htmlShell = `<!doctype html><html><head><meta charset="utf-8"><style>
        @font-face{font-family:Pretendard;src:url("${pretUrl}") format("woff2");font-weight:45 920}
        @font-face{font-family:JBM;src:url("${jbm700}") format("woff2");font-weight:700}
        @font-face{font-family:JBM;src:url("${jbm800}") format("woff2");font-weight:800}
        html,body{margin:0;padding:0;width:${vp.width}px;height:${vp.height}px;background:#0a0a0c;overflow:hidden}
        #root{position:relative;width:${vp.width}px;height:${vp.height}px}
        ${getMotionStageCss()}
      </style></head><body><div id="root"></div></body></html>`;
      const htmlPath = path.join(tmpDir, `stage_${vp.width}x${vp.height}.html`);
      fs.writeFileSync(htmlPath, htmlShell, 'utf8');

      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
      await page.evaluate(async () => {
        await Promise.all([
          document.fonts.load('600 22px Pretendard'),
          document.fonts.load('800 32px Pretendard'),
          document.fonts.load('800 32px JBM'),
        ]);
        await document.fonts.ready;
      });

      const results = [];
      for (const sc of scenes) {
        const html = renderMotionStageHtml(scenes, sc.start + 1.6, {
          aspect: vp.aspect,
          lang: 'ko',
          cue: { ko: '테스트용 하단 자막 문장입니다.', en: 'Test subtitle line shown below video.' },
          attribution: 'NASA (공공저작물)',
        });
        const m = await page.evaluate((markup) => {
          document.getElementById('root').innerHTML = markup;
          const card = document.querySelector('.sdm-card');
          if (!card) return null;
          const cr = card.getBoundingClientRect();
          const eyebrow = card.querySelector('.sdm-eyebrow');
          const ebStyle = eyebrow ? getComputedStyle(eyebrow) : null;
          const text = card.innerText || '';

          // Check EVERY visible text element inside .sdm-card (skip decorative .sdm-ambient & .sdm-orbit)
          const overflows = [];
          const els = card.querySelectorAll('*');
          for (const el of els) {
            if (el.closest('.sdm-ambient') || el.closest('.sdm-orbit') || el.classList.contains('sdm-ambient') || el.classList.contains('sdm-orbit')) continue;
            const hasDirectText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0);
            if (!hasDirectText) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.left < cr.left - 1.5 || r.right > cr.right + 1.5 || r.top < cr.top - 1.5 || r.bottom > cr.bottom + 1.5) {
              overflows.push({
                cls: el.className || el.tagName,
                text: (el.textContent || '').trim().slice(0, 32),
                elRect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
                cardRect: [Math.round(cr.left), Math.round(cr.top), Math.round(cr.right), Math.round(cr.bottom)],
              });
            }
          }

          return {
            left: Math.round(cr.left * 100) / 100,
            top: Math.round(cr.top * 100) / 100,
            right: Math.round(cr.right * 100) / 100,
            bottom: Math.round(cr.bottom * 100) / 100,
            width: Math.round(cr.width * 100) / 100,
            height: Math.round(cr.height * 100) / 100,
            centerX: Math.round((cr.left + cr.width / 2) * 100) / 100,
            hasProgBar: Boolean(document.querySelector('.sdm-prog')),
            hasCounter: /\b\d{2}\s*\/\s*\d{2}\b/.test(text),
            eyebrowFont: ebStyle ? ebStyle.fontFamily : '',
            eyebrowTransform: ebStyle ? ebStyle.textTransform : '',
            clippedVertically: card.scrollHeight > card.clientHeight + 2,
            scrollHeight: card.scrollHeight,
            clientHeight: card.clientHeight,
            overflows,
          };
        }, html);

        assert.ok(m, `${vp.aspect} card missing for ${sc.type}`);
        assert.ok(m.width <= vp.maxCardW, `${vp.aspect} ${sc.type} width ${m.width} > ${vp.maxCardW}`);
        assert.ok(m.height <= vp.maxCardH, `${vp.aspect} ${sc.type} height ${m.height} > ${vp.maxCardH}`);
        assert.ok(Math.abs(m.centerX - vp.width / 2) <= 2, `${vp.aspect} ${sc.type} centerX ${m.centerX} not centered`);
        assert.ok(m.top >= vp.minTop && m.bottom <= vp.maxBottom, `${vp.aspect} ${sc.type} out of band (${m.top}..${m.bottom})`);
        assert.equal(m.hasProgBar, false, `${vp.aspect} ${sc.type} must not render .sdm-prog`);
        assert.equal(m.hasCounter, false, `${vp.aspect} ${sc.type} must not render counter`);
        assert.ok(/Pretendard/i.test(m.eyebrowFont), `${vp.aspect} ${sc.type} eyebrow must use Pretendard`);
        assert.equal(m.eyebrowTransform, 'none', `${vp.aspect} ${sc.type} eyebrow text-transform must be none`);
        assert.equal(m.clippedVertically, false, `${vp.aspect} ${sc.type} clipped vertically (${m.scrollHeight} > ${m.clientHeight})`);
        assert.equal(m.overflows.length, 0, `${vp.aspect} ${sc.type} text element overflows card: ${JSON.stringify(m.overflows)}`);

        results.push({ template: sc.type, ...m });
      }
      report[vp.aspect] = results;
      await page.close();
    }
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (process.env.SUBDROP_BBOX_REPORT) {
    fs.mkdirSync(path.dirname(process.env.SUBDROP_BBOX_REPORT), { recursive: true });
    fs.writeFileSync(process.env.SUBDROP_BBOX_REPORT, JSON.stringify({ assetsDir: path.basename(path.dirname(assetsDir)) + '/' + path.basename(assetsDir), report }, null, 2));
  }
});
