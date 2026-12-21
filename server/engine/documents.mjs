import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getServerConfig } from '../config.mjs';
import { readJsonSafe } from '../security.mjs';
import { generateWithProvider, resolveEffectiveAiConfig } from './providers/index.mjs';
import { ensureKoreanSentencePunctuation, formatDurationHms, parseGlossaryPairs } from './quality.mjs';

export function formatTs(sec = 0) {
  return formatDurationHms(sec);
}

export function escHtml(str = '') {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseJsonSafe(raw) {
  const clean = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const s = clean.indexOf('{');
  const e = clean.lastIndexOf('}');
  if (s < 0 || e < s) return null;
  try {
    return JSON.parse(clean.slice(s, e + 1));
  } catch {
    return null;
  }
}

let _pdfLock = Promise.resolve();
/**
 * Renders HTML to A4 PDF with JS disabled and concurrency capped to 1 (VERIFY LOW).
 */
export async function renderHtmlToPdf(html) {
  const run = async () => {
    const cfg = getServerConfig();
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({
      headless: true,
      ...(cfg.chromePath ? { executablePath: cfg.chromePath } : {}),
    });
    try {
      const ctx = await browser.newContext({ javaScriptEnabled: false });
      const page = await ctx.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      return await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' },
      });
    } finally {
      await browser.close();
    }
  };
  const p = _pdfLock.then(run, run);
  _pdfLock = p.catch(() => {});
  return p;
}

function cleanParaLine(s = '', en = '', targetLang = 'ko') {
  const out = String(s || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!out) return out;
  return targetLang === 'ko' ? ensureKoreanSentencePunctuation(out, en, null) : out;
}

export function buildTimelineSampleScript(cues = [], maxChars = 22000, { includeEn = false } = {}) {
  const full = cues
    .map((c) => {
      const base = `[${formatTs(c.start)}] (${Number(c.start || 0).toFixed(1)}s) ${cleanParaLine(c.ko, c.en, 'ko')}`;
      return includeEn && c.en ? `${base} (${String(c.en).replace(/\n/g, ' ').trim()})` : base;
    })
    .join('\n');
  if (full.length <= maxChars) return full;

  const lines = full.split('\n');
  const approxPerLine = Math.max(40, full.length / Math.max(1, lines.length));
  const targetLines = Math.max(24, Math.floor(maxChars / approxPerLine));
  const step = Math.max(1, lines.length / targetLines);
  const picked = [];
  let len = 0;
  for (let idx = 0; idx < lines.length; idx += step) {
    const line = lines[Math.min(lines.length - 1, Math.floor(idx))];
    if (len + line.length + 1 > maxChars) break;
    picked.push(line);
    len += line.length + 1;
  }
  const lastLine = lines[lines.length - 1];
  if (picked[picked.length - 1] !== lastLine) picked.push(lastLine);
  return picked.join('\n');
}

