import { generateWithProvider, resolveEffectiveAiConfig } from './providers/index.mjs';
import {
  alignCorrectedWordsToTimings,
  deterministicRewriteTranslationese,
  enforceTwoLineLayout,
  extractNumbers,
  getLangInfo,
  snapBoundaryToPhrase,
} from './quality.mjs';

const TARGET_LANG_MOCK = {
  ja: 'この部分の重要なポイントを自然な日本語でまとめました。',
  'zh-Hans': '这里为您简明总结本段核心内容。',
  es: 'Aquí tienes la idea clave explicada de forma natural.',
  fr: 'Voici le point essentiel expliqué clairement.',
  de: 'Hier ist der Kernpunkt klar zusammengefasst.',
  pt: 'Aqui está o ponto principal explicado com clareza.',
  vi: 'Đây là ý chính được diễn đạt tự nhiên.',
  id: 'Berikut poin utama yang dijelaskan secara alami.',
};

export function applySourceTranscriptEdits(sentences, offset, editDict = {}) {
  let changed = 0;
  const examples = [];
  for (const [key, val] of Object.entries(editDict || {})) {
    const idx = Number(key) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= sentences.length) continue;
    const fixed = String(val || '').replace(/\s+/g, ' ').trim();
    const sent = sentences[idx];
    const orig = String(sent.text || sent.en || '').trim();
    if (!fixed || fixed === orig) continue;

    // Guardrail: preserve all numeric values verbatim during ASR cleanup
    const origNums = extractNumbers(orig);
    const fixedNums = extractNumbers(fixed);
    if (origNums.length && origNums.some((n) => !fixedNums.includes(n))) {
      continue;
    }

    sent.text = fixed;
    sent.en = fixed;
    if (Array.isArray(sent.w) && sent.w.length) {
      sent.w = alignCorrectedWordsToTimings(sent.w, fixed);
    }
    changed++;
    if (examples.length < 5) examples.push({ index: offset + idx, before: orig, after: fixed });
  }
  return { changed, examples };
}

function splitTargetIntoTwoParts(text, targetLang) {
  const clean = String(text || '').trim();
  if (!clean) return [clean];
  if (clean.includes('||')) {
    const parts = clean.split('||').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return [parts[0], parts.slice(1).join(' ')];
  }
  const info = getLangInfo(targetLang);
  const maxTotal = (info.maxCharsPerLine || 20) * 2.15;
  if (clean.length <= maxTotal) return [clean];
  const nlParts = clean.split('\n').map((s) => s.trim()).filter(Boolean);
  if (nlParts.length === 2 && nlParts[0].length >= 4 && nlParts[1].length >= 4) return nlParts;
  const words = clean.split(/\s+/);
  if (words.length >= 6) {
    const mid = Math.floor(words.length / 2);
    return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
  }
  const midCh = Math.floor(clean.length / 2);
  return [clean.slice(0, midCh).trim(), clean.slice(midCh).trim()];
}

function buildTimedCuesFromSlots(sent, partTexts, targetLang) {
  const words = Array.isArray(sent.w) && sent.w.length
    ? sent.w
    : [[sent.text || '', sent.start || 0, sent.end || (sent.start || 0) + 2]];
  const srcText = sent.text || sent.en || words.map((w) => w[0]).join(' ');
  const parts = Array.isArray(partTexts) && partTexts.length ? partTexts : [srcText];
  const rewrite = (txt) => {
    const rewritten = targetLang === 'ko' ? deterministicRewriteTranslationese(txt, 'ko') : txt;
    return enforceTwoLineLayout(rewritten.replace(/\\n/g, '\n'), targetLang);
  };

  if (parts.length >= 2 && words.length >= 10) {
    const mid = snapBoundaryToPhrase(words, Math.floor(words.length / 2) - 1, 2, words.length - 3, sent.lang || 'auto');
    const firstSlice = words.slice(0, mid + 1);
    const secondSlice = words.slice(mid + 1);
    if (firstSlice.length && secondSlice.length) {
      return [
        {
          start: Number(firstSlice[0][1] ?? sent.start ?? 0),
          end: Number(firstSlice[firstSlice.length - 1][2] ?? sent.end ?? 0),
          en: firstSlice.map((w) => w[0]).join(' '),
          ko: rewrite(parts[0]),
          si: sent.si,
          pending: false,
        },
        {
          start: Number(secondSlice[0][1] ?? sent.start ?? 0),
          end: Number(secondSlice[secondSlice.length - 1][2] ?? sent.end ?? 0),
          en: secondSlice.map((w) => w[0]).join(' '),
          ko: rewrite(parts[1]),
          si: sent.si,
          pending: false,
        },
      ];
    }
  }

  return [{
    start: Number(sent.start ?? words[0][1] ?? 0),
    end: Number(sent.end ?? words[words.length - 1][2] ?? 0),
    en: srcText,
    ko: rewrite(parts.join(' ')),
    si: sent.si,
    pending: false,
  }];
}

