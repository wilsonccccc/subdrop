import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildReaderDocument } from '../server/engine/documents.mjs';
import { normalizeCueIds, validateAndBuildSummary } from '../server/engine/validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seedDir = path.join(ROOT, 'fixtures', 'seed_orbital');
const outDir = path.join(ROOT, 'dist-demo');

// Build base app first
execFileSync('npx', ['vite', 'build', '--outDir', 'dist-demo'], { cwd: ROOT, stdio: 'inherit' });

const meta = JSON.parse(fs.readFileSync(path.join(seedDir, 'meta.json'), 'utf8'));
const subs = JSON.parse(fs.readFileSync(path.join(seedDir, fs.existsSync(path.join(seedDir, 'subs.json')) ? 'subs.json' : '자막.json'), 'utf8'));
const cues = normalizeCueIds(subs.cues || []);
const outlinePath = path.join(seedDir, fs.existsSync(path.join(seedDir, 'outline.txt')) ? 'outline.txt' : '구성표.txt');
const outlineText = fs.existsSync(outlinePath) ? fs.readFileSync(outlinePath, 'utf8') : '';
const readerDoc = buildReaderDocument({ project: { id: 'nasa-moon-base', duration: meta.duration, status: 'completed', target_lang: 'ko' }, meta, cues, outlineText, targetLang: 'ko' });
const summaryKo = validateAndBuildSummary({
  threeLines: [
    { text: '미국이 민간 파트너 6개 사와 달 기지 구축에 나섭니다.', start: 5.4, end: 13.3 },
    { text: '1단계는 지금부터 2028년까지 달 도달 안정화와 기반 시설 착수에 집중합니다.', start: 25.8, end: 36.4 },
    { text: '무인 착륙선과 로버를 먼저 보내 오래 머물 터전을 세웁니다.', start: 50.6, end: 61.5 },
  ],
  chapters: readerDoc.chapters.map((ch) => ({ title: ch.title, summary: ch.note || '', start: ch.start, end: ch.end })),
  quotes: [{ text: '이번에는 머물기 위해 돌아가니까요.', start: 58.1, end: 61.5 }],
}, { cues, duration: meta.duration, uiLang: 'ko' }).summary;
const summaryEn = validateAndBuildSummary({
  threeLines: [
    { text: 'NASA selects 6 commercial partners to build a moon base.', start: 5.4, end: 16.8 },
    { text: 'Phase 1 runs from now to 2028, focused on reliable access and infrastructure.', start: 25.8, end: 36.4 },
    { text: 'Robotic landers and rovers go first — going back to stay.', start: 50.6, end: 61.5 },
  ],
  chapters: readerDoc.chapters.map((ch) => ({ title: ch.title, summary: ch.note || '', start: ch.start, end: ch.end })),
  quotes: [{ text: 'because this time we are going back to stay.', start: 58.1, end: 61.5 }],
}, { cues, duration: meta.duration, uiLang: 'en' }).summary;

const demoAssets = path.join(outDir, 'demo-assets');
fs.mkdirSync(demoAssets, { recursive: true });
fs.writeFileSync(path.join(demoAssets, 'bundle.json'), JSON.stringify({
  project: {
    id: 'nasa-moon-base',
    title: meta.title,
    channel: meta.channel,
    source_url: 'https://www.youtube.com/watch?v=IwZVXmQdX1E',
    source_kind: 'video',
    duration: meta.duration,
    thumbnail_url: '/demo-assets/thumb.jpg',
    rights_type: 'licensed',
    attribution: meta.attribution || 'Video: NASA (public domain)',
    sub_source: 'youtube',
    status: 'completed',
    stage: 'done',
    pct: 100,
    done_count: cues.length,
    total_count: cues.length,
    eta_sec: 0,
    error_msg: '',
    has_local_video: 0,
    is_sample: true,
    study_progress_pct: 35,
    expressionCount: 2,
    export_16x9_status: 'idle',
    export_9x16_status: 'idle',
  },
  meta,
  cues,
  readerDoc,
  notes: [
    {
      id: 'demo_n1',
      cue_index: 11,
      start_sec: 25.78,
      end_sec: 29.02,
      highlight_color: 'yellow',
      memo: 'Phase 1 goal = reliable access.',
      phrase_src: 'getting to the moon reliably',
      phrase_dst: '달에 안정적으로 도달하는 것',
      source_text: 'Phase 1 is all about getting to the moon reliably.',
      target_text: '1단계의 핵심은 달에 안정적으로 가는 겁니다.',
    },
  ],
  summaryKo,
  summaryEn,
}, null, 2));

if (fs.existsSync(path.join(seedDir, 'thumb.jpg'))) {
  fs.copyFileSync(path.join(seedDir, 'thumb.jpg'), path.join(demoAssets, 'thumb.jpg'));
}

// Inject lightweight offline demo bootstrap before main module script
const indexPath = path.join(outDir, 'index.html');
const origHtml = fs.readFileSync(indexPath, 'utf8');
const demoScript = `<script>
window.__SUBDROP_DEMO__ = {
  _bundlePromise: null,
  async _load() {
    if (!this._bundlePromise) this._bundlePromise = fetch('/demo-assets/bundle.json').then(r => r.json());
    return this._bundlePromise;
  },
  async handle(url) {
    const b = await this._load();
    if (url.includes('/summary')) return { summary: url.includes('lang=en') ? b.summaryEn : b.summaryKo };
    if (url.includes('/library/search')) return { total: 1, page: 1, pageSize: 30, items: [b.project] };
    if (url.includes('/library/expressions')) return { items: b.notes.map(n => ({ ...n, project_id: b.project.id, project_title: b.project.title })) };
    if (url.includes('/ask')) return { answer: 'Static demo: install locally to run live Q&A with your AI provider.', citations: [], inTranscript: false };
    return { project: b.project, meta: b.meta, cues: b.cues, readerDoc: b.readerDoc, notes: b.notes };
  }
};
</script>`;
fs.writeFileSync(indexPath, origHtml.replace('</head>', `${demoScript}\n</head>`), 'utf8');
console.log('[subdrop] Built static public demo at dist-demo/');
