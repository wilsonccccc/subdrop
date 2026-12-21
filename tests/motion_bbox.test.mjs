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

function buildMaxLengthScenes() {
  const long96 = '최장 길이 검증을 위한 제목 문구입니다 긴 한글과 영문 단어를 섞어 줄바꿈과 카드 최대 높이를 엄격하게 점검합니다 가나다라마바사아자차카타파하 ABCDEFGH';
  const long160 = '부제목 최대 허용 길이(160자) 테스트 문장입니다. 실제 1920x1080 영상 상단 중앙 밴드에 모든 텍스트가 채워졌을 때도 카드 높이 432px(40%)와 너비 1240px 제한을 절대 넘지 않는지 확인합니다. Longest allowed subtitle text check 1234567890.';
  const long190 = '인용문 최대 허용 길이(190자) 테스트입니다. 긴 강의 핵심 통찰을 한 문장으로 응축해 표시할 때에도 상단 밴드가 1920x1080 기준 40% 높이(432px)와 1240px 너비를 넘지 않아 원본 영상 중앙부가 계속 선명하게 보이도록 유지되는지 검증합니다. Maximum length quote boundary check!';
  const longSrc = '출처 표시 최대 길이 검증 · NASA 공공저작물 · Public domain source verification string 1234567890';

  const raw = [
    {
      id: 'max_number',
      type: 'number',
      start: 0,
      end: 8,
      value: 999999,
      decimals: 2,
      prefix: '약',
      suffix: '개 기업',
      label: '가장 긴 핵심 수치 설명 라벨 테스트입니다 최대 칠십이 자 경계를 확인해요 가나다라마바사아자차카타파하 1234567890',
      subtitle: long160,
      sourceNote: longSrc,
      barPct: 100,
    },
    {
      id: 'max_bar',
      type: 'bar_compare',
      start: 10,
      end: 18,
      title: long96,
      subtitle: long160,
      unit: '최대 단위 설명 문자열 20자 초과',
      sourceNote: longSrc,
      bars: Array.from({ length: 6 }, (_, i) => ({
        label: `아주긴비교항목레이블_${i + 1}_테스트문자열`,
        value: (6 - i) * 100,
        display: `${(6 - i) * 100} 억달러`,
        highlight: i === 0,
      })),
    },
    {
      id: 'max_line',
      type: 'line_compare',
      start: 20,
      end: 28,
      title: long96,
      subtitle: long160,
      unit: '단위: 퍼센트(%)',
      sourceNote: longSrc,
      xLabels: ['2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026'],
      series: [
        { label: '첫번째시리즈매우긴레이블', points: [10, 22, 18, 35, 42, 48, 55, 62, 70, 74, 88, 95] },
        { label: '두번째시리즈매우긴레이블', points: [8, 12, 15, 20, 24, 28, 31, 35, 40, 44, 51, 60] },
        { label: '세번째시리즈매우긴레이블', points: [5, 7, 10, 12, 14, 19, 22, 25, 29, 32, 37, 45] },
      ],
      marks: [
        { index: 3, label: '전환점' },
        { index: 11, label: '최고치' },
      ],
    },
    {
      id: 'max_steps',
      type: 'steps',
      start: 30,
      end: 38,
      title: long96,
      subtitle: long160,
      sourceNote: longSrc,
      steps: Array.from({ length: 5 }, (_, i) => ({
        icon: 'Layers',
        label: `단계 ${i + 1} 매우 긴 공정 제목 문자열 테스트입니다`,
        note: `단계 ${i + 1}에 대한 최대 길이 설명 문구입니다. 줄바꿈과 카드 높이 한계를 엄격히 검증합니다.`,
      })),
    },
    {
      id: 'max_keyword',
      type: 'keyword',
      start: 40,
      end: 48,
      term: '최대 허용 길이 핵심 개념 제목 테스트입니다 오십육 자 경계를 꽉 채워 검증합니다 가나다라마바사',
      definition: '핵심 개념 설명문 최대 허용 길이(180자) 검증 문구입니다. 실제 1920x1080 영상 상단 중앙 밴드에 가장 긴 텍스트와 네 개의 태그가 모두 들어가도 카드 높이 432px 및 너비 1240px 한계를 유지하는지 확인합니다. Maximum allowed definition boundary test 1234567890!',
      icon: 'Building',
      tags: ['매우긴태그일번테스트문자열', '매우긴태그이번테스트문자열', '매우긴태그삼번테스트문자열', '매우긴태그사번테스트문자열'],
      sourceNote: longSrc,
    },
    {
      id: 'max_quote',
      type: 'quote',
      start: 50,
      end: 58,
      text: long190,
      highlight: '핵심 통찰',
      author: '최대길이작성자명테스트문자열_NASA_공공저작물_1234567890',
      sourceNote: longSrc,
    },
    {
      id: 'max_chapter',
      type: 'chapter',
      start: 60,
      end: 68,
      chapterNo: 99,
      title: '최대 허용 길이 챕터 제목 테스트입니다 칠십이 자 경계를 꽉 채워서 상단 중앙 밴드 높이와 너비를 검증합니다 가나다라마바사아자차',
      subtitle: '최대 허용 길이 챕터 부제목 테스트입니다 백이십 자 경계를 꽉 채워서 줄바꿈 시에도 카드 높이 432px를 절대 넘지 않는지 확인합니다 Maximum chapter subtitle length test 1234567890!',
      sourceNote: longSrc,
    },
    {
      id: 'max_timeline',
      type: 'timeline',
      start: 70,
      end: 78,
      title: long96,
      sourceNote: longSrc,
      events: Array.from({ length: 6 }, (_, i) => ({
        date: `202${i}-12-31`,
        label: `타임라인 이벤트 ${i + 1} 매우 긴 제목 문자열 검증`,
        note: `이벤트 ${i + 1} 최대 길이 설명 문구입니다. 줄바꿈과 카드 높이 한계를 확인합니다.`,
      })),
    },
  ];
  return validateMotionDoc(raw, { duration: 120, maxScenes: 24 });
}