function parseFastBatchOutput(raw = '') {
  const edits = new Map();
  const subs = new Map();
  let mode = '';
  for (const line of String(raw || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^\[?\s*FIX(?:ES)?\s*\]?$/i.test(trimmed)) { mode = 'fix'; continue; }
    if (/^\[?\s*SUBS?\s*\]?$/i.test(trimmed)) { mode = 'sub'; continue; }
    const m = trimmed.match(/^(\d+)\s*\|\s*(.+)$/);
    if (m) {
      const idx = Number(m[1]);
      if (mode === 'fix') edits.set(idx, m[2].trim());
      else subs.set(idx, m[2].trim());
    }
  }
  return { edits, subs };
}

function mockTranslateSentence(sent, idx, targetLang) {
  const srcText = sent.text || sent.en || '';
  const clean = srcText.replace(/[.?!]+$/, '').trim();
  if (targetLang === 'en') {
    return /달|기지|우주|냉각|태양광/.test(srcText)
      ? `Explaining ${clean.slice(0, 42)}\nin clear natural English.`
      : `Key idea #${idx + 1}: ${clean.slice(0, 56)}`;
  }
  if (targetLang === 'ko') {
    if (/moon base/i.test(srcText)) return '달 기지 구성을\n차근차근 설명합니다.';
    if (/returning to the moon/i.test(srcText)) return '달로 돌아가는\n핵심 계획입니다.';
    return `${clean.slice(0, 28)} 관련\n핵심 내용을 자연스럽게 옮긴 문장입니다.`;
  }
  return TARGET_LANG_MOCK[targetLang] || `${getLangInfo(targetLang).nameEn} #${idx + 1}: ${clean.slice(0, 36)}`;
}

/**
 * Single-pass combined ASR source cleanup + contextual translation + cue splitting.
 */