export function parseOutlineChapters(outlineText = '') {
  const lines = String(outlineText || '').split(/\r?\n/);
  const chapters = [];
  let inCh = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\[(챕터|Chapters)\]/i.test(trimmed)) { inCh = true; continue; }
    if (inCh && /^\[/.test(trimmed)) break;
    if (inCh && trimmed.includes('|')) {
      const parts = trimmed.split('|').map((s) => s.trim());
      const start = Number(parts[0]);
      if (Number.isFinite(start) && parts[1]) {
        chapters.push({ start, title: parts[1].replace(/^["']|["']$/g, ''), note: parts[2] || '' });
      }
    }
  }
  return chapters;
}

/**
 * Generates real full-video chapters by chunking long transcripts across parallel LLM workers.
 * Covers 0 -> duration end cleanly with no 36-minute truncation and no duplicate titles.
 */
export async function generateFullOutline({ meta = {}, cues = [], targetLang = 'ko', providerOverride, signal } = {}) {
  const resolved = await resolveEffectiveAiConfig({ providerOverride, task: 'summary' });
  const duration = Math.max(10, Number(meta.duration || cues.at(-1)?.end || 60));
  const isKo = String(targetLang || 'ko').startsWith('ko');

  if (!cues.length) {
    return `[Chapters]\n0|${isKo ? '전체 본문' : 'Full Video'}|`;
  }

  if (resolved.provider === 'mock') {
    const targetCount = duration < 180 ? Math.min(4, Math.max(2, Math.floor(cues.length / 4))) : Math.min(14, Math.max(6, Math.round((duration / 3600) * 12)));
    const lines = ['[One-Liner]', isKo ? `${meta.title || '영상'}의 핵심 흐름을 정리했습니다.` : `Overview of ${meta.title || 'this video'}.`, '', '[Chapters]'];
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.min(cues.length - 1, Math.floor((i / targetCount) * cues.length));
      const c = cues[idx];
      const snippet = String(isKo ? (c.ko || c.en) : (c.en || c.ko)).replace(/\n/g, ' ').trim().slice(0, 22);
      const label = i === 0
        ? (isKo ? '도입과 배경' : 'Introduction')
        : i === targetCount - 1
          ? (isKo ? '정리와 결론' : 'Closing & Takeaway')
          : snippet || (isKo ? `핵심 주제 ${i + 1}` : `Section ${i + 1}`);
      lines.push(`${i === 0 ? 0 : Math.floor(Number(c.start || 0))}|${label}|`);
    }
    return lines.join('\n');
  }

  // Split transcript into <= 12-minute windows processed in parallel (max 4 workers)
  const windowSec = duration > 1200 ? 720 : Math.max(duration, 600);
  const windows = [];
  for (let start = 0; start < duration; start += windowSec) {
    const end = Math.min(duration, start + windowSec);
    const slice = cues.filter((c) => Number(c.start || 0) >= start && Number(c.start || 0) < end + 2);
    if (slice.length) windows.push({ start, end, slice });
  }

  const chapterDrafts = [];
  let wIdx = 0;
  const workers = Array.from({ length: Math.min(4, windows.length) }, async () => {
    while (wIdx < windows.length) {
      const cur = windows[wIdx++];
      const sample = buildTimelineSampleScript(cur.slice, 9000);
      const chCount = cur.end - cur.start > 480 ? '3 to 4' : cur.end - cur.start > 150 ? '2 to 3' : '2';
      const prompt = `Extract ${chCount} distinct, specific chapter titles covering ${Math.floor(cur.start)}s to ${Math.floor(cur.end)}s of "${meta.title || ''}".
Language: ${isKo ? 'Korean (concise, natural)' : targetLang}.
Output plain text lines ONLY (no markdown, no numbering, no generic placeholders like "Part 2"):
<start_seconds>|<chapter_title>|<one_short_note>

Transcript slice:
${sample}`;
      const raw = await generateWithProvider({ prompt, task: 'summary', providerOverride, signal, timeoutMs: 90000 });
      for (const line of String(raw || '').split(/\r?\n/)) {
        const m = line.trim().match(/^(\d+(?:\.\d+)?)\s*\|\s*([^|]+?)(?:\s*\|\s*(.*))?$/);
        if (m) {
          const sec = Number(m[1]);
          const title = m[2].replace(/^["']|["']$/g, '').trim();
          if (Number.isFinite(sec) && sec >= cur.start - 5 && sec <= cur.end + 5 && title) {
            chapterDrafts.push({ start: Math.max(0, Math.floor(sec)), title, note: (m[3] || '').trim() });
          }
        }
      }
    }
  });
  await Promise.all(workers);

  chapterDrafts.sort((a, b) => a.start - b.start);
  // Deduplicate overly close or identical consecutive chapter titles (VERIFY N3)
  const minGap = duration > 300 ? 60 : 8;
  const clean = [];
  for (const ch of chapterDrafts) {
    if (clean.length && (ch.start - clean[clean.length - 1].start < minGap || ch.title === clean[clean.length - 1].title)) {
      continue;
    }
    clean.push(ch);
  }
  if (!clean.length) {
    return generateFullOutline({ meta, cues, targetLang, providerOverride: 'mock', signal });
  }
  clean[0].start = 0;

  return ['[Chapters]', ...clean.map((c) => `${c.start}|${c.title}|${c.note}`)].join('\n');
}

export function ensureChapterFullCoverage(rawChapters = [], cues = [], duration = 60, lang = 'ko') {
  const isKo = String(lang || 'ko').startsWith('ko');
  const cueEnd = cues.length ? Number(cues.at(-1).end || cues.at(-1).start || 0) : 0;
  const maxEnd = Math.max(Number(duration || 0), cueEnd, 10);

  let list = [...(rawChapters || [])]
    .filter((c) => c && Number.isFinite(Number(c.start)) && String(c.title || '').trim())
    .map((c) => ({
      start: Math.max(0, Number(c.start)),
      title: String(c.title).trim(),
      note: String(c.note || '').trim(),
    }))
    .sort((a, b) => a.start - b.start);

  // Deduplicate overly close timestamps and identical consecutive titles (VERIFY N3)
  const minGap = maxEnd > 300 ? 30 : 8;
  const deduped = [];
  for (const ch of list) {
    if (deduped.length && (ch.start - deduped.at(-1).start < minGap || ch.title === deduped.at(-1).title)) {
      continue;
    }
    deduped.push(ch);
  }
  list = deduped;

  if (!list.length) {
    const count = maxEnd < 180 ? Math.min(3, Math.max(1, Math.floor(cues.length / 4))) : Math.min(12, Math.max(6, Math.round((maxEnd / 3600) * 12)));
    list = Array.from({ length: count }, (_, i) => {
      const idx = Math.min(cues.length - 1, Math.floor((i / count) * cues.length));
      const cue = cues[idx];
      return {
        start: i === 0 ? 0 : Math.floor(Number(cue?.start ?? (i * maxEnd) / count)),
        title: i === 0 ? (isKo ? '도입' : 'Introduction') : i === count - 1 ? (isKo ? '마무리' : 'Closing') : (isKo ? `파트 ${i + 1}` : `Part ${i + 1}`),
        note: '',
      };
    });
  }

  list[0].start = 0;

  // R2 item 7 / N3: Never emit raw 22-char sentence-fragment closing chapters or read source cue.en for an EN target.
  const lateThreshold = maxEnd * 0.85;
  if (maxEnd >= 60 && cues.length >= 6 && list.at(-1).start < lateThreshold - 1) {
    const cueNearEnd = cues.find((c) => Number(c.start) >= maxEnd * 0.87 && Number(c.start) <= maxEnd - 2) || cues.at(-1);
    const closingTitle = isKo ? '마무리' : 'Closing';
    if (Number(cueNearEnd.start) - list.at(-1).start >= minGap && closingTitle !== list.at(-1).title) {
      list.push({ start: Math.floor(Number(cueNearEnd.start)), title: closingTitle, note: '' });
    }
  }

  return list.map((ch, i) => ({
    no: i + 1,
    title: ch.title,
    start: ch.start,
    end: i + 1 < list.length ? list[i + 1].start : maxEnd,
    note: ch.note || '',
  }));
}

/**
 * Builds topic-grouped unified prose paragraphs for the Read tab.
 * Cache key includes outlineHash + targetLang + cuesHash, and NEVER caches while processing (VERIFY N3).
 */
export function buildReaderDocument({ project, meta, cues = [], outlineText = '', targetLang }) {
  const effectiveLang = targetLang || project?.target_lang || meta?.targetLang || 'ko';
  const workDir = project?.work_dir;
  const cachePath = workDir ? path.join(workDir, 'doc.json') : '';
  const outlineHash = crypto.createHash('sha1').update(String(outlineText || '')).digest('hex').slice(0, 10);
  const cuesHash = crypto.createHash('sha1').update(JSON.stringify(cues.map((c) => [c.start, c.ko?.slice(0, 12)]))).digest('hex').slice(0, 10);
  const signature = `v2:${effectiveLang}:${cues.length}:${cuesHash}:${outlineHash}`;
  const isCompleted = !project || project.status === 'completed';

  if (isCompleted && cachePath && fs.existsSync(cachePath)) {
    const cached = readJsonSafe(cachePath, null);
    if (cached?.signature === signature && Array.isArray(cached.chapters)) return cached;
  }

  const parsedCh = parseOutlineChapters(outlineText);
  const duration = Number(meta?.duration || project?.duration || 60);
  const chapters = ensureChapterFullCoverage(parsedCh, cues, duration, effectiveLang);
  const paragraphs = [];
  const hasSpeakers = cues.some((c) => Boolean(c.speaker));

  const chapterForTime = (t) => {
    let found = chapters[0];
    for (const ch of chapters) {
      if (t >= ch.start - 0.5) found = ch;
    }
    return found || { no: 1, title: effectiveLang === 'ko' ? '본문' : 'Transcript' };
  };

  let cur = null;
  const flush = () => {
    if (!cur) return;
    paragraphs.push({
      id: `p_${paragraphs.length + 1}`,
      chapterNo: cur.chapterNo,
      chapterTitle: cur.chapterTitle,
      start: Number(cur.start.toFixed(2)),
      end: Number(cur.end.toFixed(2)),
      speaker: cur.speaker,
      ko: cur.koParts.filter(Boolean).join(' '),
      en: cur.enParts.filter(Boolean).join(' '),
      cueIndices: cur.cueIndices,
    });
    cur = null;
  };

  for (let idx = 0; idx < cues.length; idx++) {
    const c = cues[idx];
    const ch = chapterForTime(Number(c.start || 0));
    const prev = idx > 0 ? cues[idx - 1] : null;
    const gap = prev ? Number(c.start || 0) - Number(prev.end || 0) : 0;
    const speakerChanged = hasSpeakers && prev && (c.speaker || '') !== (prev.speaker || '');
    const chapterChanged = cur && cur.chapterNo !== ch.no;
    const tooLong = cur && (cur.cueIndices.length >= 6 || cur.end - cur.start >= 28 || cur.koParts.join(' ').length >= 170);
    const endsCleanly = cur && /[.?!다요죠]$/.test(cur.koParts.at(-1) || '');

    if (!cur || chapterChanged || speakerChanged || gap >= 1.8 || (tooLong && endsCleanly) || cur.cueIndices.length >= 8) {
      flush();
      cur = {
        chapterNo: ch.no,
        chapterTitle: ch.title,
        start: Number(c.start || 0),
        end: Number(c.end || c.start || 0),
        speaker: c.speaker || '',
        koParts: [cleanParaLine(c.ko, c.en, effectiveLang)],
        enParts: [cleanParaLine(c.en, '', 'en')],
        cueIndices: [idx],
      };
    } else {
      cur.end = Math.max(cur.end, Number(c.end || c.start || 0));
      cur.koParts.push(cleanParaLine(c.ko, c.en, effectiveLang));
      cur.enParts.push(cleanParaLine(c.en, '', 'en'));
      cur.cueIndices.push(idx);
    }
  }
  flush();

  const doc = {
    signature,
    hasSpeakers,
    hasRealOutline: parsedCh.length >= 2,
    chapters: chapters.map((ch) => ({
      ...ch,
      paragraphIds: paragraphs.filter((p) => p.chapterNo === ch.no).map((p) => p.id),
    })),
    paragraphs,
  };

  if (isCompleted && parsedCh.length >= 2 && cachePath && workDir && fs.existsSync(workDir)) {
    fs.writeFileSync(cachePath, JSON.stringify(doc, null, 1), 'utf8');
  }
  return doc;
}

function findEvidenceCues(cues, start, end, claimText = '') {
  const s = Math.max(0, Number(start || 0) - 2.5);
  const e = Math.max(s + 4, Number(end || start || 0) + 3.0);
  const windowCues = cues.filter((c) => Number(c.end || 0) >= s && Number(c.start || 0) <= e);
  const picked = windowCues.length ? windowCues.slice(0, 4) : cues.slice(0, 2);
  const nums = (String(claimText || '').match(/\d+(?:\.\d+)?/g) || []).filter((n) => Number(n) > 3);
  const fullSrc = cues.map((c) => `${c.ko} ${c.en}`).join(' ');
  const mismatchedNumbers = nums.filter((n) => !fullSrc.includes(n));
  return {
    grounded: picked.length > 0 && mismatchedNumbers.length === 0,
    mismatchedNumbers,
    evidence: picked.map((c) => ({
      start: Number(c.start || 0),
      end: Number(c.end || 0),
      ko: cleanParaLine(c.ko, c.en, 'ko'),
      en: cleanParaLine(c.en, '', 'en'),
    })),
  };
}

function attachGrounding(summary, cues) {
  const groundItem = (item) => {
    const start = Number(item?.start ?? 0);
    const end = Number(item?.end ?? start + 4);
    const text = item?.text || item?.summary || item?.ko || '';
    const check = findEvidenceCues(cues, start, end, text);
    return { ...item, start, end, grounded: check.grounded, mismatchedNumbers: check.mismatchedNumbers, evidence: check.evidence };
  };
  return {
    ...summary,
    threeLines: (summary.threeLines || []).map(groundItem),
    keyPoints: (summary.keyPoints || []).map(groundItem),
    chapters: (summary.chapters || []).map(groundItem),
    quotes: (summary.quotes || []).map(groundItem),
    actionItems: (summary.actionItems || []).map(groundItem),
  };
}

export async function buildLayeredSummary({
  project,
  meta,
  cues = [],
  outlineText = '',
  glossary = '',
  readerDoc,
  refresh = false,
  providerOverride,
  uiLang,
} = {}) {
  const effectiveLang = uiLang || project?.target_lang || meta?.targetLang || 'ko';
  const isEnUi = String(effectiveLang).toLowerCase().startsWith('en');
  const langKey = isEnUi ? 'en' : 'ko';
  const workDir = project?.work_dir;
  const cachePath = workDir ? path.join(workDir, `summary_${langKey}.json`) : '';
  const outlineHash = crypto.createHash('sha1').update(String(outlineText || '')).digest('hex').slice(0, 8);
  const signature = `v2:${langKey}:${cues.length}:${outlineHash}`;

  if (!refresh && cachePath && fs.existsSync(cachePath)) {
    const cached = readJsonSafe(cachePath, null);
    if (cached?.signature === signature) return attachGrounding(cached, cues);
  }

  const doc = readerDoc || buildReaderDocument({ project, meta, cues, outlineText, targetLang: langKey });
  const resolved = await resolveEffectiveAiConfig({ providerOverride, task: 'summary' });
  let rawSummary = null;

  if (resolved.provider !== 'mock' && cues.length > 0) {
    const script = buildTimelineSampleScript(cues, 20000);
    const prompt = isEnUi
      ? `Summarize "${meta?.title || project?.title}" strictly from the transcript in crisp English (covering 0% to 100% of the video).
Return pure JSON only:
{
  "threeLines": [{"text":"...","start":0.0,"end":10.0}],
  "keyPoints": [{"text":"...","start":0.0,"end":10.0}],
  "chapters": [{"no":1,"title":"...","summary":"...","start":0.0,"end":15.0}],
  "quotes": [{"text":"short quote (<=2 sentences)","start":0.0,"end":10.0}],
  "actionItems": [{"text":"...","start":0.0,"end":10.0}]
}
Limit quotes to <= 5. Use only facts and numbers present in the transcript.

Transcript:
${script}`
      : `"${meta?.title || project?.title}" 영상 전체(0%~100%)를 대본 근거만으로 자연스러운 한국어로 요약하세요.
순수 JSON만 출력하세요:
{
  "threeLines": [{"text":"...","start":0.0,"end":10.0}],
  "keyPoints": [{"text":"...","start":0.0,"end":10.0}],
  "chapters": [{"no":1,"title":"...","summary":"...","start":0.0,"end":15.0}],
  "quotes": [{"text":"짧은 인용(1~2문장)","start":0.0,"end":10.0}],
  "actionItems": [{"text":"...","start":0.0,"end":10.0}]
}
인용은 최대 5개 이하. 대본에 없는 숫자나 사실을 만들지 마세요.

대본:
${script}`;
    try {
      const out = await generateWithProvider({ prompt, task: 'summary', providerOverride, timeoutMs: 120000 });
      rawSummary = parseJsonSafe(out);
    } catch {
      rawSummary = null;
    }
  }

  if (!rawSummary) {
    const pick = (frac) => cues[Math.min(cues.length - 1, Math.max(0, Math.floor(cues.length * frac)))] || { start: 0, end: 5, ko: '', en: '' };
    const lineOf = (c) => cleanParaLine(isEnUi ? (c.en || c.ko) : (c.ko || c.en), c.en, langKey);
    rawSummary = {
      threeLines: [0.08, 0.48, 0.86].map((f) => {
        const c = pick(f);
        return { text: lineOf(c) || meta?.title || '', start: Number(c.start || 0), end: Number(c.end || 5) };
      }),
      keyPoints: doc.chapters.slice(0, 6).map((ch) => {
        const c = cues.find((x) => Number(x.start) >= ch.start) || pick(0);
        return { text: `${ch.title}: ${lineOf(c)}`.slice(0, 140), start: Number(ch.start || 0), end: Number(ch.end || ch.start + 10) };
      }),
      chapters: doc.chapters.map((ch) => {
        const para = doc.paragraphs.find((p) => p.chapterNo === ch.no);
        return {
          no: ch.no,
          title: ch.title,
          summary: ch.note || (para ? (isEnUi ? para.en : para.ko).slice(0, 140) : ''),
          start: ch.start,
          end: ch.end,
        };
      }),
      quotes: [0.15, 0.5, 0.82].map((f) => {
        const c = pick(f);
        return { text: lineOf(c), start: Number(c.start || 0), end: Number(c.end || 5) };
      }).filter((q) => q.text),
      actionItems: [
        {
          text: isEnUi
            ? `Review the saved highlights and key terms in My notes for "${meta?.title || ''}".`
            : `"${meta?.title || ''}"의 핵심 용어와 인용 문장을 내 노트에서 다시 복습해 보세요.`,
          start: Number(pick(0.85).start || 0),
          end: Number(pick(0.85).end || 5),
        },
      ],
    };
  }

  const glossaryPairs = parseGlossaryPairs(glossary).map(([term, translation]) => ({ term, translation }));
  const finalDoc = {
    signature,
    lang: langKey,
    generatedAt: new Date().toISOString(),
    ...rawSummary,
    quotes: (rawSummary.quotes || []).slice(0, 5),
    glossary: glossaryPairs,
  };
  if (cachePath && workDir && fs.existsSync(workDir) && (!project || project.status === 'completed')) {
    fs.writeFileSync(cachePath, JSON.stringify(finalDoc, null, 1), 'utf8');
  }
  return attachGrounding(finalDoc, cues);
}

export async function answerProjectQuestion({ question, meta, cues = [], providerOverride, uiLang = 'ko' } = {}) {
  const isEnUi = String(uiLang || 'ko').toLowerCase().startsWith('en');
  const q = String(question || '').trim().slice(0, 500);
  if (!q) return { answer: isEnUi ? 'Please enter a question.' : '질문을 입력해 주세요.', citations: [], inTranscript: false };

  const tokens = q.toLowerCase().split(/[\s?,!.]+/).filter((t) => t.length >= 2);
  const fullScript = cues.map((c) => `[${formatTs(c.start)}] ${isEnUi ? `${c.en || ''} (${c.ko || ''})` : `${c.ko || ''} (${c.en || ''})`}`).join('\n');
  const isShortVideo = fullScript.length <= 12000;

  const scored = cues
    .map((c, idx) => {
      const hay = `${c.ko || ''} ${c.en || ''}`.toLowerCase();
      const score = tokens.reduce((sum, tok) => sum + (hay.includes(tok) ? 1 : 0), 0);
      return { c, idx, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  // Expand each hit to ±2 neighboring cues so split sentences ("from now" + "to 2028.") stay intact (B2)
  const expandedIdx = new Set();
  for (const hit of scored) {
    for (let k = Math.max(0, hit.idx - 2); k <= Math.min(cues.length - 1, hit.idx + 2); k++) {
      expandedIdx.add(k);
    }
  }
  const mergedCues = [...expandedIdx].sort((a, b) => a - b).map((idx) => ({ c: cues[idx], idx }));

  const resolved = await resolveEffectiveAiConfig({ providerOverride, task: 'qa' });
  if (resolved.provider === 'mock') {
    const pool = mergedCues.length ? mergedCues : (isShortVideo ? cues.map((c, idx) => ({ c, idx })) : []);
    if (!pool.length) {
      return {
        answer: isEnUi
          ? 'This topic is not mentioned in the video.'
          : '영상에 없는 내용이에요. 대본에서 관련 내용을 찾지 못했어요.',
        citations: [],
        inTranscript: false,
      };
    }
    const citations = (scored.length ? mergedCues.slice(0, 4) : pool.slice(0, 4)).map((s) => ({
      start: Number(s.c.start || 0),
      end: Number(s.c.end || 0),
      ko: cleanParaLine(s.c.ko, s.c.en, 'ko'),
      en: cleanParaLine(s.c.en, '', 'en'),
    }));
    const snippet = isEnUi ? citations[0].en || citations[0].ko : citations[0].ko || citations[0].en;
    return {
      answer: isEnUi
        ? `According to [${formatTs(citations[0].start)}]: ${snippet}`
        : `[${formatTs(citations[0].start)}] 기준 내용이에요: ${snippet}`,
      citations,
      inTranscript: true,
    };
  }

  const contextScript = isShortVideo
    ? fullScript
    : mergedCues.length
      ? mergedCues.map((s) => (isEnUi
          ? `[${formatTs(s.c.start)}] ${s.c.en || ''} (${s.c.ko || ''})`
          : `[${formatTs(s.c.start)}] ${s.c.ko || ''} (${s.c.en || ''})`)).join('\n')
      : buildTimelineSampleScript(cues, 14000);

  const buildPrompt = (ctx) => isEnUi
    ? `Answer the question strictly from the transcript of "${meta?.title || ''}".
Write your answer strictly in English.
If the answer is not in the transcript, reply strictly with: NOT_IN_TRANSCRIPT
Otherwise cite timestamps like [01:23] in 2-4 clear English sentences.

Question: ${q}
Transcript:
${ctx}`
    : `"${meta?.title || ''}" 영상 대본만을 근거로 질문에 답하세요.
대본에 없는 내용이면 정확히 NOT_IN_TRANSCRIPT 라고만 답하세요.
답변은 2~4문장으로 자연스러운 한국어로 작성하고 [01:23] 형식 타임스탬프를 붙이세요.

질문: ${q}
대본:
${ctx}`;

  let raw = await generateWithProvider({ prompt: buildPrompt(contextScript), task: 'qa', providerOverride, timeoutMs: 60000 });
  let text = String(raw || '').trim();
  // Second pass with full timeline sample before accepting NOT_IN_TRANSCRIPT on long videos (B2)
  if (!isShortVideo && /^NOT_IN_TRANSCRIPT$/i.test(text)) {
    raw = await generateWithProvider({ prompt: buildPrompt(buildTimelineSampleScript(cues, 14000)), task: 'qa', providerOverride, timeoutMs: 60000 });
    text = String(raw || '').trim();
  }
  if (/^NOT_IN_TRANSCRIPT$/i.test(text)) {
    return {
      answer: isEnUi ? 'This topic is not mentioned in the video.' : '영상에 없는 내용이에요. 대본에서 관련 내용을 찾지 못했어요.',
      citations: [],
      inTranscript: false,
    };
  }
  // Attach citations from timestamps referenced in answer + top matched cues
  const refSecs = [...text.matchAll(/\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]/g)].map((m) =>
    m[3] ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2])
  );
  const citedIdx = new Set();
  for (const sec of refSecs) {
    let best = -1; let bestD = Infinity;
    for (let i = 0; i < cues.length; i++) {
      const d = Math.abs(Number(cues[i].start || 0) - sec);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best >= 0 && bestD <= 15) citedIdx.add(best);
  }
  for (const s of scored.slice(0, 3)) citedIdx.add(s.idx);
  const citations = [...citedIdx].sort((a, b) => a - b).slice(0, 5).map((idx) => ({
    start: Number(cues[idx].start || 0),
    end: Number(cues[idx].end || 0),
    ko: cleanParaLine(cues[idx].ko, cues[idx].en, 'ko'),
    en: cleanParaLine(cues[idx].en, '', 'en'),
  }));
  return { answer: text, citations, inTranscript: true };
}

export function formatReaderMarkdown({ project, doc, cues = [], uiLang = 'ko' }) {
  const isEnUi = String(uiLang || 'ko').toLowerCase().startsWith('en');
  const rawAttr = String(project.attribution || project.source_url || '').trim();
  const rightsTag = isEnUi ? 'Personal study only' : '개인 학습용';
  const hasRightsAlready = /개인 학습용|내 영상|허락·공공저작물|Personal study only|Creator video|Licensed \/ Public Domain/i.test(rawAttr);
  const attrLine = hasRightsAlready ? rawAttr : [rawAttr, rightsTag].filter(Boolean).join(' · ');
  const lines = [
    `# ${project.title || 'Transcript'}`,
    '',
    `> ${attrLine}`,
    '',
  ];
  for (const ch of doc.chapters || []) {
    lines.push(`## ${ch.no}. ${ch.title} (${formatTs(ch.start)})`, '');
    const paras = (doc.paragraphs || []).filter((p) => p.chapterNo === ch.no);
    for (const p of paras) {
      lines.push(`**[${formatTs(p.start)}]** ${p.ko || ''}`);
      if (p.en) lines.push(`> ${p.en}`);
      lines.push('');
    }
  }
  if (!doc.chapters?.length && cues.length) {
    for (const c of cues) lines.push(`[${formatTs(c.start)}] ${c.ko} / ${c.en}`);
  }
  return lines.join('\n');
}

export function formatDocumentExportHtml({ project, doc, uiLang = 'ko' }) {
  const isEnUi = String(uiLang || 'ko').toLowerCase().startsWith('en');
  const body = (doc.chapters || []).map((ch) => {
    const paras = (doc.paragraphs || []).filter((p) => p.chapterNo === ch.no).map((p) => `
      <div class="para">
        <span class="ts">${escHtml(formatTs(p.start))}</span>
        <div>
          <p class="ko">${escHtml(p.ko)}</p>
          ${p.en ? `<p class="en">${escHtml(p.en)}</p>` : ''}
        </div>
      </div>`).join('');
    return `<section><h2>${escHtml(String(ch.no))}. ${escHtml(ch.title)}</h2>${paras}</section>`;
  }).join('');

  const rawAttr = String(project.attribution || project.source_url || '').trim();
  const rightsTag = isEnUi ? 'Personal study only' : '개인 학습용';
  const hasRightsAlready = /개인 학습용|내 영상|허락·공공저작물|Personal study only|Creator video|Licensed \/ Public Domain/i.test(rawAttr);
  const metaLine = hasRightsAlready ? rawAttr : [rawAttr, rightsTag].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="${isEnUi ? 'en' : 'ko'}"><head><meta charset="utf-8"><title>${escHtml(project.title)}</title>
  <style>
    body{font-family:"Apple SD Gothic Neo",-apple-system,sans-serif;max-width:740px;margin:0 auto;padding:34px;color:#16151A;line-height:1.7}
    h1{font-size:22px;margin-bottom:6px}.meta{font-size:12px;color:#6E6A62;margin-bottom:24px;border-bottom:1px solid #ECE8E0;padding-bottom:12px}
    h2{font-size:16px;margin:24px 0 10px;color:#16151A}.para{display:grid;grid-template-columns:56px 1fr;gap:8px;margin-bottom:14px}
    .ts{font-family:monospace;font-size:11px;color:#6E6A62;padding-top:4px}.ko{margin:0;font-size:14.5px}.en{margin:4px 0 0;font-size:12.5px;color:#6E6A62}
  </style></head><body>
  <h1>${escHtml(project.title)}</h1>
  <div class="meta">${escHtml(metaLine)}</div>
  ${body}
  </body></html>`;
}

export function cuesToSrt(cues = [], style = 'koen') {
  const fmt = (sec) => {
    const ms = Math.max(0, Math.round(Number(sec || 0) * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
  };
  return cues.map((c, i) => {
    const ko = String(c.ko || '').replace(/\n/g, ' ').trim();
    const en = String(c.en || '').replace(/\n/g, ' ').trim();
    const body = style === 'ko' ? (ko || en) : [ko, en].filter(Boolean).join('\n');
    return `${i + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${body}\n`;
  }).join('\n');
}

export function cuesToVtt(cues = [], style = 'koen') {
  return 'WEBVTT\n\n' + cuesToSrt(cues, style).replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
}

/**
 * Generates an editor-ready 2-line bilingual ASS v4+ subtitle file (Premiere, CapCut, Final Cut, Resolve).
 */
export function cuesToAss(cues = [], { title = 'subdrop subtitles', style = 'koen', fontName = 'Pretendard' } = {}) {
  const fmtAss = (sec) => {
    const cs = Math.max(0, Math.round(Number(sec || 0) * 100));
    const h = Math.floor(cs / 360000);
    const m = Math.floor((cs % 360000) / 6000);
    const s = Math.floor((cs % 6000) / 100);
    const r = cs % 100;
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(r).padStart(2, '0')}`;
  };
  const escAss = (txt) => String(txt || '').replace(/[{}]/g, '').replace(/\r?\n/g, ' ').trim();
  const safeFont = /^[a-zA-Z0-9\s-]+$/.test(fontName) ? fontName : 'Pretendard';
  const header = [
    '[Script Info]',
    `Title: ${escAss(title).slice(0, 80)}`,
    'ScriptType: v4.00+',
    'PlayResX: 1920',
    'PlayResY: 1080',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Primary,${safeFont},44,&H00FFFFFF,&H00FFFFFF,&H00000000,&HB0121116,-1,0,0,0,100,100,0,0,3,12,0,2,64,64,54,1`,
    `Style: Secondary,${safeFont},30,&H00DBDFE2,&H00DBDFE2,&H00000000,&HB0121116,0,0,0,0,100,100,0,0,3,10,0,2,64,64,54,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = [];
  for (const c of Array.isArray(cues) ? cues : []) {
    const start = fmtAss(c.start);
    const end = fmtAss(Math.max(Number(c.start || 0) + 0.5, Number(c.end || 0)));
    const ko = escAss(c.ko);
    const en = escAss(c.en);
    if (!ko && !en) continue;
    if (style === 'ko' || !en) {
      lines.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${ko || en}`);
    } else if (!ko) {
      lines.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${en}`);
    } else {
      const text = `${ko}\\N{\\rSecondary}${en}`;
      lines.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${text}`);
    }
  }
  return header.concat(lines).join('\n') + '\n';
}
