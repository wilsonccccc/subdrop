import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getServerConfig } from '../config.mjs';
import { readJsonSafe } from '../security.mjs';
import { ensureKoreanSentencePunctuation, formatDurationHms } from './quality.mjs';
import { flattenCueLines, getCueSourceText, getCueTargetText, isEnLang, isKoLang, isRtlLang, normalizeBcp47 } from './validate.mjs';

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

function cleanParaLine(s = '', src = '', targetLang = 'ko') {
  const out = flattenCueLines(s);
  if (!out) return out;
  return isKoLang(targetLang) ? ensureKoreanSentencePunctuation(out, src, null) : out;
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
 * Builds topic-grouped unified prose paragraphs for the Read tab (100% deterministic).
 * Cache key includes outlineHash + targetLang + cuesHash, and never caches while processing (VERIFY N3).
 */
export function buildReaderDocument({ project, meta, cues = [], outlineText = '', targetLang }) {
  const effectiveLang = normalizeBcp47(targetLang || project?.target_lang || meta?.targetLang || 'ko', 'ko');
  const workDir = project?.work_dir;
  const cachePath = workDir ? path.join(workDir, 'doc.json') : '';
  const outlineHash = crypto.createHash('sha1').update(String(outlineText || '')).digest('hex').slice(0, 10);
  const cuesHash = crypto.createHash('sha1').update(JSON.stringify(cues.map((c) => [c.start, (getCueTargetText(c, effectiveLang) || getCueSourceText(c)).slice(0, 16)]))).digest('hex').slice(0, 10);
  const signature = `v4:${effectiveLang}:${cues.length}:${cuesHash}:${outlineHash}`;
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
      source: cur.srcParts.filter(Boolean).join(' '),
      target: cur.dstParts.filter(Boolean).join(' '),
      targetLang: effectiveLang,
      rtl: isRtlLang(effectiveLang),
      ko: isKoLang(effectiveLang) ? cur.dstParts.filter(Boolean).join(' ') : '',
      en: cur.srcParts.filter(Boolean).join(' '),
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
    const srcText = getCueSourceText(c);
    const dstText = getCueTargetText(c, effectiveLang);
    const tooLong = cur && (cur.cueIndices.length >= 6 || cur.end - cur.start >= 28 || (cur.dstParts.join(' ') || cur.srcParts.join(' ')).length >= 170);
    const endsCleanly = cur && /[.?!。？！؟다요죠]$/.test(cur.dstParts.at(-1) || cur.srcParts.at(-1) || '');

    if (!cur || chapterChanged || speakerChanged || gap >= 1.8 || (tooLong && endsCleanly) || cur.cueIndices.length >= 8) {
      flush();
      cur = {
        chapterNo: ch.no,
        chapterTitle: ch.title,
        start: Number(c.start || 0),
        end: Number(c.end || c.start || 0),
        speaker: c.speaker || '',
        dstParts: dstText ? [cleanParaLine(dstText, srcText, effectiveLang)] : [],
        srcParts: srcText ? [cleanParaLine(srcText, '', 'en')] : [],
        cueIndices: [idx],
      };
    } else {
      cur.end = Math.max(cur.end, Number(c.end || c.start || 0));
      if (dstText) cur.dstParts.push(cleanParaLine(dstText, srcText, effectiveLang));
      if (srcText) cur.srcParts.push(cleanParaLine(srcText, '', 'en'));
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

function findEvidenceCues(cues, start, end, claimText = '', targetLang = 'ko') {
  const s = Math.max(0, Number(start || 0) - 2.5);
  const e = Math.max(s + 4, Number(end || start || 0) + 3.0);
  const windowCues = cues.filter((c) => Number(c.end || 0) >= s && Number(c.start || 0) <= e);
  const picked = windowCues.length ? windowCues.slice(0, 4) : cues.slice(0, 2);
  const nums = (String(claimText || '').match(/\d+(?:\.\d+)?/g) || []).filter((n) => Number(n) > 3);
  const fullSrc = cues.map((c) => `${getCueTargetText(c, targetLang)} ${getCueSourceText(c)}`).join(' ');
  const mismatchedNumbers = nums.filter((n) => !fullSrc.includes(n));
  return {
    grounded: picked.length > 0 && mismatchedNumbers.length === 0,
    mismatchedNumbers,
    evidence: picked.map((c) => ({
      start: Number(c.start || 0),
      end: Number(c.end || 0),
      target: cleanParaLine(getCueTargetText(c, targetLang), getCueSourceText(c), targetLang),
      source: cleanParaLine(getCueSourceText(c), '', 'en'),
      ko: cleanParaLine(c.ko, c.en, 'ko'),
      en: cleanParaLine(getCueSourceText(c), '', 'en'),
    })),
  };
}

export function attachGrounding(summary, cues = [], targetLang = '') {
  const effLang = normalizeBcp47(targetLang || summary?.lang || 'ko', 'ko');
  const groundItem = (item) => {
    const start = Number(item?.start ?? 0);
    const end = Number(item?.end ?? start + 4);
    const text = item?.text || item?.summary || item?.ko || '';
    const check = findEvidenceCues(cues, start, end, text, effLang);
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

/**
 * Reads a summary previously saved by the user's Claude (via save_summary MCP tool or seed).
 * Never calls any LLM inside subdrop (R9 kordoc model).
 */
export function readSavedSummary({ project, cues = [], uiLang } = {}) {
  const workDir = project?.work_dir;
  if (!workDir) return null;
  const candidates = [];
  const pushLang = (l) => {
    const norm = normalizeBcp47(l, '');
    if (norm && !candidates.includes(norm)) candidates.push(norm);
  };
  if (uiLang) pushLang(uiLang);
  if (project?.target_lang) pushLang(project.target_lang);
  pushLang('en');
  pushLang('ko');
  const chosen = candidates
    .map((l) => path.join(workDir, `summary_${l}.json`))
    .find((p) => fs.existsSync(p));
  if (!chosen) return null;
  const saved = readJsonSafe(chosen, null);
  if (!saved || !Array.isArray(saved.threeLines) || !saved.threeLines.length) return null;
  return attachGrounding(saved, cues, saved.lang || project?.target_lang || uiLang || 'ko');
}

export function formatReaderMarkdown({ project, doc, cues = [], uiLang = 'ko' }) {
  const isKoUi = isKoLang(uiLang);
  const targetLang = normalizeBcp47(project?.target_lang || uiLang || 'ko', 'ko');
  const rawAttr = String(project.attribution || project.source_url || '').trim();
  const rightsTag = isKoUi ? '개인 학습용' : 'Personal study only';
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
      const dst = p.target || p.ko || '';
      const src = p.source || p.en || '';
      const main = dst || src || '';
      lines.push(`**[${formatTs(p.start)}]** ${main}`);
      if (dst && src) lines.push(`> ${src}`);
      lines.push('');
    }
  }
  if (!doc.chapters?.length && cues.length) {
    for (const c of cues) lines.push(`[${formatTs(c.start)}] ${getCueTargetText(c, targetLang)} / ${getCueSourceText(c)}`);
  }
  return lines.join('\n');
}

export function formatDocumentExportHtml({ project, doc, uiLang = 'ko' }) {
  const isKoUi = isKoLang(uiLang);
  const targetLang = normalizeBcp47(project?.target_lang || uiLang || 'ko', 'ko');
  const rtl = isRtlLang(targetLang);
  const body = (doc.chapters || []).map((ch) => {
    const paras = (doc.paragraphs || []).filter((p) => p.chapterNo === ch.no).map((p) => {
      const dst = p.target || p.ko || '';
      const src = p.source || p.en || '';
      return `
      <div class="para">
        <span class="ts">${escHtml(formatTs(p.start))}</span>
        <div>
          <p class="ko"${rtl && dst ? ' dir="rtl"' : ''}>${escHtml(dst || src)}</p>
          ${dst && src ? `<p class="en">${escHtml(src)}</p>` : ''}
        </div>
      </div>`;
    }).join('');
    return `<section><h2>${escHtml(String(ch.no))}. ${escHtml(ch.title)}</h2>${paras}</section>`;
  }).join('');

  const rawAttr = String(project.attribution || project.source_url || '').trim();
  const rightsTag = isKoUi ? '개인 학습용' : 'Personal study only';
  const hasRightsAlready = /개인 학습용|내 영상|허락·공공저작물|Personal study only|Creator video|Licensed \/ Public Domain/i.test(rawAttr);
  const metaLine = hasRightsAlready ? rawAttr : [rawAttr, rightsTag].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="${escHtml(targetLang)}"><head><meta charset="utf-8"><title>${escHtml(project.title)}</title>
  <style>
    body{font-family:"Apple SD Gothic Neo","Hiragino Sans",-apple-system,sans-serif;max-width:740px;margin:0 auto;padding:34px;color:#16151A;line-height:1.7}
    h1{font-size:22px;margin-bottom:6px}.meta{font-size:12px;color:#6E6A62;margin-bottom:24px;border-bottom:1px solid #ECE8E0;padding-bottom:12px}
    h2{font-size:16px;margin:24px 0 10px;color:#16151A}.para{display:grid;grid-template-columns:56px 1fr;gap:8px;margin-bottom:14px}
    .ts{font-family:monospace;font-size:11px;color:#6E6A62;padding-top:4px}.ko{margin:0;font-size:14.5px}.en{margin:4px 0 0;font-size:12.5px;color:#6E6A62}
  </style></head><body>
  <h1>${escHtml(project.title)}</h1>
  <div class="meta">${escHtml(metaLine)}</div>
  ${body}
  </body></html>`;
}

export function cuesToSrt(cues = [], style = 'koen', targetLang = '') {
  const fmt = (sec) => {
    const ms = Math.max(0, Math.round(Number(sec || 0) * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
  };
  return cues.map((c, i) => {
    const dst = flattenCueLines(getCueTargetText(c, targetLang || c?.targetLang || 'ko'));
    const src = flattenCueLines(getCueSourceText(c));
    const body = (style === 'ko' || style === 'target') ? (dst || src) : [dst, src].filter(Boolean).join('\n');
    return `${i + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${body}\n`;
  }).join('\n');
}

export function cuesToVtt(cues = [], style = 'koen', targetLang = '') {
  return 'WEBVTT\n\n' + cuesToSrt(cues, style, targetLang).replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
}

/**
 * Generates an editor-ready 2-line bilingual ASS v4+ subtitle file (Premiere, CapCut, Final Cut, Resolve).
 */
export function cuesToAss(cues = [], { title = 'subdrop subtitles', style = 'koen', fontName = 'Pretendard', targetLang = '' } = {}) {
  const fmtAss = (sec) => {
    const cs = Math.max(0, Math.round(Number(sec || 0) * 100));
    const h = Math.floor(cs / 360000);
    const m = Math.floor((cs % 360000) / 6000);
    const s = Math.floor((cs % 6000) / 100);
    const r = cs % 100;
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(r).padStart(2, '0')}`;
  };
  const escAss = (txt) => flattenCueLines(String(txt || '').replace(/[{}]/g, ''));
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
    const effLang = targetLang || c?.targetLang || 'ko';
    const dstRaw = escAss(getCueTargetText(c, effLang));
    const dst = dstRaw && isRtlLang(effLang) ? `\u202B${dstRaw}\u202C` : dstRaw;
    const src = escAss(getCueSourceText(c));
    if (!dst && !src) continue;
    if (style === 'ko' || style === 'target' || !src) {
      lines.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${dst || src}`);
    } else if (!dst) {
      lines.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${src}`);
    } else {
      const text = `${dst}\\N{\\rSecondary}${src}`;
      lines.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${text}`);
    }
  }
  return header.concat(lines).join('\n') + '\n';
}