export async function processTranscriptBatch({
  meta,
  prevContext = '',
  sentences = [],
  batchOffset = 0,
  glossary = '',
  targetLang = 'ko',
  signal,
  providerOverride,
} = {}) {
  const resolved = await resolveEffectiveAiConfig({ providerOverride, task: 'translate' });
  const workingSents = sentences.map((s, idx) => ({
    ...s,
    si: s.si ?? batchOffset + idx,
    w: Array.isArray(s.w) ? s.w.map((wt) => [...wt]) : [],
  }));
  if (!workingSents.length) return { cues: [], correctedCount: 0, examples: [] };

  if (resolved.provider === 'mock') {
    const rawEdits = {};
    for (let i = 0; i < workingSents.length; i++) {
      const orig = workingSents[i].text || '';
      const fixed = orig
        .replace(/\bAstrali\b/g, 'Astrolab')
        .replace(/\bblunder surface\b/gi, 'lunar surface')
        .replace(/택시에서도\s*시키는/g, '텍사스에서도 식히는');
      if (fixed !== orig) rawEdits[String(i + 1)] = fixed;
    }
    const applied = applySourceTranscriptEdits(workingSents, batchOffset, rawEdits);
    const cues = [];
    for (let i = 0; i < workingSents.length; i++) {
      const txt = mockTranslateSentence(workingSents[i], batchOffset + i, targetLang);
      const parts = txt.includes('\n') && (workingSents[i].w || []).length >= 14 ? txt.split('\n') : [txt];
      cues.push(...buildTimedCuesFromSlots(workingSents[i], parts, targetLang));
    }
    return { cues, correctedCount: applied.changed, examples: applied.examples };
  }

  const dstInfo = getLangInfo(targetLang);
  const srcInfo = getLangInfo(meta?.sourceLang || 'auto');
  const maxChars = dstInfo.maxCharsPerLine || 18;
  const numbered = workingSents.map((s, k) => `${k + 1} | ${String(s.text || s.en || '').replace(/\n/g, ' ')}`).join('\n');

  const prompt = `You are a native-level subtitle editor for "${meta?.title || ''}" (${meta?.channel || ''}).
Source language: ${srcInfo.nameEn}. Target language: ${dstInfo.nameEn} (${dstInfo.nameKo}).

Output ONLY two sections in plain text (no markdown fences, no commentary):

[FIX]
List ONLY indices (1..${workingSents.length}) with obvious ASR homophones or misspelled proper nouns:
<index>|<corrected source text>
Preserve every number verbatim. Omit clean lines.

[SUBS]
Translate EVERY sentence 1..${workingSents.length} into crisp, natural ${dstInfo.nameEn}:
<index>|<translated caption>
Rules:
- Match speaker tone naturally (avoid stiff literal phrasing).
- Keep each line <= ${maxChars} chars, up to 2 lines separated by \\n.
- For long sentences (>16 words with two clauses), split into two balanced cues using " || ".
- Every index 1..${workingSents.length} must appear once under [SUBS].

Glossary:
${glossary || '(none)'}

Previous context:
${prevContext || '(start)'}

Sentences:
${numbered}`;

  const rawOut = await generateWithProvider({
    prompt,
    task: 'translate',
    providerOverride,
    signal,
    timeoutMs: 180000,
  });

  const { edits, subs } = parseFastBatchOutput(rawOut);
  const editDict = {};
  for (const [idx, fixed] of edits.entries()) {
    if (idx >= 1 && idx <= workingSents.length) editDict[String(idx)] = fixed;
  }
  const applied = applySourceTranscriptEdits(workingSents, batchOffset, editDict);

  // R2 item 7: If any sentence index was omitted by the LLM, run one targeted retry so NOTHING is left untranslated!
  const missingIdx = [];
  for (let i = 0; i < workingSents.length; i++) {
    const val = subs.get(i + 1);
    if (!val || !String(val).trim()) missingIdx.push(i);
  }
  if (missingIdx.length > 0 && missingIdx.length <= workingSents.length) {
    try {
      const retryLines = missingIdx.map((i, pos) => `${pos + 1} | ${String(workingSents[i].text || workingSents[i].en || '').replace(/\n/g, ' ')}`).join('\n');
      const retryPrompt = `Translate EVERY line 1..${missingIdx.length} into natural ${dstInfo.nameEn} (${dstInfo.nameKo}).
Format strictly as "<index>|<translated text>" (no markdown, no commentary):
${retryLines}`;
      const retryRaw = await generateWithProvider({
        prompt: retryPrompt,
        task: 'translate',
        providerOverride,
        signal,
        timeoutMs: 60000,
      });
      const retryParsed = parseFastBatchOutput(retryRaw);
      missingIdx.forEach((origI, pos) => {
        const hit = retryParsed.subs.get(pos + 1);
        if (hit && hit.trim()) subs.set(origI + 1, hit.trim());
      });
    } catch {
      // leave fallback below
    }
  }

  const cues = [];
  for (let i = 0; i < workingSents.length; i++) {
    const sent = workingSents[i];
    const srcText = String(sent.text || sent.en || '').trim();
    const rawSub = (subs.get(i + 1) || '').trim() || srcText;
    const wc = (sent.w || []).length || srcText.split(/\s+/).length;
    const isLongTarget = rawSub.replace(/\s+/g, ' ').length > (targetLang === 'ko' ? 26 : 46);
    const parts = rawSub.includes('||') || wc >= 16 || (isLongTarget && wc >= 10)
      ? splitTargetIntoTwoParts(rawSub, targetLang)
      : [rawSub.replace(/\\n/g, '\n')];
    cues.push(...buildTimedCuesFromSlots(sent, parts, targetLang));
  }
  return { cues, correctedCount: applied.changed, examples: applied.examples };
}

export function buildIncrementalSubs({ sentences = [], batchOffsets = [], batchResults = new Map(), targetLang = 'ko' } = {}) {
  const cues = [];
  let completedSentences = 0;
  for (let b = 0; b < batchOffsets.length; b++) {
    const off = batchOffsets[b];
    const nextOff = b + 1 < batchOffsets.length ? batchOffsets[b + 1] : sentences.length;
    const doneBatch = batchResults.get(off);
    if (doneBatch && Array.isArray(doneBatch.cues) && doneBatch.cues.length) {
      cues.push(...doneBatch.cues);
      completedSentences += nextOff - off;
    } else {
      for (let i = off; i < nextOff; i++) {
        const s = sentences[i];
        cues.push({
          start: Number(s.start || 0),
          end: Number(s.end || (s.start || 0) + 2),
          en: String(s.text || s.en || '').trim(),
          ko: '',
          si: s.si ?? i,
          pending: true,
        });
      }
    }
  }
  return { cues, completedSentences, totalSentences: sentences.length, targetLang };
}