test('R3 bbox invariant: all 8 templates at 1920x1080 max-length text stay <= 1240x432 top-center with no counter/progress', async (t) => {
  const chromePath = getChromeExecutablePath();
  if (!chromePath) {
    t.skip('Chrome/Chromium binary not available in this environment');
    return;
  }

  const scenes = buildMaxLengthScenes();
  assert.equal(scenes.length, MOTION_TEMPLATES.length);

  const assetsDir = path.join(APP_ROOT, 'public', 'assets');
  const pretUrl = pathToFileURL(path.join(assetsDir, 'pretendard-var.woff2')).href;
  const jbm700 = pathToFileURL(path.join(assetsDir, 'jbm-700.woff2')).href;
  const jbm800 = pathToFileURL(path.join(assetsDir, 'jbm-800.woff2')).href;

  const htmlShell = `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face{font-family:Pretendard;src:url("${pretUrl}") format("woff2");font-weight:45 920}
    @font-face{font-family:JBM;src:url("${jbm700}") format("woff2");font-weight:700}
    @font-face{font-family:JBM;src:url("${jbm800}") format("woff2");font-weight:800}
    html,body{margin:0;padding:0;width:1920px;height:1080px;background:#0a0a0c;overflow:hidden}
    #root{position:relative;width:1920px;height:1080px}
    ${getMotionStageCss()}
  </style></head><body><div id="root"></div></body></html>`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subdrop-bbox-'));
  const htmlPath = path.join(tmpDir, 'stage.html');
  fs.writeFileSync(htmlPath, htmlShell, 'utf8');

  const browser = await chromium.launch({
    headless: true,
    executablePath: chromePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await Promise.all([
        document.fonts.load('600 22px Pretendard'),
        document.fonts.load('800 32px Pretendard'),
        document.fonts.load('800 32px JBM'),
      ]);
      await document.fonts.ready;
    });

    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const html = renderMotionStageHtml(scenes, sc.start + 1.6, {
        aspect: '16:9',
        lang: 'ko',
        cue: { ko: '테스트용 하단 자막 문장입니다.', en: 'Test subtitle line shown below video.' },
        attribution: 'NASA (공공저작물)',
      });
      const m = await page.evaluate((markup) => {
        document.getElementById('root').innerHTML = markup;
        const card = document.querySelector('.sdm-card');
        if (!card) return null;
        const r = card.getBoundingClientRect();
        const eyebrow = card.querySelector('.sdm-eyebrow');
        const ebStyle = eyebrow ? getComputedStyle(eyebrow) : null;
        const text = card.innerText || '';
        return {
          left: Math.round(r.left * 100) / 100,
          top: Math.round(r.top * 100) / 100,
          right: Math.round(r.right * 100) / 100,
          bottom: Math.round(r.bottom * 100) / 100,
          width: Math.round(r.width * 100) / 100,
          height: Math.round(r.height * 100) / 100,
          centerX: Math.round((r.left + r.width / 2) * 100) / 100,
          hasProgBar: Boolean(document.querySelector('.sdm-prog')),
          hasCounter: /\b\d{2}\s*\/\s*\d{2}\b/.test(text),
          eyebrowFont: ebStyle ? ebStyle.fontFamily : '',
          eyebrowTransform: ebStyle ? ebStyle.textTransform : '',
          eyebrowText: eyebrow ? eyebrow.textContent.trim() : '',
          clippedVertically: card.scrollHeight > card.clientHeight + 2,
          scrollHeight: card.scrollHeight,
          clientHeight: card.clientHeight,
        };
      }, html);

      assert.ok(m, `card missing for template ${sc.type}`);
      assert.ok(m.width <= 1240.5, `${sc.type} width ${m.width} > 1240`);
      assert.ok(m.height <= 432.5, `${sc.type} height ${m.height} > 432`);
      assert.ok(Math.abs(m.centerX - 960) <= 2, `${sc.type} centerX ${m.centerX} not centered around 960`);
      assert.ok(m.top >= 0 && m.bottom <= 500, `${sc.type} top/bottom out of top band (${m.top}..${m.bottom})`);
      assert.equal(m.hasProgBar, false, `${sc.type} must not render .sdm-prog`);
      assert.equal(m.hasCounter, false, `${sc.type} must not render XX / YY counter`);
      assert.ok(/Pretendard/i.test(m.eyebrowFont), `${sc.type} eyebrow font must use Pretendard, got ${m.eyebrowFont}`);
      assert.equal(m.eyebrowTransform, 'none', `${sc.type} eyebrow text-transform must be none`);

      results.push({ template: sc.type, ...m });
    }
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (process.env.SUBDROP_BBOX_REPORT) {
    fs.mkdirSync(path.dirname(process.env.SUBDROP_BBOX_REPORT), { recursive: true });
    fs.writeFileSync(process.env.SUBDROP_BBOX_REPORT, JSON.stringify({ viewport: '1920x1080', limit: { maxWidth: 1240, maxHeight: 432, centerX: 960 }, templates: results }, null, 2));
  }
});
